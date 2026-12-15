import { describe, expect, it } from 'vitest';
import { getLegalActions } from './legal.ts';
import { reduce } from './reduce.ts';
import { createRng } from './rng.ts';
import { act, makeGame, P, setCash } from './testUtils.ts';
import type { GameState } from './types.ts';

function auctionState(tileId = 1, highBid = 0, highBidderId: string | null = null): GameState {
  const s = makeGame(2);
  s.phase = { kind: 'AUCTION' };
  s.auction = { tileId, highBid, highBidderId, passed: [] };
  return s;
}

describe('auctions', () => {
  it('passing on a purchase starts an auction', () => {
    const s = makeGame(2);
    s.phase = { kind: 'AWAIT_BUY', tileId: 1 };
    const { state, events } = act(s, { type: 'PASS_BUY', playerId: P(0) });
    expect(events.some((e) => e.type === 'AUCTION_STARTED' && e.tileId === 1)).toBe(true);
    expect(state.phase.kind).toBe('AUCTION');
    expect(state.auction?.tileId).toBe(1);
  });

  it('awards the tile to the highest bidder and charges them', () => {
    let s = auctionState();
    s = act(s, { type: 'BID', playerId: P(0), amount: 10 }).state;
    expect(s.auction?.highBidderId).toBe(P(0));
    s = act(s, { type: 'BID', playerId: P(1), amount: 20 }).state;
    expect(s.auction?.highBidderId).toBe(P(1));
    const { state, events } = act(s, { type: 'AUCTION_PASS', playerId: P(0) });
    expect(state.props[1].ownerId).toBe(P(1));
    expect(state.players[1].cash).toBe(1480);
    expect(events.some((e) => e.type === 'AUCTION_WON' && e.amount === 20)).toBe(true);
  });

  it('enforces the minimum increment', () => {
    const s = auctionState(1, 10, P(0));
    const res = reduce(s, { type: 'BID', playerId: P(1), amount: 15 }, createRng(1));
    expect(res.error).toMatch(/Minimum bid/);
  });

  it('forbids bidding more than cash on hand', () => {
    const s = auctionState();
    setCash(s, P(1), 5);
    const res = reduce(s, { type: 'BID', playerId: P(1), amount: 10 }, createRng(1));
    expect(res.error).toMatch(/more than your cash/);
  });

  it('accepts bids above the minimum (quick-bid amounts) up to cash', () => {
    const s = auctionState(1, 10, P(0)); // minimum next bid is 20
    const jumped = act(s, { type: 'BID', playerId: P(1), amount: 110 }); // high bid + 100
    expect(jumped.state.auction?.highBid).toBe(110);
    expect(jumped.state.auction?.highBidderId).toBe(P(1));
    expect(jumped.events.some((e) => e.type === 'AUCTION_BID' && e.amount === 110)).toBe(true);

    const poor = auctionState(1, 10, P(0));
    setCash(poor, P(1), 100);
    const res = reduce(poor, { type: 'BID', playerId: P(1), amount: 110 }, createRng(1));
    expect(res.error).toMatch(/more than your cash/);
  });

  it('leaves the tile with the Bank when nobody bids', () => {
    let s = auctionState();
    s = act(s, { type: 'AUCTION_PASS', playerId: P(0) }).state;
    const { state, events } = act(s, { type: 'AUCTION_PASS', playerId: P(1) });
    expect(state.props[1].ownerId).toBeNull();
    expect(events.some((e) => e.type === 'AUCTION_NO_SALE')).toBe(true);
    expect(state.phase.kind).toBe('AWAIT_END');
  });

  it('lets jailed players bid', () => {
    const s = auctionState();
    s.players[1].inJail = true;
    const actions = getLegalActions(s, P(1));
    expect(actions.some((a) => a.type === 'BID')).toBe(true);
  });
});
