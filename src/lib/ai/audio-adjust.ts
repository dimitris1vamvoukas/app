import type { AudioAdjustments } from "./schema";

export interface AdjustableItem {
  id: string;
  roomName: string;
  key: string | null;
  label: string;
  quantity: number;
  staying: boolean;
}

export type AdjustmentOp =
  | { op: "set_staying"; itemId: string; quote: string }
  | { op: "set_quantity"; itemId: string; quantity: number; quote: string }
  | { op: "add"; roomName: string; key: string | null; label: string; quantity: number; quote: string }
  | { op: "note"; text: string; quote: string }
  | { op: "unmatched"; description: string; quote: string };

function sameRoom(a: string | null, b: string) {
  if (!a) return true;
  const n = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  return n(b).includes(n(a)) || n(a).includes(n(b));
}

function labelMatch(item: AdjustableItem, key: string | null, label: string) {
  if (key && item.key === key) return true;
  const words = label
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 2);
  const il = item.label.toLowerCase();
  return words.length > 0 && words.every((w) => il.includes(w.replace(/s$/, "")));
}

/**
 * Turns the model's audio adjustments into concrete operations on the inventory (pure; the caller persists them).
 * "staying" and "remove" both mean "not moving" → marked staying (kept visible for the company).
 */
export function planAudioAdjustments(
  items: AdjustableItem[],
  adj: AudioAdjustments,
  roomNames: string[],
): AdjustmentOp[] {
  const ops: AdjustmentOp[] = [];
  for (const a of adj.adjustments) {
    if (a.action === "note") {
      ops.push({ op: "note", text: a.label, quote: a.quote });
      continue;
    }
    if (a.action === "add") {
      const room = roomNames.find((r) => a.room && sameRoom(a.room, r)) ?? a.room ?? roomNames[0] ?? "Other";
      ops.push({
        op: "add",
        roomName: room,
        key: a.key,
        label: a.label,
        quantity: a.quantity ?? 1,
        quote: a.quote,
      });
      continue;
    }
    const matches = items.filter((i) => sameRoom(a.room, i.roomName) && labelMatch(i, a.key, a.label));
    if (!matches.length) {
      ops.push({ op: "unmatched", description: `${a.action}: ${a.label}`, quote: a.quote });
      continue;
    }
    for (const m of matches) {
      if (a.action === "set_quantity" && a.quantity !== null) {
        ops.push({ op: "set_quantity", itemId: m.id, quantity: a.quantity, quote: a.quote });
        break; // a quantity applies to one line
      }
      if (a.action === "staying" || a.action === "remove")
        ops.push({ op: "set_staying", itemId: m.id, quote: a.quote });
    }
  }
  return ops;
}
