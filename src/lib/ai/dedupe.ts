import type { DetectedItem } from "./schema";

/**
 * Safety net against double counting, applied after the model (which is already told to de-duplicate).
 *
 * Entries with the same catalog key (or, for uncatalogued items, the same normalised label) are merged:
 *  - If they share at least one photo, both were visible at the same time → different objects → quantities add.
 *  - If their photo sets are disjoint, it is most likely the same object seen from another angle → keep the
 *    larger quantity (never add).
 * Confidence of a merged entry is the minimum of the parts (merging is itself a source of uncertainty).
 */
export function dedupeItems(items: DetectedItem[]): DetectedItem[] {
  const groups = new Map<string, DetectedItem[]>();
  for (const it of items) {
    const k = groupKey(it);
    const g = groups.get(k);
    if (g) g.push(it);
    else groups.set(k, [it]);
  }
  const out: DetectedItem[] = [];
  for (const group of groups.values()) {
    if (group.length === 1) {
      out.push(group[0]!);
      continue;
    }
    out.push(mergeGroup(group));
  }
  return out;
}

function groupKey(it: DetectedItem) {
  return it.key ? `key:${it.key}` : `label:${normaliseLabel(it.label)}`;
}

export function normaliseLabel(label: string) {
  return label
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\b(the|a|an|large|small|big|grey|gray|black|white|brown|wooden|old)\b/g, " ")
    .replace(/s\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function mergeGroup(group: DetectedItem[]): DetectedItem {
  // Cluster entries whose photo sets overlap (co-visible → distinct objects within a cluster are summed).
  const clusters: { photos: Set<number>; quantity: number }[] = [];
  for (const it of group) {
    const photos = new Set(it.photos);
    const hit = clusters.find((c) => [...photos].some((p) => c.photos.has(p)));
    if (hit && photos.size > 0) {
      for (const p of photos) hit.photos.add(p);
      hit.quantity += it.quantity;
    } else {
      clusters.push({ photos, quantity: it.quantity });
    }
  }
  // Separate clusters = the same objects photographed from different places → take the max.
  const quantity = Math.max(...clusters.map((c) => c.quantity));
  const first = group[0]!;
  return {
    ...first,
    quantity,
    confidence: Math.min(...group.map((g) => g.confidence)),
    photos: [...new Set(group.flatMap((g) => g.photos))].sort((a, b) => a - b),
    notes: group
      .map((g) => g.notes)
      .filter(Boolean)
      .join("; ")
      .slice(0, 200),
  };
}
