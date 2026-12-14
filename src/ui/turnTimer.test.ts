import { describe, expect, it } from 'vitest';
import { TURN_TIMER_TICK_AT_MS, TURN_TIMER_URGENT_MS, isUrgent, remainingMs } from './turnTimer.ts';
import type { TurnTimerView } from './turnTimer.ts';

function view(atMs: number, serverNow: number, receivedAt: number): TurnTimerView {
  return { deadline: { playerId: 'p1', phase: 'AWAIT_ROLL', atMs }, serverNow, receivedAt };
}

describe('remainingMs', () => {
  it('counts down from the server-provided remaining time', () => {
    // Server says 30s left at its now=1_000_000; client received it at its 5_000.
    const v = view(1_030_000, 1_000_000, 5_000);
    expect(remainingMs(v, 5_000)).toBe(30_000);
    expect(remainingMs(v, 6_500)).toBe(28_500);
  });

  it('is immune to absolute clock skew between client and server', () => {
    // Same server-side remaining, wildly different client clock: same answer.
    const a = view(1_030_000, 1_000_000, 5_000);
    const b = view(9_999_030_000, 9_999_000_000, 777_000);
    expect(remainingMs(a, 15_000)).toBe(remainingMs(b, 787_000));
  });

  it('goes negative past the deadline (server expiry may lag a snapshot)', () => {
    const v = view(1_030_000, 1_000_000, 5_000);
    expect(remainingMs(v, 40_000)).toBe(-5_000);
  });
});

describe('urgency thresholds', () => {
  it('turns urgent at the last 10 seconds', () => {
    expect(isUrgent(TURN_TIMER_URGENT_MS)).toBe(true);
    expect(isUrgent(TURN_TIMER_URGENT_MS + 1)).toBe(false);
    expect(isUrgent(0)).toBe(true);
  });

  it('tick mark is inside the urgent window', () => {
    expect(TURN_TIMER_TICK_AT_MS).toBeLessThan(TURN_TIMER_URGENT_MS);
  });
});
