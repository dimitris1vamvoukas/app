/**
 * Volume maths. Pure functions, no I/O. The AI only identifies and counts items; every cubic metre comes from the
 * company's volume table here.
 */

export interface VolumeEntry {
  key: string;
  label: string;
  volumeM3: number;
  variance: number; // ± fraction, e.g. 0.15
  extraMinutes: number;
}

export interface InventoryItem {
  roomName: string;
  key: string | null;
  label: string;
  quantity: number;
  confidence: number | null; // null = entered by a person (treated as certain)
  staying: boolean;
}

export interface SpecialRequest {
  type: "piano_upright" | "piano_grand" | "safe" | "pool_table" | "fragile" | "disassembly";
}

export interface VolumeLine {
  roomName: string;
  key: string;
  label: string;
  quantity: number;
  unitM3: number;
  expectedM3: number;
  minM3: number;
  maxM3: number;
  extraMinutes: number;
  origin: "inventory" | "boxes" | "special";
}

export interface VolumeResult {
  expectedM3: number;
  minM3: number;
  maxM3: number;
  extraMinutes: number;
  lines: VolumeLine[];
  byRoom: { roomName: string; expectedM3: number }[];
  boxesUsed: number;
  unknownKeys: string[];
}

/** Below this confidence the item's upper bound is widened (the model may have under-counted or mis-sized it). */
export const LOW_CONFIDENCE = 0.6;
export const LOW_CONFIDENCE_EXTRA = 0.25;
export const FALLBACK_KEY = "other_medium";
export const BOX_KEY = "box_standard";
const SPECIAL_KEYS: Partial<Record<SpecialRequest["type"], string>> = {
  piano_upright: "piano_upright",
  piano_grand: "piano_grand",
  safe: "safe",
  pool_table: "pool_table",
};
/** Handling time for specials that don't add volume. */
export const SPECIAL_EXTRA_MINUTES: Partial<Record<SpecialRequest["type"], number>> = {
  fragile: 20,
  disassembly: 30,
};

const round1 = (n: number) => Math.round(n * 10) / 10;

export function computeVolume(input: {
  items: InventoryItem[];
  table: VolumeEntry[];
  boxesEstimate?: number | null;
  specials?: SpecialRequest[];
}): VolumeResult {
  const table = new Map(input.table.map((e) => [e.key, e]));
  const fallback = table.get(FALLBACK_KEY) ?? {
    key: FALLBACK_KEY,
    label: "Other",
    volumeM3: 0.5,
    variance: 0.5,
    extraMinutes: 0,
  };
  const lines: VolumeLine[] = [];
  const unknownKeys = new Set<string>();

  const line = (
    roomName: string,
    entry: VolumeEntry,
    label: string,
    quantity: number,
    confidence: number | null,
    origin: VolumeLine["origin"],
  ): VolumeLine => {
    const expected = entry.volumeM3 * quantity;
    const widen = confidence !== null && confidence < LOW_CONFIDENCE ? LOW_CONFIDENCE_EXTRA : 0;
    return {
      roomName,
      key: entry.key,
      label,
      quantity,
      unitM3: entry.volumeM3,
      expectedM3: expected,
      minM3: expected * (1 - entry.variance),
      maxM3: expected * (1 + entry.variance + widen),
      extraMinutes: entry.extraMinutes * quantity,
      origin,
    };
  };

  let detectedBoxes = 0;
  for (const it of input.items) {
    if (it.staying || it.quantity <= 0) continue;
    let entry = it.key ? table.get(it.key) : undefined;
    if (!entry) {
      if (it.key) unknownKeys.add(it.key);
      entry = fallback;
    }
    if (entry.key === BOX_KEY) {
      detectedBoxes += it.quantity;
      continue; // boxes are reconciled with the customer's estimate below
    }
    lines.push(line(it.roomName, entry, it.label, it.quantity, it.confidence, "inventory"));
  }

  // Boxes: photos rarely show everything that will be packed; the customer's estimate rarely includes boxes that
  // are already packed and visible. Use the larger of the two, never the sum (avoids double counting).
  const boxesUsed = Math.max(detectedBoxes, input.boxesEstimate ?? 0);
  const box = table.get(BOX_KEY);
  if (boxesUsed > 0 && box) lines.push(line("Boxes", box, box.label, boxesUsed, null, "boxes"));

  // Special items declared by the customer but not found in the photos are added once.
  let specialMinutes = 0;
  for (const s of input.specials ?? []) {
    const key = SPECIAL_KEYS[s.type];
    if (key) {
      const present = lines.some((l) => l.key === key);
      const entry = table.get(key);
      if (!present && entry) lines.push(line("Special items", entry, entry.label, 1, null, "special"));
    } else {
      specialMinutes += SPECIAL_EXTRA_MINUTES[s.type] ?? 0;
    }
  }

  const sum = (f: (l: VolumeLine) => number) => lines.reduce((s, l) => s + f(l), 0);
  const rooms = new Map<string, number>();
  for (const l of lines) rooms.set(l.roomName, (rooms.get(l.roomName) ?? 0) + l.expectedM3);

  return {
    expectedM3: round1(sum((l) => l.expectedM3)),
    minM3: round1(sum((l) => l.minM3)),
    maxM3: round1(sum((l) => l.maxM3)),
    extraMinutes: Math.round(sum((l) => l.extraMinutes) + specialMinutes),
    lines,
    byRoom: [...rooms.entries()].map(([roomName, m3]) => ({ roomName, expectedM3: round1(m3) })),
    boxesUsed,
    unknownKeys: [...unknownKeys],
  };
}
