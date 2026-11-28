/**
 * Pure image-quality helpers operating on 8-bit grayscale pixel buffers (no I/O, easy to unit test).
 */

/** Variance of the 3x3 Laplacian. Low values = few edges = blurry. */
export function laplacianVariance(gray: Uint8Array | Buffer, width: number, height: number): number {
  if (width < 3 || height < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const i = row + x;
      const v = gray[i - width]! + gray[i + width]! + gray[i - 1]! + gray[i + 1]! - 4 * gray[i]!;
      sum += v;
      sumSq += v * v;
      n++;
    }
  }
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

/** Below this Laplacian variance (measured on a 512px-wide grayscale) a photo is flagged as blurry. */
export const BLUR_THRESHOLD = 40;

const DCT_SIZE = 32;
const HASH_SIZE = 8;
const cosTable: number[][] = Array.from({ length: HASH_SIZE }, (_, u) =>
  Array.from({ length: DCT_SIZE }, (_, x) => Math.cos(((2 * x + 1) * u * Math.PI) / (2 * DCT_SIZE))),
);

/**
 * Perceptual hash (pHash): 32x32 grayscale → 2D DCT → top-left 8x8 low frequencies (minus DC) compared
 * against their median → 64-bit hash as 16 hex chars. Robust to resizing, compression and small edits.
 */
export function perceptualHash(gray32: Uint8Array | Buffer): string {
  if (gray32.length !== DCT_SIZE * DCT_SIZE) throw new Error("pHash expects a 32x32 grayscale buffer");
  const coeffs: number[] = [];
  for (let u = 0; u < HASH_SIZE; u++) {
    for (let v = 0; v < HASH_SIZE; v++) {
      let s = 0;
      for (let y = 0; y < DCT_SIZE; y++) {
        const cy = cosTable[u]![y]!;
        for (let x = 0; x < DCT_SIZE; x++) s += gray32[y * DCT_SIZE + x]! * cy * cosTable[v]![x]!;
      }
      coeffs.push(s);
    }
  }
  const ac = coeffs.slice(1);
  const median = [...ac].sort((a, b) => a - b)[Math.floor(ac.length / 2)]!;
  let bits = "";
  for (const c of coeffs) bits += c > median ? "1" : "0";
  let hex = "";
  for (let i = 0; i < 64; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  return hex;
}

export function hammingDistance(a: string, b: string): number {
  if (a.length !== b.length) return 64;
  let d = 0;
  for (let i = 0; i < a.length; i++) {
    let x = parseInt(a[i]!, 16) ^ parseInt(b[i]!, 16);
    while (x) {
      d += x & 1;
      x >>= 1;
    }
  }
  return d;
}

/** Hashes within this Hamming distance are treated as the same shot. */
export const DUPLICATE_DISTANCE = 6;

export interface PhotoQuality {
  id: string;
  blurScore: number;
  phash: string;
}

export interface QualityVerdict {
  id: string;
  status: "ok" | "blurry" | "duplicate";
  duplicateOf?: string;
}

/**
 * Classifies a room's photos. Blurry photos are dropped. Among near-identical photos the sharpest is kept.
 * If *every* photo in a room is blurry, the sharpest one is kept anyway (with a warning upstream) so a room is
 * never analysed with zero photos.
 */
export function classifyPhotos(photos: PhotoQuality[], blurThreshold = BLUR_THRESHOLD): QualityVerdict[] {
  const verdicts = new Map<string, QualityVerdict>();
  const sorted = [...photos].sort((a, b) => b.blurScore - a.blurScore);
  const kept: PhotoQuality[] = [];
  for (const p of sorted) {
    const dup = kept.find((k) => hammingDistance(k.phash, p.phash) <= DUPLICATE_DISTANCE);
    if (dup) {
      verdicts.set(p.id, { id: p.id, status: "duplicate", duplicateOf: dup.id });
      continue;
    }
    if (p.blurScore < blurThreshold) {
      verdicts.set(p.id, { id: p.id, status: "blurry" });
      continue;
    }
    kept.push(p);
    verdicts.set(p.id, { id: p.id, status: "ok" });
  }
  if (kept.length === 0 && sorted.length > 0) {
    const best = sorted[0]!;
    verdicts.set(best.id, { id: best.id, status: "ok" });
  }
  return photos.map((p) => verdicts.get(p.id)!);
}
