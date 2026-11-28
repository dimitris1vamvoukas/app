/**
 * Fixed-window rate limiter. In-memory per server instance: good enough for an MVP on a few instances.
 * For strict global limits across many serverless instances, back this with Redis/Upstash (see SETUP.md).
 */
const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
): { ok: boolean; retryAfterMs: number } {
  // RATE_LIMIT_SCALE lets the e2e suite (many sign-ups from one IP) raise limits without disabling them.
  limit = limit * Math.max(1, Number(process.env.RATE_LIMIT_SCALE ?? 1) || 1);
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    if (buckets.size > 50_000) prune(now);
    return { ok: true, retryAfterMs: 0 };
  }
  bucket.count += 1;
  return bucket.count > limit
    ? { ok: false, retryAfterMs: bucket.resetAt - now }
    : { ok: true, retryAfterMs: 0 };
}

function prune(now: number) {
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
}

export function resetRateLimits() {
  buckets.clear();
}

/** True if `key` has already used up `limit` in its current window (does not count a hit). */
export function isRateLimited(key: string, limit: number): boolean {
  limit = limit * Math.max(1, Number(process.env.RATE_LIMIT_SCALE ?? 1) || 1);
  const b = buckets.get(key);
  return !!b && b.resetAt > Date.now() && b.count >= limit;
}
