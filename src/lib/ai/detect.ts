import type { z } from "zod";
import { dedupeItems } from "./dedupe";
import { parseModelJson } from "./parse";
import { withProviderRetry } from "./retry";
import { detectionSchema, verificationSchema, type DetectedItem } from "./schema";
import {
  InvalidResponseError,
  type CatalogEntry,
  type ModelCall,
  type VisionImage,
  type VisionProvider,
  type VisionTask,
} from "./types";

export interface RunOptions {
  /** Extra attempts after an invalid / schema-mismatched reply (each re-asks with a repair hint). */
  maxInvalidRetries?: number;
  /** Attempts per call for transient provider failures. */
  providerAttempts?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const DEFAULTS = { maxInvalidRetries: 2, providerAttempts: 3, baseDelayMs: 1000 };

/** Runs one task until it returns schema-valid JSON, handling transient errors and invalid replies separately. */
export async function runTask<S extends z.ZodType>(
  provider: VisionProvider,
  task: VisionTask,
  schema: S,
  opts: RunOptions = {},
): Promise<{ data: z.infer<S>; calls: ModelCall[] }> {
  const o = { ...DEFAULTS, ...opts };
  const calls: ModelCall[] = [];
  let repairHint: string | undefined;
  let lastError: InvalidResponseError | undefined;
  for (let attempt = 0; attempt <= o.maxInvalidRetries; attempt++) {
    const call = await withProviderRetry(() => provider.run(task, { repairHint }), {
      attempts: o.providerAttempts,
      baseDelayMs: o.baseDelayMs,
      sleep: o.sleep,
    }).catch((err: unknown) => {
      if (err instanceof InvalidResponseError) return { invalid: err } as const;
      throw err;
    });
    if ("invalid" in call) {
      lastError = call.invalid;
      repairHint = call.invalid.message;
      continue;
    }
    calls.push(call);
    try {
      return { data: parseModelJson(schema, call.text), calls };
    } catch (err) {
      if (!(err instanceof InvalidResponseError)) throw err;
      lastError = err;
      repairHint = err.message;
    }
  }
  throw lastError ?? new InvalidResponseError("no valid response", "");
}

export interface RoomDetectionInput {
  roomName: string;
  images: VisionImage[];
  catalog: CatalogEntry[];
}

export interface NormalisedItem {
  key: string; // always resolved to a catalog key (unknown items map to other_small/medium/large)
  label: string;
  quantity: number;
  confidence: number;
  photoIds: string[];
  notes: string;
}

export interface RoomDetectionResult {
  items: NormalisedItem[];
  warnings: string[];
  calls: ModelCall[];
  verificationChanges: string[];
}

/** Cleans model output: drops unknown keys, out-of-range photo indexes, then de-duplicates. */
export function normaliseDetected(
  items: DetectedItem[],
  photoCount: number,
  catalog: CatalogEntry[],
): DetectedItem[] {
  const known = new Set(catalog.map((c) => c.key));
  const cleaned = items.map((it) => ({
    ...it,
    key: it.key && known.has(it.key) ? it.key : null,
    photos: [...new Set(it.photos.filter((p) => p >= 1 && p <= photoCount))].sort((a, b) => a - b),
  }));
  return dedupeItems(cleaned);
}

export function resolveKey(it: DetectedItem, catalog: CatalogEntry[]): string {
  if (it.key) return it.key;
  const fallback = `other_${it.size}`;
  return catalog.some((c) => c.key === fallback) ? fallback : (catalog[0]?.key ?? fallback);
}

/**
 * Detect → normalise/dedupe → verify (second pass looking for duplicates, missing items and errors) →
 * normalise/dedupe. If the verification pass fails, the first-pass list is kept and a warning recorded.
 */
export async function detectRoom(
  provider: VisionProvider,
  input: RoomDetectionInput,
  opts: RunOptions = {},
): Promise<RoomDetectionResult> {
  const warnings: string[] = [];
  const n = input.images.length;
  if (n === 0) return { items: [], warnings: ["no_photos"], calls: [], verificationChanges: [] };

  const first = await runTask(provider, { kind: "detect", ...input }, detectionSchema, opts);
  let items = normaliseDetected(first.data.items, n, input.catalog);
  const calls = [...first.calls];
  let verificationChanges: string[] = [];

  try {
    const second = await runTask(
      provider,
      {
        kind: "verify",
        ...input,
        items: items.map((i) => ({ key: i.key, label: i.label, quantity: i.quantity, photos: i.photos })),
      },
      verificationSchema,
      opts,
    );
    calls.push(...second.calls);
    items = normaliseDetected(second.data.items, n, input.catalog);
    verificationChanges = second.data.changes.map((c) => `${c.type}: ${c.description}`);
  } catch (err) {
    warnings.push(`verification_failed: ${err instanceof Error ? err.message.slice(0, 120) : "unknown"}`);
  }

  return {
    items: items.map((it) => ({
      key: resolveKey(it, input.catalog),
      label: it.label,
      quantity: it.quantity,
      confidence: it.confidence,
      photoIds: it.photos.map((p) => input.images[p - 1]!.id),
      notes: it.notes,
    })),
    warnings,
    calls,
    verificationChanges,
  };
}
