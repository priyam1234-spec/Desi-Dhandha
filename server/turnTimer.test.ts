import { describe, expect, it } from 'vitest';
import { createGame } from '../src/engine/setup.ts';
import { createRng } from '../src/engine/rng.ts';
import type { GameState } from '../src/engine/types.ts';
import {
  AFK_MAX_STRIKES,
  TRADE_OFFER_EXPIRY_MS,
  TurnTimerTracker,
  autoPlayAction,
  pendingTradeExpiry,
  pendingTurnDecision,
  registerAutoPlayStrikes,
  registerManualActionStrikes,
} from './turnTimer.ts';
import type { PendingDecision } from './turnTimer.ts';

function makeState(): GameState {
  const { state } = createGame(
    {
      players: [
        { id: 'p1', name: 'One', tokenId: 'auto', color: '#fff', isBot: false },
        { id: 'p2', name: 'Two', tokenId: 'auto', color: '#000', isBot: false },
      ],
      houseRules: undefined,
    },
    createRng(42),
  );
  // createGame orders players by opening rolls; pin p1 first for readable assertions.
  state.players.sort((a, b) => (a.id === 'p1' ? -1 : b.id === 'p1' ? 1 : 0));
  state.currentIdx = 0;
  return state;
}

const humans = () => true;

describe('pendingTurnDecision', () => {
  it('AWAIT_ROLL targets the current player (jail decisions included)', () => {
    const s = makeState();
    s.phase = { kind: 'AWAIT_ROLL' };
    s.currentIdx = 1;
    s.players[1].inJail = true;
    expect(pendingTurnDecision(s, 5, humans)).toEqual({ playerId: 'p2', phase: 'AWAIT_ROLL', key: 'p2|AWAIT_ROLL|5' });
  });

  it('AWAIT_BUY and AWAIT_END target the current player', () => {
    const s = makeState();
    s.phase = { kind: 'AWAIT_BUY', tileId: 1 };
    expect(pendingTurnDecision(s, 1, humans)?.phase).toBe('AWAIT_BUY');
    s.phase = { kind: 'AWAIT_END' };
    expect(pendingTurnDecision(s, 2, humans)).toMatchObject({ playerId: 'p1', phase: 'AWAIT_END' });
  });

  it('DEBT targets the debtor, not the current player', () => {
    const s = makeState();
    s.phase = { kind: 'DEBT' };
    s.debtQueue = [{ debtorId: 'p2', payments: [{ to: 'BANK', amount: 300 }], reason: 'RENT' }];
    expect(pendingTurnDecision(s, 3, humans)).toMatchObject({ playerId: 'p2', phase: 'DEBT' });
  });

  it('an open trade offer targets the recipient with TRADE_RESPONSE', () => {
    const s = makeState();
    s.phase = { kind: 'AWAIT_ROLL' };
    s.currentIdx = 0;
    s.tradeOffer = {
      id: 1,
      fromId: 'p1',
      toId: 'p2',
      giveTileIds: [],
      getTileIds: [],
      giveCash: 100,
      getCash: 0,
      giveJailCardIds: [],
      getJailCardIds: [],
      clearMortgages: false,
    };
    expect(pendingTurnDecision(s, 4, humans)).toMatchObject({ playerId: 'p2', phase: 'TRADE_RESPONSE' });
  });

  it('returns null during AUCTION, RESOLVING and GAME_OVER', () => {
    const s = makeState();
    s.phase = { kind: 'AUCTION' };
    s.auction = { tileId: 1, highBid: 0, highBidderId: null, passed: [] };
    expect(pendingTurnDecision(s, 1, humans)).toBeNull();
    s.phase = { kind: 'RESOLVING' };
    expect(pendingTurnDecision(s, 1, humans)).toBeNull();
    s.phase = { kind: 'GAME_OVER', winnerId: 'p1', winnerIds: ['p1'], reason: 'LAST_PLAYER', standings: [] };
    expect(pendingTurnDecision(s, 1, humans)).toBeNull();
  });

  it('returns null for bot-controlled seats', () => {
    const s = makeState();
    s.phase = { kind: 'AWAIT_ROLL' };
    expect(pendingTurnDecision(s, 1, (id) => id !== 'p1')).toBeNull();
  });
});

describe('pendingTradeExpiry', () => {
  function withOffer(): GameState {
    const s = makeState();
    s.phase = { kind: 'AWAIT_ROLL' };
    s.currentIdx = 0;
    s.tradeOffer = {
      id: 7,
      fromId: 'p1',
      toId: 'p2',
      giveTileIds: [],
      getTileIds: [],
      giveCash: 100,
      getCash: 0,
      giveJailCardIds: [],
      getJailCardIds: [],
      clearMortgages: false,
    };
    return s;
  }

  it('targets the recipient with a key tied to the offer id (not the room version)', () => {
    const s = withOffer();
    expect(pendingTradeExpiry(s, humans)).toEqual({ playerId: 'p2', phase: 'TRADE_RESPONSE', key: 'p2|TRADE_RESPONSE|7' });
    // Unrelated state changes keep the same key, so the 60s clock is not restarted.
    s.players[0].cash += 1;
    expect(pendingTradeExpiry(s, humans)?.key).toBe('p2|TRADE_RESPONSE|7');
    // A counter-offer is a new offer id → fresh clock.
    s.tradeOffer = { ...s.tradeOffer!, id: 8, fromId: 'p2', toId: 'p1' };
    expect(pendingTradeExpiry(s, humans)?.key).toBe('p1|TRADE_RESPONSE|8');
  });

  it('returns null for bot recipients, wrong phases and no open offer', () => {
    const s = withOffer();
    expect(pendingTradeExpiry(s, (id) => id !== 'p2')).toBeNull();
    s.phase = { kind: 'AUCTION' };
    expect(pendingTradeExpiry(s, humans)).toBeNull();
    s.phase = { kind: 'AWAIT_ROLL' };
    s.tradeOffer = null;
    expect(pendingTradeExpiry(s, humans)).toBeNull();
  });

  it('the fixed expiry is 60 seconds', () => {
    expect(TRADE_OFFER_EXPIRY_MS).toBe(60_000);
  });
});

describe('autoPlayAction', () => {
  const rng = { int: () => 0 }; // CASUAL buy roll would say yes — must still be filtered out

  it('AWAIT_ROLL rolls (even in jail, like a Casual bot)', () => {
    const s = makeState();
    s.phase = { kind: 'AWAIT_ROLL' };
    s.players[0].inJail = true;
    expect(autoPlayAction(s, 'p1', rng)?.type).toBe('ROLL_DICE');
  });

  it('AWAIT_BUY passes instead of buying', () => {
    const s = makeState();
    s.phase = { kind: 'AWAIT_BUY', tileId: 1 };
    expect(autoPlayAction(s, 'p1', rng)?.type).toBe('PASS_BUY');
  });

  it('AWAIT_END ends the turn instead of building', () => {
    const s = makeState();
    s.phase = { kind: 'AWAIT_END' };
    s.players[0].cash = 5000; // flush enough that even CASUAL would build
    expect(autoPlayAction(s, 'p1', rng)?.type).toBe('END_TURN');
  });

  it('an open trade offer is declined', () => {
    const s = makeState();
    s.phase = { kind: 'AWAIT_ROLL' };
    s.tradeOffer = {
      id: 1,
      fromId: 'p2',
      toId: 'p1',
      giveTileIds: [],
      getTileIds: [],
      giveCash: 9999,
      getCash: 0,
      giveJailCardIds: [],
      getJailCardIds: [],
      clearMortgages: false,
    };
    expect(autoPlayAction(s, 'p1', rng)?.type).toBe('DECLINE_TRADE');
  });

  it('DEBT liquidates (mortgage) before declaring bankruptcy', () => {
    const s = makeState();
    s.phase = { kind: 'DEBT' };
    s.debtQueue = [{ debtorId: 'p1', payments: [{ to: 'BANK', amount: 500 }], reason: 'RENT' }];
    s.props[1].ownerId = 'p1';
    const action = autoPlayAction(s, 'p1', rng);
    expect(action?.type).toBe('MORTGAGE');
  });
});

describe('AFK strikes', () => {
  it('counts consecutive auto-plays and converts at the limit', () => {
    const first = registerAutoPlayStrikes(0);
    expect(first).toEqual({ strikes: 1, convert: false });
    const second = registerAutoPlayStrikes(first.strikes);
    expect(second.strikes).toBe(AFK_MAX_STRIKES);
    expect(second.convert).toBe(true);
  });

  it('a manual action resets strikes to zero', () => {
    expect(registerManualActionStrikes()).toBe(0);
    expect(registerAutoPlayStrikes(registerManualActionStrikes()).convert).toBe(false);
  });
});

/** Manual clock + scheduler: advance(ms) fires due timers in time order. */
function fakeTime() {
  let t = 0;
  let seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => t,
    scheduler: {
      setTimeout(fn: () => void, ms: number): number {
        const id = ++seq;
        timers.set(id, { at: t + ms, fn });
        return id;
      },
      clearTimeout(handle: unknown): void {
        timers.delete(handle as number);
      },
    },
    advance(ms: number): void {
      const target = t + ms;
      for (;;) {
        let dueId: number | null = null;
        let dueAt = Infinity;
        for (const [id, timer] of timers) {
          if (timer.at <= target && timer.at < dueAt) {
            dueId = id;
            dueAt = timer.at;
          }
        }
        if (dueId === null) break;
        const timer = timers.get(dueId)!;
        timers.delete(dueId);
        t = timer.at;
        timer.fn();
      }
      t = target;
    },
  };
}

describe('TurnTimerTracker', () => {
  const decision = (n: number): PendingDecision => ({ playerId: 'p1', phase: 'AWAIT_ROLL', key: `p1|AWAIT_ROLL|${n}` });

  function setup(durationMs = 30_000) {
    const time = fakeTime();
    const expired: PendingDecision[] = [];
    const tracker = new TurnTimerTracker(
      { clock: time, scheduler: time.scheduler, onExpire: (d) => expired.push(d) },
      () => durationMs,
    );
    return { time, tracker, expired };
  }

  it('expires after the configured duration', () => {
    const { time, tracker, expired } = setup();
    tracker.sync(decision(1), false);
    expect(tracker.current()).toEqual({ playerId: 'p1', phase: 'AWAIT_ROLL', atMs: 30_000 });
    time.advance(29_999);
    expect(expired).toEqual([]);
    time.advance(1);
    expect(expired).toEqual([decision(1)]);
  });

  it('a manual action (new decision key) resets the deadline and cancels the stale timer', () => {
    const { time, tracker, expired } = setup();
    tracker.sync(decision(1), false);
    time.advance(20_000);
    tracker.sync(decision(2), false); // player acted; fresh deadline from now
    expect(tracker.current()?.atMs).toBe(50_000);
    time.advance(20_000); // past the ORIGINAL deadline — stale timer must not fire
    expect(expired).toEqual([]);
    time.advance(10_000);
    expect(expired).toEqual([decision(2)]);
  });

  it('syncing the same key again does not extend the deadline', () => {
    const { time, tracker, expired } = setup();
    tracker.sync(decision(1), false);
    time.advance(10_000);
    tracker.sync(decision(1), false);
    expect(tracker.current()?.atMs).toBe(30_000);
    time.advance(20_000);
    expect(expired).toEqual([decision(1)]);
  });

  it('pausing freezes the remaining time; resuming continues from it', () => {
    const { time, tracker, expired } = setup();
    tracker.sync(decision(1), false);
    expect(tracker.isPaused()).toBe(false);
    time.advance(10_000);
    tracker.sync(decision(1), true); // disconnect: pause with 20s left
    expect(tracker.isPaused()).toBe(true);
    time.advance(600_000);
    expect(expired).toEqual([]);
    expect(tracker.current()?.atMs).toBe(time.now() + 20_000);
    tracker.sync(decision(1), false); // reconnect: resume
    expect(tracker.isPaused()).toBe(false);
    time.advance(19_999);
    expect(expired).toEqual([]);
    time.advance(1);
    expect(expired).toEqual([decision(1)]);
  });

  it('isPaused follows running -> paused (disconnect) -> resumed (reconnect), and is false with no decision', () => {
    const { time, tracker, expired } = setup();
    expect(tracker.isPaused()).toBe(false); // idle: nothing being timed
    tracker.sync(decision(1), false);
    expect(tracker.isPaused()).toBe(false); // running
    tracker.sync(decision(1), true); // disconnect / grace window
    expect(tracker.isPaused()).toBe(true);
    time.advance(120_000);
    expect(expired).toEqual([]); // frozen: no expiry while paused
    tracker.sync(decision(1), false); // reconnect
    expect(tracker.isPaused()).toBe(false);
    tracker.sync(null, true); // decision gone (e.g. AUCTION): paused flag irrelevant
    expect(tracker.isPaused()).toBe(false);
    expect(tracker.current()).toBeNull();
  });

  it('starting paused keeps the full duration until resumed', () => {
    const { time, tracker, expired } = setup();
    tracker.sync(decision(1), true);
    time.advance(600_000);
    expect(expired).toEqual([]);
    tracker.sync(decision(1), false);
    time.advance(30_000);
    expect(expired).toEqual([decision(1)]);
  });

  it('a null decision (AUCTION / GAME_OVER / disabled) clears the deadline', () => {
    const { time, tracker, expired } = setup();
    tracker.sync(decision(1), false);
    time.advance(5_000);
    tracker.sync(null, false);
    expect(tracker.current()).toBeNull();
    time.advance(600_000);
    expect(expired).toEqual([]);
  });

  it('a zero duration disables the timer entirely', () => {
    const { time, tracker, expired } = setup(0);
    tracker.sync(decision(1), false);
    expect(tracker.current()).toBeNull();
    time.advance(600_000);
    expect(expired).toEqual([]);
  });

  it('clear() cancels a pending expiry', () => {
    const { time, tracker, expired } = setup();
    tracker.sync(decision(1), false);
    tracker.clear();
    time.advance(600_000);
    expect(expired).toEqual([]);
    expect(tracker.pending()).toBeNull();
  });

  it('a trade-expiry tracker fires exactly at TRADE_OFFER_EXPIRY_MS', () => {
    const { time, tracker, expired } = setup(TRADE_OFFER_EXPIRY_MS);
    const tradeDecision: PendingDecision = { playerId: 'p2', phase: 'TRADE_RESPONSE', key: 'p2|TRADE_RESPONSE|7' };
    tracker.sync(tradeDecision, false);
    time.advance(TRADE_OFFER_EXPIRY_MS - 1);
    expect(expired).toEqual([]);
    time.advance(1);
    expect(expired).toEqual([tradeDecision]);
  });
});
