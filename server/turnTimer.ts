import { chooseBotAction } from '../src/engine/bots/chooseAction.ts';
import { TRADE_OFFER_EXPIRY_MS } from '../src/data/boardData.ts';
import { getLegalActions } from '../src/engine/legal.ts';
import type { Action, GameState, PlayerId, Rng } from '../src/engine/types.ts';

/** Consecutive auto-plays before a human seat is converted to Casual bot cover. */
export const AFK_MAX_STRIKES = 2;

export { TRADE_OFFER_EXPIRY_MS };

/** Strike count after one timer auto-play; `convert` says the seat should become bot cover now. */
export function registerAutoPlayStrikes(current: number): { strikes: number; convert: boolean } {
  const strikes = current + 1;
  return { strikes, convert: strikes >= AFK_MAX_STRIKES };
}

/** Any manual action by the player clears their consecutive strikes. */
export function registerManualActionStrikes(): number {
  return 0;
}

/** Injectable clock so tests can drive time without real timers. */
export interface TurnTimerClock {
  now(): number;
}

/** Injectable scheduler: the tracker never calls global setTimeout directly. */
export interface TurnTimerScheduler {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** One pending decision a human must make before the timer expires. */
export interface PendingDecision {
  playerId: PlayerId;
  /** Phase kind ('AWAIT_ROLL', 'DEBT', …) or 'TRADE_RESPONSE' for an open trade offer. */
  phase: string;
  /** Unique per decision instance; the server passes `${playerId}|${phase}|${version}`. */
  key: string;
}

export interface TurnDeadline {
  playerId: PlayerId;
  phase: string;
  /** Epoch ms (server clock) at which the decision expires. While paused this is now+remaining. */
  atMs: number;
}

export interface TurnTimerHooks {
  clock: TurnTimerClock;
  scheduler: TurnTimerScheduler;
  /** Fired once when the current decision's deadline passes. */
  onExpire: (decision: PendingDecision) => void;
}

/**
 * Whose decision is pending right now, or null when nobody human needs to act.
 *
 * Priority: GAME_OVER/RESOLVING/AUCTION → none (auction has its own timer);
 * DEBT → the debtor; an open trade offer → the recipient (the proposer waits);
 * otherwise the current player. `isTimerSeat` restricts to human-controlled seats.
 * The key includes the room version so any applied action starts a fresh deadline
 * for the next decision.
 */
export function pendingTurnDecision(
  state: GameState,
  version: number,
  isTimerSeat: (playerId: PlayerId) => boolean,
): PendingDecision | null {
  const kind = state.phase.kind;
  if (kind === 'GAME_OVER' || kind === 'RESOLVING' || kind === 'AUCTION') return null;

  const decide = (playerId: PlayerId, phase: string): PendingDecision | null =>
    isTimerSeat(playerId) ? { playerId, phase, key: `${playerId}|${phase}|${version}` } : null;

  if (kind === 'DEBT') {
    const debtor = state.debtQueue[0]?.debtorId;
    return debtor ? decide(debtor, 'DEBT') : null;
  }

  const offer = state.tradeOffer;
  if (offer && (kind === 'AWAIT_ROLL' || kind === 'AWAIT_BUY' || kind === 'AWAIT_END')) {
    const recipient = decide(offer.toId, 'TRADE_RESPONSE');
    if (recipient) return recipient;
    // Recipient is a bot: the bot loop answers within a second, so fall through
    // to the current player's own pending decision.
  }

  const current = state.players[state.currentIdx];
  return current ? decide(current.id, kind) : null;
}

/**
 * The open-offer expiry decision: the recipient of an open trade offer, timed
 * by the dedicated trade tracker (fixed TRADE_OFFER_EXPIRY_MS, independent of
 * the turn-timer setting). The key carries the offer id (not the room version)
 * so unrelated actions don't restart the 60s clock, but a counter-offer (new
 * id) does. Bot-covered recipients answer via the bot loop instead.
 */
export function pendingTradeExpiry(
  state: GameState,
  isTimerSeat: (playerId: PlayerId) => boolean,
): PendingDecision | null {
  const offer = state.tradeOffer;
  if (!offer) return null;
  const kind = state.phase.kind;
  if (kind !== 'AWAIT_ROLL' && kind !== 'AWAIT_BUY' && kind !== 'AWAIT_END') return null;
  if (!isTimerSeat(offer.toId)) return null;
  return { playerId: offer.toId, phase: 'TRADE_RESPONSE', key: `${offer.toId}|TRADE_RESPONSE|${offer.id}` };
}

/** Action types the AFK auto-player may ever take (never BUY/BUILD/BID/PROPOSE…). */
const AUTO_PLAY_SAFE_TYPES: ReadonlySet<Action['type']> = new Set([
  'ROLL_DICE',
  'PASS_BUY',
  'END_TURN',
  'DECLINE_TRADE',
  'SELL_BUILDING',
  'MORTGAGE',
  'DECLARE_BANKRUPTCY',
]);

/**
 * Picks the action the turn timer plays for an AFK human: the Casual bot's choice
 * when it is in the safe set, otherwise a deterministic safe fallback from
 * `getLegalActions`. Returns null when the player has no safe legal action.
 */
export function autoPlayAction(state: GameState, playerId: PlayerId, rng: Rng): Action | null {
  const legal = getLegalActions(state, playerId);
  if (legal.length === 0) return null;
  const of = (t: Action['type']) => legal.find((a) => a.type === t);

  // An open offer owed a response is always declined, whatever the phase.
  if (state.tradeOffer?.toId === playerId) {
    const decline = of('DECLINE_TRADE');
    if (decline) {
      return { ...(decline as Extract<Action, { type: 'DECLINE_TRADE' }>), reasonCode: 'EXPIRED', reasonText: 'No response before the timer ran out' };
    }
  }

  const bot = chooseBotAction(state, playerId, 'CASUAL', rng);
  if (bot && AUTO_PLAY_SAFE_TYPES.has(bot.type)) return bot;

  return (
    of('ROLL_DICE') ??
    of('PASS_BUY') ??
    of('SELL_BUILDING') ??
    of('MORTGAGE') ??
    of('DECLARE_BANKRUPTCY') ??
    of('END_TURN') ??
    null
  );
}

/**
 * Tracks one room's pending-decision deadline. `sync()` is called after every
 * state change (and on connect/disconnect/pause transitions):
 * - a new decision key (actor, phase or version changed) starts a fresh deadline;
 * - `paused` freezes the remaining time instead of letting it run out;
 * - a null decision or a non-positive duration clears the deadline.
 * Expiry fires through the injected scheduler; a generation token makes stale
 * timers (racing a manual action) harmless no-ops.
 */
export class TurnTimerTracker {
  private decision: PendingDecision | null = null;
  private deadlineAt: number | null = null;
  private remainingMs: number | null = null;
  private paused = false;
  private timer: unknown = null;
  private generation = 0;

  constructor(
    private readonly hooks: TurnTimerHooks,
    private readonly durationMs: () => number,
  ) {}

  /** Current deadline for snapshots, or null when no decision is being timed. */
  current(): TurnDeadline | null {
    if (!this.decision) return null;
    const atMs = this.paused
      ? this.remainingMs === null
        ? null
        : this.hooks.clock.now() + this.remainingMs
      : this.deadlineAt;
    return atMs === null ? null : { playerId: this.decision.playerId, phase: this.decision.phase, atMs };
  }

  /** The decision currently being timed (null when idle/disabled). */
  pending(): PendingDecision | null {
    return this.decision;
  }

  /** True while a live deadline is frozen (disconnect/grace, room paused, or no humans present). */
  isPaused(): boolean {
    return this.decision !== null && this.paused;
  }

  sync(decision: PendingDecision | null, paused: boolean): void {
    const duration = this.durationMs();
    if (!decision || duration <= 0) {
      this.clear();
      this.paused = paused;
      return;
    }

    const sameKey = this.decision?.key === decision.key;
    if (!sameKey) {
      this.decision = decision;
      this.paused = paused;
      this.remainingMs = paused ? duration : null;
      this.deadlineAt = paused ? null : this.hooks.clock.now() + duration;
    } else if (paused && !this.paused) {
      // Freeze: keep whatever was left when the pause began.
      this.remainingMs = this.deadlineAt === null ? duration : Math.max(0, this.deadlineAt - this.hooks.clock.now());
      this.deadlineAt = null;
    } else if (!paused && this.paused) {
      this.deadlineAt = this.hooks.clock.now() + (this.remainingMs ?? duration);
      this.remainingMs = null;
    }
    this.paused = paused;
    this.arm();
  }

  /** Cancel everything (room cleanup). */
  clear(): void {
    this.generation += 1;
    if (this.timer !== null) {
      this.hooks.scheduler.clearTimeout(this.timer);
      this.timer = null;
    }
    this.decision = null;
    this.deadlineAt = null;
    this.remainingMs = null;
  }

  private arm(): void {
    this.generation += 1;
    if (this.timer !== null) {
      this.hooks.scheduler.clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.decision || this.paused || this.deadlineAt === null) return;
    const delay = Math.max(0, this.deadlineAt - this.hooks.clock.now());
    const generation = this.generation;
    const decision = this.decision;
    this.timer = this.hooks.scheduler.setTimeout(() => {
      if (generation !== this.generation) return; // superseded by a newer sync
      this.timer = null;
      this.hooks.onExpire(decision);
    }, delay);
  }
}
