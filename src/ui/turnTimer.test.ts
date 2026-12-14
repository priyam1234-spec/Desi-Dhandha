import { describe, expect, it } from 'vitest';
import { TURN_TIMER_TICK_AT_MS, TURN_TIMER_URGENT_MS, displayRemainingMs, isUrgent, remainingMs } from './turnTimer.ts';
import type { TurnTimerView } from './turnTimer.ts';

function view(atMs: number, serverNow: number, receivedAt: number, paused = false): TurnTimerView {
  return { deadline: { playerId: 'p1', phase: 'AWAIT_ROLL', atMs }, serverNow, receivedAt, paused };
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

describe('displayRemainingMs (paused snapshots)', () => {
  it('freezes at the receipt-time remaining while paused, however much client time passes', () => {
    // 20s remained when the paused snapshot arrived; 10 minutes of client time later
    // the display must still show 20s (no extrapolation toward/past zero).
    const v = view(1_020_000, 1_000_000, 5_000, true);
    expect(displayRemainingMs(v, 5_000)).toBe(20_000);
    expect(displayRemainingMs(v, 605_000)).toBe(20_000);
  });

  it('resumes extrapolating once a later snapshot reports running again', () => {
    // After reconnect the server re-anchors: at receipt 25s left, running.
    const v = view(2_525_000, 2_500_000, 100_000, false);
    expect(displayRemainingMs(v, 100_000)).toBe(25_000);
    expect(displayRemainingMs(v, 105_000)).toBe(20_000);
  });

  it('unpaused display matches remainingMs exactly', () => {
    const v = view(1_030_000, 1_000_000, 5_000, false);
    expect(displayRemainingMs(v, 9_000)).toBe(remainingMs(v, 9_000));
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
