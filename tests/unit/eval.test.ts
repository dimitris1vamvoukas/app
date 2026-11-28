import { describe, expect, it } from "vitest";
import { runEval, scoreRoom } from "../../scripts/eval-detection";
import { mockProvider } from "@/lib/ai/providers/mock";

describe("detection eval", () => {
  it("scores matched, missing and invented items by count", () => {
    const s = scoreRoom(
      "Dining",
      [
        { key: "dining_chair", quantity: 6 },
        { key: "dining_table_6", quantity: 1 },
      ],
      [
        { key: "dining_chair", quantity: 4 },
        { key: "buffet_sideboard", quantity: 1 },
      ],
    );
    expect(s).toMatchObject({
      matched: 4,
      missing: [
        { key: "dining_chair", count: 2 },
        { key: "dining_table_6", count: 1 },
      ],
      invented: [{ key: "buffet_sideboard", count: 1 }],
      truthCount: 7,
      predictedCount: 5,
    });
  });

  it("runs the example case in mock mode", async () => {
    const { reports } = await runEval("eval/example-house", [mockProvider()]);
    const r = reports[0]!;
    expect(r.provider).toBe("mock");
    expect(r.rooms).toHaveLength(3);
    expect(r.matched).toBeGreaterThan(0);
    expect(r.precision).toBeGreaterThan(0);
    expect(r.recall).toBeLessThanOrEqual(1);
    expect(r.truthM3).toBeGreaterThan(0);
    expect(r.errors).toEqual([]);
  });
});
