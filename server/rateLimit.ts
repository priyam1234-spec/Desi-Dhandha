/** Default attempt budgets per network key, per window. */
export const RATE_WINDOW_MS = 60_000;
export const CREATE_RATE_LIMIT = 10;
export const JOIN_RATE_LIMIT = 30;

/** Friendly, non-technical message shown to a rate-limited player. */
export const RATE_LIMITED_MESSAGE = 'Too many attempts from your network. Please wait a minute and try again.';

export interface RateLimitDecision {
  allowed: boolean;
  /** Milliseconds until the oldest attempt leaves the window (0 when allowed). */
  retryAfterMs: number;
  remaining: number;
}

/**
 * Sliding-window limiter: at most `limit` attempts per `windowMs` for a key.
 * Pure and clock-injectable so it can be unit-tested without real time.
 */
export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {
    if (limit < 1) throw new Error('limit must be at least 1');
    if (windowMs < 1) throw new Error('windowMs must be at least 1');
  }

  check(key: string, now = Date.now()): RateLimitDecision {
    const cutoff = now - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((at) => at > cutoff);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      const retryAfterMs = Math.max(1, Math.min(...recent) + this.windowMs - now);
      return { allowed: false, retryAfterMs, remaining: 0 };
    }
    recent.push(now);
    this.hits.set(key, recent);
    return { allowed: true, retryAfterMs: 0, remaining: this.limit - recent.length };
  }

  /** Drop expired keys so the map does not grow with old clients. */
  prune(now = Date.now()): void {
    const cutoff = now - this.windowMs;
    for (const [key, hits] of this.hits) {
      const recent = hits.filter((at) => at > cutoff);
      if (recent.length === 0) this.hits.delete(key);
      else this.hits.set(key, recent);
    }
  }

  get size(): number {
    return this.hits.size;
  }

  clear(): void {
    this.hits.clear();
  }
}
