const DEFAULT_MAX_ATTEMPTS = 10;
const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const PRUNE_THRESHOLD = 1000;

interface RateLimitBucket {
  readonly count: number;
  readonly resetAt: number;
}

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly retryAfterSec: number;
}

const buckets = new Map<string, RateLimitBucket>();

function pruneExpiredBuckets(now: number): void {
  if (buckets.size < PRUNE_THRESHOLD) {
    return;
  }
  for (const [bucketKey, bucket] of buckets.entries()) {
    if (bucket.resetAt <= now) {
      buckets.delete(bucketKey);
    }
  }
}

/**
 * Sliding-reset fixed-window in-memory rate limiter.
 * Default policy: 10 attempts per 15 minutes (`retryAfterSec > 0` on block).
 */
export function checkRateLimit(
  key: string,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  windowMs = DEFAULT_WINDOW_MS
): RateLimitResult {
  if (typeof key !== "string" || key.length === 0) {
    throw new Error("Rate limit key must be a non-empty string");
  }

  const now = Date.now();
  pruneExpiredBuckets(now);

  const safeWindowMs = Math.max(1, windowMs);
  const existing = buckets.get(key);

  if (!existing || existing.resetAt <= now) {
    if (maxAttempts <= 0) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil(safeWindowMs / 1000)),
      };
    }
    buckets.set(key, { count: 1, resetAt: now + safeWindowMs });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (existing.count >= maxAttempts) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  buckets.set(key, {
    count: existing.count + 1,
    resetAt: existing.resetAt,
  });
  return { allowed: true, retryAfterSec: 0 };
}

/**
 * Clears any recorded attempts for the given rate limit key.
 */
export function resetRateLimit(key: string): void {
  buckets.delete(key);
}
