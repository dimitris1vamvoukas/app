import { describe, expect, it } from "vitest";
import { computeVolume, type InventoryItem, type VolumeEntry } from "@/lib/volume/calc";

const table: VolumeEntry[] = [
  { key: "sofa_3_seater", label: "Sofa (3 seater)", volumeM3: 1.6, variance: 0.15, extraMinutes: 0 },
  { key: "bed_queen", label: "Bed (queen)", volumeM3: 1.8, variance: 0.15, extraMinutes: 15 },
  { key: "dining_chair", label: "Dining chair", volumeM3: 0.2, variance: 0.1, extraMinutes: 0 },
  { key: "box_standard", label: "Moving box", volumeM3: 0.1, variance: 0.1, extraMinutes: 0 },
  { key: "piano_upright", label: "Piano (upright)", volumeM3: 1.5, variance: 0.1, extraMinutes: 30 },
  { key: "other_medium", label: "Other (medium)", volumeM3: 0.5, variance: 0.5, extraMinutes: 0 },
];

const item = (p: Partial<InventoryItem>): InventoryItem => ({
  roomName: "Living",
  key: "sofa_3_seater",
  label: "Sofa",
  quantity: 1,
  confidence: 0.9,
  staying: false,
  ...p,
});

describe("computeVolume", () => {
  it("multiplies table volume by quantity and builds the ± range from the variance", () => {
    const r = computeVolume({
      table,
      items: [item({}), item({ key: "dining_chair", label: "Chair", quantity: 6, roomName: "Dining" })],
    });
    // 1.6 + 6 × 0.2 = 2.8
    expect(r.expectedM3).toBe(2.8);
    // min: 1.6 × 0.85 + 1.2 × 0.9 = 1.36 + 1.08 = 2.44
    expect(r.minM3).toBe(2.4);
    // max: 1.6 × 1.15 + 1.2 × 1.1 = 1.84 + 1.32 = 3.16
    expect(r.maxM3).toBe(3.2);
    expect(r.byRoom).toEqual([
      { roomName: "Living", expectedM3: 1.6 },
      { roomName: "Dining", expectedM3: 1.2 },
    ]);
  });

  it("excludes staying items and zero quantities", () => {
    const r = computeVolume({
      table,
      items: [item({ staying: true }), item({ key: "bed_queen", quantity: 0 })],
    });
    expect(r.expectedM3).toBe(0);
    expect(r.lines).toHaveLength(0);
  });

  it("widens only the upper bound for low-confidence AI items", () => {
    const sure = computeVolume({ table, items: [item({ confidence: 0.9 })] });
    const unsure = computeVolume({ table, items: [item({ confidence: 0.4 })] });
    expect(unsure.expectedM3).toBe(sure.expectedM3);
    expect(unsure.minM3).toBe(sure.minM3);
    expect(unsure.maxM3).toBeCloseTo(1.6 * (1 + 0.15 + 0.25), 1);
    expect(unsure.maxM3).toBeGreaterThan(sure.maxM3);
  });

  it("uses the larger of detected boxes and the customer's estimate, never the sum", () => {
    const detected = item({ key: "box_standard", label: "Box", quantity: 12 });
    expect(computeVolume({ table, items: [detected], boxesEstimate: 30 }).boxesUsed).toBe(30);
    expect(computeVolume({ table, items: [detected], boxesEstimate: 5 }).boxesUsed).toBe(12);
    expect(computeVolume({ table, items: [detected], boxesEstimate: 30 }).expectedM3).toBe(3);
  });

  it("adds a declared special item once if it wasn't detected, and doesn't double count if it was", () => {
    const notSeen = computeVolume({ table, items: [], specials: [{ type: "piano_upright" }] });
    expect(notSeen.expectedM3).toBe(1.5);
    expect(notSeen.extraMinutes).toBe(30);
    const seen = computeVolume({
      table,
      items: [item({ key: "piano_upright", label: "Piano" })],
      specials: [{ type: "piano_upright" }],
    });
    expect(seen.expectedM3).toBe(1.5);
  });

  it("adds handling minutes for fragile / dismantling specials and per-item extra minutes", () => {
    const r = computeVolume({
      table,
      items: [item({ key: "bed_queen", label: "Bed", quantity: 2 })],
      specials: [{ type: "fragile" }, { type: "disassembly" }],
    });
    expect(r.extraMinutes).toBe(2 * 15 + 20 + 30);
  });

  it("falls back to 'other (medium)' for unknown keys and reports them", () => {
    const r = computeVolume({
      table,
      items: [item({ key: "spaceship", label: "Spaceship" }), item({ key: null, label: "Thing" })],
    });
    expect(r.expectedM3).toBe(1);
    expect(r.unknownKeys).toEqual(["spaceship"]);
  });

  it("is never negative and min ≤ expected ≤ max", () => {
    const r = computeVolume({
      table,
      items: [
        item({ quantity: 3, confidence: 0.2 }),
        item({ key: "other_medium", quantity: 4, confidence: null }),
      ],
    });
    expect(r.minM3).toBeGreaterThanOrEqual(0);
    expect(r.minM3).toBeLessThanOrEqual(r.expectedM3);
    expect(r.expectedM3).toBeLessThanOrEqual(r.maxM3);
  });
});
