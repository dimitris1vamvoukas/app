import { describe, expect, it } from "vitest";
import { dedupeItems, normaliseLabel } from "@/lib/ai/dedupe";
import { detectRoom, normaliseDetected, runTask } from "@/lib/ai/detect";
import { extractJson, parseModelJson } from "@/lib/ai/parse";
import { detectionSchema, type DetectedItem } from "@/lib/ai/schema";
import { mockProvider } from "@/lib/ai/providers/mock";
import { InvalidResponseError, ProviderError, type VisionProvider } from "@/lib/ai/types";
import { withProviderRetry } from "@/lib/ai/retry";
import { planAudioAdjustments } from "@/lib/ai/audio-adjust";

const it_ = (p: Partial<DetectedItem>): DetectedItem => ({
  key: "sofa_3_seater",
  label: "Sofa",
  quantity: 1,
  confidence: 0.9,
  photos: [1],
  size: "large",
  notes: "",
  ...p,
});

const catalog = [
  { key: "sofa_3_seater", label: "Sofa (3 seater)" },
  { key: "dining_chair", label: "Dining chair" },
  { key: "bedside_table", label: "Bedside table" },
  { key: "bed_queen", label: "Bed (queen)" },
  { key: "bicycle", label: "Bicycle" },
  { key: "other_small", label: "Other (small item)" },
  { key: "other_medium", label: "Other (medium item)" },
  { key: "other_large", label: "Other (large item)" },
];
const images = [1, 2, 3].map((i) => ({ id: `photo-${i}`, jpeg: Buffer.from([i]) }));
const noSleep = { sleep: async () => undefined, baseDelayMs: 1 };

describe("deduplication across photos", () => {
  it("the same sofa seen in two different photos is counted once", () => {
    const out = dedupeItems([it_({ photos: [1] }), it_({ photos: [2], confidence: 0.7 })]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ quantity: 1, photos: [1, 2], confidence: 0.7 });
  });

  it("two entries visible in the same photo are different objects and add up", () => {
    const out = dedupeItems([
      it_({ key: "bedside_table", label: "Bedside table", photos: [1] }),
      it_({ key: "bedside_table", label: "Bedside table", photos: [1, 2] }),
    ]);
    expect(out[0]!.quantity).toBe(2);
  });

  it("across disjoint photos takes the larger count instead of summing", () => {
    const out = dedupeItems([
      it_({ key: "dining_chair", label: "Dining chair", quantity: 4, photos: [1] }),
      it_({ key: "dining_chair", label: "Dining chair", quantity: 6, photos: [2] }),
    ]);
    expect(out[0]!.quantity).toBe(6);
  });

  it("groups uncatalogued items by normalised label", () => {
    expect(normaliseLabel("Large Wooden Kayaks (red)")).toBe(normaliseLabel("kayak"));
    const out = dedupeItems([
      it_({ key: null, label: "Kayak", photos: [1] }),
      it_({ key: null, label: "large kayak", photos: [3] }),
      it_({ key: null, label: "Surfboard", photos: [3] }),
    ]);
    expect(out.map((o) => o.label).sort()).toEqual(["Kayak", "Surfboard"]);
  });

  it("normalisation drops unknown keys and out-of-range photo indexes before deduping", () => {
    const out = normaliseDetected(
      [it_({ key: "made_up_key", label: "Thing", photos: [0, 2, 9] })],
      3,
      catalog,
    );
    expect(out[0]).toMatchObject({ key: null, photos: [2] });
  });
});

describe("JSON handling", () => {
  it("extracts JSON from fenced or chatty replies", () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here you go: {"a":2} hope that helps')).toEqual({ a: 2 });
    expect(() => extractJson("no json here")).toThrow(InvalidResponseError);
  });

  it("reports schema mismatches with a short reason", () => {
    expect(() => parseModelJson(detectionSchema, '{"items":[{"label":"Sofa","quantity":-1}]}')).toThrow(
      /schema mismatch: items\.0\./,
    );
  });

  it("re-asks with a repair hint after an invalid reply and then succeeds", async () => {
    const seen: (string | undefined)[] = [];
    const base = mockProvider();
    const provider: VisionProvider = {
      ...base,
      async run(task, opts) {
        seen.push(opts?.repairHint);
        if (seen.length === 1)
          return {
            text: "{items: [oops",
            inputTokens: 1,
            outputTokens: 1,
            costUsd: 0,
            latencyMs: 0,
            model: "m",
          };
        return base.run(task, opts);
      },
    };
    const res = await runTask(
      provider,
      { kind: "detect", roomName: "Living room", images, catalog },
      detectionSchema,
      noSleep,
    );
    expect(res.data.items.length).toBeGreaterThan(0);
    expect(seen).toHaveLength(2);
    expect(seen[1]).toMatch(/not valid JSON/);
  });

  it("gives up with InvalidResponseError after the allowed number of invalid replies", async () => {
    const provider = mockProvider({ invalidResponses: 10 });
    await expect(
      runTask(provider, { kind: "detect", roomName: "Kitchen", images, catalog }, detectionSchema, {
        ...noSleep,
        maxInvalidRetries: 2,
      }),
    ).rejects.toBeInstanceOf(InvalidResponseError);
  });

  it("schema-valid JSON with bad values is also rejected and repaired", async () => {
    let calls = 0;
    const base = mockProvider();
    const provider: VisionProvider = {
      ...base,
      async run(task, opts) {
        calls++;
        if (calls === 1)
          return {
            text: JSON.stringify({ items: [{ ...it_({}), quantity: 9999 }] }),
            inputTokens: 1,
            outputTokens: 1,
            costUsd: 0,
            latencyMs: 0,
            model: "m",
          };
        return base.run(task, opts);
      },
    };
    const res = await runTask(
      provider,
      { kind: "detect", roomName: "Living room", images, catalog },
      detectionSchema,
      noSleep,
    );
    expect(res.data.items.every((i) => i.quantity < 200)).toBe(true);
  });
});

describe("provider errors", () => {
  it("retries transient failures (429/5xx) with backoff", async () => {
    const provider = mockProvider({ transientFailures: 2 });
    const res = await runTask(
      provider,
      { kind: "detect", roomName: "Garage", images, catalog },
      detectionSchema,
      noSleep,
    );
    expect(res.data.items.length).toBeGreaterThan(0);
  });

  it("does not retry non-retryable errors (e.g. 401)", async () => {
    let calls = 0;
    await expect(
      withProviderRetry(
        async () => {
          calls++;
          throw new ProviderError("claude: unauthorized", false, 401);
        },
        { attempts: 3, ...noSleep },
      ),
    ).rejects.toThrow(/unauthorized/);
    expect(calls).toBe(1);
  });

  it("surfaces a persistent outage after the last attempt", async () => {
    const provider = mockProvider({ transientFailures: 99 });
    await expect(
      runTask(provider, { kind: "detect", roomName: "Garage", images, catalog }, detectionSchema, {
        ...noSleep,
        providerAttempts: 3,
      }),
    ).rejects.toBeInstanceOf(ProviderError);
  });
});

describe("detectRoom", () => {
  it("runs detection + verification and maps photo indexes to photo ids", async () => {
    const res = await detectRoom(mockProvider(), { roomName: "Master bedroom", images, catalog }, noSleep);
    expect(res.calls).toHaveLength(2); // detect + verify
    const bed = res.items.find((i) => i.key === "bed_queen");
    expect(bed?.photoIds.every((p) => p.startsWith("photo-"))).toBe(true);
    expect(res.warnings).toEqual([]);
  });

  it("keeps the first-pass list and warns if verification fails", async () => {
    let n = 0;
    const base = mockProvider();
    const provider: VisionProvider = {
      ...base,
      async run(task, opts) {
        n++;
        if (task.kind === "verify") throw new ProviderError("gemini: bad request", false, 400);
        return base.run(task, opts);
      },
    };
    const res = await detectRoom(provider, { roomName: "Living room", images, catalog }, noSleep);
    expect(res.items.length).toBeGreaterThan(0);
    expect(res.warnings[0]).toMatch(/^verification_failed/);
    expect(n).toBe(2);
  });

  it("unknown items get a generic size-based key so volume can still be computed", async () => {
    const provider: VisionProvider = {
      ...mockProvider(),
      async run() {
        return {
          text: JSON.stringify({
            items: [it_({ key: null, label: "Kayak", size: "large" })],
            room_notes: "",
            changes: [],
          }),
          inputTokens: 1,
          outputTokens: 1,
          costUsd: 0,
          latencyMs: 0,
          model: "m",
        };
      },
    };
    const res = await detectRoom(provider, { roomName: "Garage", images, catalog }, noSleep);
    expect(res.items[0]).toMatchObject({ key: "other_large", label: "Kayak" });
  });
});

describe("voice-note adjustments", () => {
  const items = [
    {
      id: "1",
      roomName: "Living room",
      key: "sofa_3_seater",
      label: "Sofa (3 seater)",
      quantity: 1,
      staying: false,
    },
    {
      id: "2",
      roomName: "Dining room",
      key: "dining_chair",
      label: "Dining chair",
      quantity: 6,
      staying: false,
    },
  ];
  it("turns 'the sofa stays' into a staying flag and handles add / quantity / unmatched", () => {
    const ops = planAudioAdjustments(
      items,
      {
        adjustments: [
          {
            action: "staying",
            room: "living",
            key: "sofa_3_seater",
            label: "sofa",
            quantity: null,
            quote: "the sofa stays",
          },
          {
            action: "set_quantity",
            room: null,
            key: "dining_chair",
            label: "chairs",
            quantity: 8,
            quote: "actually 8 chairs",
          },
          {
            action: "add",
            room: "Garage",
            key: "bicycle",
            label: "Bicycle",
            quantity: 2,
            quote: "two bikes in the garage",
          },
          {
            action: "remove",
            room: null,
            key: "piano_upright",
            label: "piano",
            quantity: null,
            quote: "selling the piano",
          },
          {
            action: "note",
            room: null,
            key: null,
            label: "Steep driveway",
            quantity: null,
            quote: "driveway is steep",
          },
        ],
      },
      ["Living room", "Dining room"],
    );
    expect(ops).toEqual([
      { op: "set_staying", itemId: "1", quote: "the sofa stays" },
      { op: "set_quantity", itemId: "2", quantity: 8, quote: "actually 8 chairs" },
      {
        op: "add",
        roomName: "Garage",
        key: "bicycle",
        label: "Bicycle",
        quantity: 2,
        quote: "two bikes in the garage",
      },
      { op: "unmatched", description: "remove: piano", quote: "selling the piano" },
      { op: "note", text: "Steep driveway", quote: "driveway is steep" },
    ]);
  });

  it("the mock model extracts staying items from a transcript", async () => {
    const res = await mockProvider().run({
      kind: "audio",
      transcript: "The sofa in the living room stays. We're selling the treadmill.",
      rooms: [],
      catalog: [...catalog, { key: "treadmill", label: "Treadmill / exercise machine" }],
    });
    const parsed = JSON.parse(res.text) as { adjustments: { action: string; key: string | null }[] };
    expect(parsed.adjustments.map((a) => [a.action, a.key])).toEqual([
      ["staying", "sofa_3_seater"],
      ["staying", "treadmill"],
    ]);
  });
});
