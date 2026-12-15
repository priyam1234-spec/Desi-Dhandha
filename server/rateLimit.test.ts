import { describe, expect, it } from 'vitest';
import { SlidingWindowLimiter } from './rateLimit.ts';

describe('SlidingWindowLimiter', () => {
  it('allows up to the limit, then blocks within the window', () => {
    const limiter = new SlidingWindowLimiter(2, 1000);
    expect(limiter.check('ip', 0)).toMatchObject({ allowed: true, remaining: 1 });
    expect(limiter.check('ip', 10)).toMatchObject({ allowed: true, remaining: 0 });
    expect(limiter.check('ip', 20)).toMatchObject({ allowed: false, remaining: 0 });
    expect(limiter.check('ip', 20).retryAfterMs).toBe(980);
  });

  it('tracks keys independently', () => {
    const limiter = new SlidingWindowLimiter(1, 1000);
    expect(limiter.check('a', 0).allowed).toBe(true);
    expect(limiter.check('a', 1).allowed).toBe(false);
    expect(limiter.check('b', 1).allowed).toBe(true);
  });

  it('frees a slot once the oldest attempt leaves the window', () => {
    const limiter = new SlidingWindowLimiter(2, 1000);
    expect(limiter.check('ip', 0).allowed).toBe(true);
    expect(limiter.check('ip', 100).allowed).toBe(true);
    expect(limiter.check('ip', 500).allowed).toBe(false);
    // At 1001 the attempt from t=0 expires, leaving one slot free.
    expect(limiter.check('ip', 1001).allowed).toBe(true);
    expect(limiter.check('ip', 1002).allowed).toBe(false);
  });

  it('prune drops keys with no live attempts', () => {
    const limiter = new SlidingWindowLimiter(1, 1000);
    limiter.check('old', 0);
    limiter.check('fresh', 900);
    expect(limiter.size).toBe(2);
    limiter.prune(1101);
    expect(limiter.size).toBe(1);
    limiter.prune(5000);
    expect(limiter.size).toBe(0);
  });

  it('clear resets all keys', () => {
    const limiter = new SlidingWindowLimiter(1, 1000);
    limiter.check('ip', 0);
    limiter.clear();
    expect(limiter.size).toBe(0);
    expect(limiter.check('ip', 1).allowed).toBe(true);
  });
});
