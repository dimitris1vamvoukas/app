"use client";

/** Max edge and quality for in-browser compression (a 12 MP phone photo becomes ~300–600 KB). */
const MAX_EDGE = 1600;
const QUALITY = 0.82;

/** Compresses a photo in the browser. Falls back to the original file if the browser can't decode it. */
export async function compressImage(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

export type UploadOutcome =
  { ok: true; id?: string; url?: string } | { ok: false; error: string; retryable: boolean };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function waitForOnline(): Promise<void> {
  if (typeof navigator === "undefined" || navigator.onLine) return Promise.resolve();
  return new Promise((resolve) => window.addEventListener("online", () => resolve(), { once: true }));
}

/**
 * Uploads with exponential backoff (1s, 2s, 4s, 8s) and waits for connectivity to come back. Safe to retry: the
 * server de-duplicates on clientId.
 */
export async function uploadWithRetry(
  url: string,
  form: () => FormData,
  onRetry?: (attempt: number) => void,
  attempts = 5,
): Promise<UploadOutcome> {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    await waitForOnline();
    try {
      const res = await fetch(url, { method: "POST", body: form() });
      if (res.ok) return { ok: true, ...((await res.json()) as { id?: string; url?: string }) };
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      const retryable = res.status >= 500 || res.status === 429 || res.status === 408;
      if (!retryable) return { ok: false, error: body.error ?? `http_${res.status}`, retryable: false };
    } catch {
      // network error → retry
    }
    if (attempt < attempts) {
      onRetry?.(attempt);
      await sleep(1000 * 2 ** (attempt - 1));
    }
  }
  return { ok: false, error: "network", retryable: true };
}
