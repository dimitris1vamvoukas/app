import { ProviderError } from "./types";

export interface RetryOptions {
  attempts: number;
  baseDelayMs: number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Retries transient provider failures (429/5xx/timeouts) with exponential backoff + jitter. */
export async function withProviderRetry<T>(
  fn: (attempt: number) => Promise<T>,
  opts: RetryOptions,
): Promise<T> {
  const sleep = opts.sleep ?? defaultSleep;
  let lastError: unknown;
  for (let attempt = 1; attempt <= opts.attempts; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      const retryable = err instanceof ProviderError ? err.retryable : isTransient(err);
      if (!retryable || attempt === opts.attempts) throw err;
      const delay = opts.baseDelayMs * 2 ** (attempt - 1) * (0.75 + Math.random() * 0.5);
      await sleep(delay);
    }
  }
  throw lastError;
}

function isTransient(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return /timeout|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|fetch failed|aborted/i.test(err.message);
}

/** Maps an HTTP status from any provider to a ProviderError. */
export function providerErrorFromStatus(provider: string, status: number | undefined, message: string) {
  const retryable =
    status === undefined || status === 408 || status === 409 || status === 429 || status >= 500;
  return new ProviderError(`${provider}: ${message}`, retryable, status);
}
