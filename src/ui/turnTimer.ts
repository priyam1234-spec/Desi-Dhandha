import type { TurnDeadline } from '../net/protocol.ts';

/** Snapshot deadline anchored to the client clock at receipt, for skew-corrected countdowns. */
export interface TurnTimerView {
  deadline: TurnDeadline;
  /** Server clock when the snapshot was built. */
  serverNow: number;
  /** Client clock (Date.now()) when that snapshot was received. */
  receivedAt: number;
  /** True while the server has the timer frozen (disconnect/grace, room paused, no humans). */
  paused: boolean;
}

/** At or below this remaining time the countdown turns urgent. */
export const TURN_TIMER_URGENT_MS = 10_000;
/** A tick sound plays when the countdown crosses this remaining time (own turn only). */
export const TURN_TIMER_TICK_AT_MS = 5_000;

/**
 * Milliseconds left until the deadline, correcting for clock skew: the server's
 * `atMs`/`serverNow` pair defines the remaining time at receipt; client elapsed
 * time since receipt counts down from there. Paused deadlines arrive with a
 * shifting `atMs`, so the remaining time correctly stays frozen.
 */
export function remainingMs(view: TurnTimerView, clientNow: number): number {
  const remainingAtReceipt = view.deadline.atMs - view.serverNow;
  return remainingAtReceipt - (clientNow - view.receivedAt);
}

export function isUrgent(remaining: number): boolean {
  return remaining <= TURN_TIMER_URGENT_MS;
}

/**
 * Remaining time to DISPLAY: while paused, the value frozen at snapshot receipt
 * (never extrapolated toward/past zero); otherwise the live skew-corrected value.
 */
export function displayRemainingMs(view: TurnTimerView, clientNow: number): number {
  return remainingMs(view, view.paused ? view.receivedAt : clientNow);
}
