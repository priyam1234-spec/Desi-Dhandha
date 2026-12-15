import { describe, expect, it } from 'vitest';
import { calcRent, countOwned, netWorth, ownsFullGroup } from './rent.ts';
import { RAILWAY_TILE_IDS, UTILITY_TILE_IDS, getTile, unmortgageCost } from '../data/boardData.ts';
import { act, makeGame, own, P } from './testUtils.ts';

describe('rent', () => {
  it('charges base rent on a lone property', () => {
    const s = makeGame(2);
    own(s, 1, P(0));
    expect(calcRent(s, 1, 7)).toBe(2);
  });

  it('doubles base rent on an unimproved, unmortgaged full colour set', () => {
    const s = makeGame(2);
    own(s, 1, P(0));
    own(s, 3, P(0));
    expect(ownsFullGroup(s, P(0), 'BROWN')).toBe(true);
    expect(calcRent(s, 1, 0)).toBe(4);
    expect(calcRent(s, 3, 0)).toBe(8);
  });

  it('cancels the full-set bonus if any property in the set is mortgaged', () => {
    const s = makeGame(2);
    own(s, 1, P(0));
    own(s, 3, P(0), 0, true);
    expect(calcRent(s, 1, 0)).toBe(2);
  });

  it('uses the rent ladder once houses/hotels are built', () => {
    const s = makeGame(2);
    own(s, 1, P(0), 1);
    own(s, 3, P(0));
    expect(calcRent(s, 1, 0)).toBe(10);
    s.props[1].buildings = 4;
    expect(calcRent(s, 1, 0)).toBe(160);
    s.props[1].buildings = 5;
    expect(calcRent(s, 1, 0)).toBe(250);
  });

  it('collects nothing on a mortgaged tile', () => {
    const s = makeGame(2);
    own(s, 1, P(0), 0, true);
    expect(calcRent(s, 1, 0)).toBe(0);
  });

  it('scales railway rent with the number of stations owned', () => {
    const s = makeGame(2);
    const [a, b, c, d] = RAILWAY_TILE_IDS;
    expect(RAILWAY_TILE_IDS).toHaveLength(4);
    own(s, a, P(0));
    expect(calcRent(s, a, 0)).toBe(25);
    own(s, b, P(0));
    expect(calcRent(s, a, 0)).toBe(50);
    own(s, c, P(0));
    expect(calcRent(s, a, 0)).toBe(100);
    own(s, d, P(0));
    expect(countOwned(s, P(0), RAILWAY_TILE_IDS)).toBe(4);
    expect(calcRent(s, a, 0)).toBe(200);
  });

  it('scales utility rent by dice total (4× one, 10× both)', () => {
    const s = makeGame(2);
    const [a, b] = UTILITY_TILE_IDS;
    own(s, a, P(0));
    expect(calcRent(s, a, 8)).toBe(32);
    own(s, b, P(0));
    expect(calcRent(s, a, 8)).toBe(80);
  });

  it('charges nothing on unowned tiles', () => {
    const s = makeGame(2);
    expect(calcRent(s, 1, 0)).toBe(0);
  });
});

describe('netWorth', () => {
  it('is cash plus property equity plus buildings at houseCost', () => {
    const s = makeGame(2);
    const me = s.players[0];
    const t1 = getTile(1);
    const t3 = getTile(3);
    if (t1.type !== 'PROPERTY' || t3.type !== 'PROPERTY') throw new Error('tile shape');
    own(s, 1, P(0), 2);
    own(s, 3, P(0), 0, true);
    expect(netWorth(s, P(0))).toBe(me.cash + t1.price + 2 * t1.houseCost + t3.mortgageValue);
    expect(netWorth(s, P(1))).toBe(s.players[1].cash);
    expect(netWorth(s, 'no-such-player')).toBe(0);
  });

  it('keeps mortgage/unmortgage net worth consistent with the interest cost', () => {
    const before = makeGame(2);
    own(before, 1, P(0));
    const tile = getTile(1);
    if (tile.type !== 'PROPERTY') throw new Error('tile shape');
    const opening = netWorth(before, P(0));
    const interest = unmortgageCost(tile.mortgageValue) - tile.mortgageValue;

    const mortgaged = act(before, { type: 'MORTGAGE', playerId: P(0), tileId: 1 }).state;
    const afterMortgage = netWorth(mortgaged, P(0));
    // The mortgage payout is cash and the tile still has equity: net worth must
    // not fall below the pre-mortgage value minus the interest needed to undo it.
    expect(afterMortgage).toBeGreaterThanOrEqual(opening - interest);
    expect(afterMortgage).toBe(opening);

    const cleared = act(mortgaged, { type: 'UNMORTGAGE', playerId: P(0), tileId: 1 }).state;
    expect(netWorth(cleared, P(0))).toBe(opening - interest);
  });
});
