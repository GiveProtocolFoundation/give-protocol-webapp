/**
 * Lightweight per-isolate sliding-window rate limiter for Edge Functions.
 * @module _shared/rate-limit
 * @description Provides in-memory per-IP throttling on payment initialization
 * endpoints (GIV-1065) to mitigate automated checkout-session minting and
 * card-testing abuse. Note that Supabase Edge Functions run across multiple
 * isolates, so this limiter enforces a per-isolate bound layered on top of
 * Supabase gateway rate limits.
 */

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;

  constructor(maxRequests: number, windowMs: number, maxKeys = 10_000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.maxKeys = maxKeys;
  }

  /**
   * Checks whether `key` is within its rate limit at timestamp `nowMs`.
   * Records the attempt when allowed.
   */
  check(key: string, nowMs = Date.now()): RateLimitResult {
    const cutoff = nowMs - this.windowMs;
    const existing = this.hits.get(key) ?? [];
    const recent = existing.filter((ts) => ts > cutoff);

    if (recent.length >= this.maxRequests) {
      this.hits.set(key, recent);
      const oldest = recent[0];
      const retryAfterMs = Math.max(1_000, oldest + this.windowMs - nowMs);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1_000),
      };
    }

    recent.push(nowMs);
    this.hits.set(key, recent);

    // Opportunistic bound on map size to prevent unbounded memory growth
    if (this.hits.size > this.maxKeys) {
      for (const [k, timestamps] of this.hits.entries()) {
        if (timestamps.every((ts) => ts <= cutoff)) {
          this.hits.delete(k);
        }
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - recent.length),
      retryAfterSeconds: 0,
    };
  }
}

/**
 * Extracts a client IP key from standard proxy headers.
 */
export function extractClientIp(req: Request): string {
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;

  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  return "unknown";
}
