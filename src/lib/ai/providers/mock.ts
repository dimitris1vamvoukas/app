import { createHash } from "node:crypto";
import type { Detection, Verification, AudioAdjustments, DetectedItem } from "../schema";
import type { CatalogEntry, ModelCall, VisionProvider, VisionTask } from "../types";

/**
 * Deterministic mock "vision model". It doesn't look at pixels: it returns a realistic inventory for the room
 * type (from the room name), scaled by how many photos were sent, and lists items in several photos like a real
 * model does. Used automatically when no AI key is configured, and for tests.
 */
type Template = [key: string, quantity: number, minPhotos?: number][];

const TEMPLATES: { match: RegExp; items: Template }[] = [
  {
    match: /master|main bed|bedroom|bed ?room|guest/i,
    items: [
      ["bed_queen", 1],
      ["bedside_table", 2],
      ["chest_of_drawers", 1],
      ["dresser", 1, 2],
      ["mirror_artwork", 2, 2],
      ["box_standard", 4, 3],
    ],
  },
  {
    match: /kid|child|nursery/i,
    items: [
      ["bed_single", 1],
      ["bedside_table", 1],
      ["bookcase", 1],
      ["box_standard", 5, 2],
    ],
  },
  {
    match: /living|lounge|family|rumpus|tv/i,
    items: [
      ["sofa_3_seater", 1],
      ["armchair", 2],
      ["coffee_table", 1],
      ["tv_unit", 1],
      ["tv_large", 1],
      ["rug", 1, 2],
      ["floor_lamp", 1, 2],
      ["bookcase", 1, 3],
    ],
  },
  {
    match: /dining/i,
    items: [
      ["dining_table_6", 1],
      ["dining_chair", 6],
      ["buffet_sideboard", 1, 2],
    ],
  },
  {
    match: /kitchen/i,
    items: [
      ["fridge_standard", 1],
      ["microwave", 1],
      ["bar_stool", 3, 2],
      ["box_standard", 8, 2],
    ],
  },
  {
    match: /laundry/i,
    items: [
      ["washing_machine", 1],
      ["dryer", 1, 2],
    ],
  },
  {
    match: /office|study/i,
    items: [
      ["desk", 1],
      ["office_chair", 1],
      ["computer_monitor", 2],
      ["filing_cabinet", 1, 2],
      ["bookcase", 1, 2],
    ],
  },
  {
    match: /garage|shed|storage/i,
    items: [
      ["bicycle", 2],
      ["tool_chest", 1],
      ["shelving_unit", 1, 2],
      ["lawn_mower", 1, 2],
      ["box_standard", 10, 2],
    ],
  },
  {
    match: /outdoor|balcony|patio|deck|yard|garden/i,
    items: [
      ["outdoor_table", 1],
      ["outdoor_chair", 4],
      ["bbq", 1, 2],
      ["pot_plant", 3, 2],
    ],
  },
  { match: /bath|toilet|ensuite/i, items: [["other_small", 1]] },
];

function hashNumber(s: string) {
  return createHash("sha256").update(s).digest().readUInt32BE(0);
}

function labelFor(catalog: CatalogEntry[], key: string) {
  return catalog.find((c) => c.key === key)?.label ?? key.replace(/_/g, " ");
}

export function mockDetection(roomName: string, photoCount: number, catalog: CatalogEntry[]): Detection {
  const template = TEMPLATES.find((t) => t.match.test(roomName))?.items ?? [["other_medium", 2]];
  const known = new Set(catalog.map((c) => c.key));
  const items: DetectedItem[] = [];
  template.forEach(([key, quantity, minPhotos = 1], idx) => {
    if (photoCount < minPhotos) return;
    const h = hashNumber(`${roomName}:${key}`);
    // An item is "seen" in 1-2 photos, like a real multi-photo survey.
    const first = (h % Math.max(photoCount, 1)) + 1;
    const photos = photoCount > 1 && h % 3 === 0 ? [first, (first % photoCount) + 1] : [first];
    items.push({
      key: known.has(key) ? key : null,
      label: labelFor(catalog, key),
      quantity,
      confidence: Math.round((0.72 + ((h >> 8) % 25) / 100) * 100) / 100,
      photos: [...new Set(photos)].sort((a, b) => a - b),
      size: idx % 3 === 0 ? "large" : "medium",
      notes: "",
    });
  });
  return { items, room_notes: "" };
}

function mockVerify(task: Extract<VisionTask, { kind: "verify" }>): Verification {
  // Merge entries with the same key (a typical duplicate the second pass catches).
  const byKey = new Map<string, DetectedItem>();
  const changes: Verification["changes"] = [];
  for (const it of task.items) {
    const k = it.key ?? `label:${it.label.toLowerCase()}`;
    const prev = byKey.get(k);
    if (prev) {
      changes.push({ type: "duplicate_removed", description: `Merged duplicate "${it.label}"` });
      prev.photos = [...new Set([...prev.photos, ...it.photos])].sort((a, b) => a - b);
      prev.quantity = Math.max(prev.quantity, it.quantity);
      continue;
    }
    byKey.set(k, {
      key: it.key,
      label: it.label,
      quantity: it.quantity,
      confidence: 0.85,
      photos: it.photos,
      size: "medium",
      notes: "",
    });
  }
  return { items: [...byKey.values()], changes };
}

const STAY_PATTERNS = [
  /(?:the|our|my)\s+([a-z ]{3,30}?)\s+(?:stays|is staying|will stay|is not coming|isn't coming)/gi,
  /(?:leaving|selling|giving away|not taking|not moving|don't move|do not move)\s+(?:the|our|my)\s+([a-z ]{3,30}?)(?=[,.!?]|\s+(?:and|because|so|in)\b|$)/gi,
];
const ADD_PATTERN =
  /(?:there's|there is|also have|we also have)\s+(?:a|an|one)\s+([a-z ]{3,30}?)\s+in\s+the\s+([a-z ]{3,20}?)(?=[,.!?]|$)/gi;

function matchCatalog(phrase: string, catalog: CatalogEntry[]) {
  const words = phrase
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 2);
  let best: CatalogEntry | null = null;
  let bestScore = 0;
  for (const c of catalog) {
    const label = c.label.toLowerCase();
    const score = words.filter((w) => label.includes(w.replace(/s$/, ""))).length;
    if (score > bestScore) {
      best = c;
      bestScore = score;
    }
  }
  return best;
}

export function mockAudio(task: Extract<VisionTask, { kind: "audio" }>): AudioAdjustments {
  const adjustments: AudioAdjustments["adjustments"] = [];
  const text = task.transcript;
  for (const re of STAY_PATTERNS) {
    for (const m of text.matchAll(re)) {
      const phrase = m[1]!.trim();
      const c = matchCatalog(phrase, task.catalog);
      adjustments.push({
        action: "staying",
        room: null,
        key: c?.key ?? null,
        label: c?.label ?? phrase,
        quantity: null,
        quote: m[0],
      });
    }
  }
  for (const m of text.matchAll(ADD_PATTERN)) {
    const c = matchCatalog(m[1]!, task.catalog);
    adjustments.push({
      action: "add",
      room: m[2]!.trim(),
      key: c?.key ?? null,
      label: c?.label ?? m[1]!.trim(),
      quantity: 1,
      quote: m[0],
    });
  }
  return { adjustments };
}

export interface MockOptions {
  /** Return garbage for the first N calls (tests the invalid-JSON path). */
  invalidResponses?: number;
  /** Throw a retryable provider error for the first N calls. */
  transientFailures?: number;
  latencyMs?: number;
}

export function mockProvider(opts: MockOptions = {}): VisionProvider {
  let calls = 0;
  return {
    name: "mock",
    model: "mock-vision-1",
    async run(task): Promise<ModelCall> {
      calls++;
      if (opts.latencyMs) await new Promise((r) => setTimeout(r, opts.latencyMs));
      if (opts.transientFailures && calls <= opts.transientFailures) {
        const { ProviderError } = await import("../types");
        throw new ProviderError("mock: 529 overloaded", true, 529);
      }
      const invalid = opts.invalidResponses && calls <= (opts.transientFailures ?? 0) + opts.invalidResponses;
      let body: unknown;
      if (task.kind === "detect") body = mockDetection(task.roomName, task.images.length, task.catalog);
      else if (task.kind === "verify") body = mockVerify(task);
      else body = mockAudio(task);
      const text = invalid ? "Sure! Here is the inventory: {items: [sofa x1" : JSON.stringify(body);
      const imageCount = task.kind === "audio" ? 0 : task.images.length;
      return {
        text,
        inputTokens: 1500 + imageCount * 1600,
        outputTokens: Math.ceil(text.length / 4),
        costUsd: 0,
        latencyMs: opts.latencyMs ?? 0,
        model: "mock-vision-1",
      };
    },
  };
}
