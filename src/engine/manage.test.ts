import { describe, expect, it } from 'vitest';
import { reduce } from './reduce.ts';
import { createRng } from './rng.ts';
import { getLegalActions } from './legal.ts';
import { act, makeGame, own, P } from './testUtils.ts';
import { mortgageInterest, unmortgageCost } from '../data/boardData.ts';

describe('building & supply', () => {
  it('builds on a single owned property without the full colour set when the full-set rule is off', () => {
    const s = makeGame(2, { houseRules: { requireFullSetForBuilding: false, evenBuilding: false } });
    own(s, 1, P(0));
    const { state } = act(s, { type: 'BUILD', playerId: P(0), tileId: 1 });
    expect(state.props[1].buildings).toBe(1);
  });

  it('requires the whole colour set when requireFullSetForBuilding is on', () => {
    const s = makeGame(2, { houseRules: { requireFullSetForBuilding: true } });
    own(s, 1, P(0));
    const res = reduce(s, { type: 'BUILD', playerId: P(0), tileId: 1 }, createRng(1));
    expect(res.error).toMatch(/full unmortgaged colour set/);
  });

  it('cannot build on a mortgaged property', () => {
    const s = makeGame(2);
    own(s, 1, P(0), 0, true);
    const res = reduce(s, { type: 'BUILD', playerId: P(0), tileId: 1 }, createRng(1));
    expect(res.error).toMatch(/Unmortgage this property/);
  });

  it('builds a house and charges the house cost', () => {
    const s = makeGame(2);
    own(s, 1, P(0));
    own(s, 3, P(0));
    const { state } = act(s, { type: 'BUILD', playerId: P(0), tileId: 1 });
    expect(state.props[1].buildings).toBe(1);
    expect(state.players[0].cash).toBe(1450);
    expect(state.houseSupply).toBe(31);
  });

  it('allows only one building per turn by default', () => {
    const s = makeGame(2);
    own(s, 1, P(0));
    own(s, 3, P(0));
    const first = act(s, { type: 'BUILD', playerId: P(0), tileId: 1 });
    expect(first.state.props[1].buildings).toBe(1);
    const res = reduce(first.state, { type: 'BUILD', playerId: P(0), tileId: 1 }, createRng(1));
    expect(res.error).toMatch(/build limit for this turn \(1\)/);
  });

  it('allows up to maxBuildsPerTurn buildings per turn when the limit is 2', () => {
    const s = makeGame(2, { houseRules: { maxBuildsPerTurn: 2, requireFullSetForBuilding: false, evenBuilding: false } });
    own(s, 1, P(0));
    const first = act(s, { type: 'BUILD', playerId: P(0), tileId: 1 });
    const second = act(first.state, { type: 'BUILD', playerId: P(0), tileId: 1 });
    expect(second.state.props[1].buildings).toBe(2);
    const res = reduce(second.state, { type: 'BUILD', playerId: P(0), tileId: 1 }, createRng(1));
    expect(res.error).toMatch(/build limit for this turn \(2\)/);
  });

  it('free building allows stacking in any order when the per-turn cap is unlimited', () => {
    const s = makeGame(2, { houseRules: { maxBuildsPerTurn: null, requireFullSetForBuilding: false, evenBuilding: false } });
    own(s, 1, P(0));
    own(s, 3, P(0));
    const { state } = act(s, { type: 'BUILD', playerId: P(0), tileId: 1 });
    const second = act(state, { type: 'BUILD', playerId: P(0), tileId: 1 });
    expect(second.state.props[1].buildings).toBe(2);
    expect(second.state.props[3].buildings).toBe(0);
  });

  it('evenBuilding rule forces even distribution', () => {
    const s = makeGame(2, { houseRules: { evenBuilding: true, maxBuildsPerTurn: null } });
    own(s, 1, P(0));
    own(s, 3, P(0));
    const first = act(s, { type: 'BUILD', playerId: P(0), tileId: 1 });
    const res = reduce(first.state, { type: 'BUILD', playerId: P(0), tileId: 1 }, createRng(1));
    expect(res.error).toMatch(/evenly/);
    const other = act(first.state, { type: 'BUILD', playerId: P(0), tileId: 3 });
    expect(other.state.props[3].buildings).toBe(1);
  });

  it('upgrades four houses into a hotel and returns the houses', () => {
    const s = makeGame(2, { houseRules: { evenBuilding: false } });
    own(s, 1, P(0), 4);
    own(s, 3, P(0));
    s.houseSupply = 28; // the four houses are already out on tile 1
    const { state } = act(s, { type: 'BUILD', playerId: P(0), tileId: 1 });
    expect(state.props[1].buildings).toBe(5);
    expect(state.houseSupply).toBe(32);
    expect(state.hotelSupply).toBe(11);
  });

  it('cannot build a house when the supply is empty', () => {
    const s = makeGame(2);
    own(s, 1, P(0));
    own(s, 3, P(0));
    s.houseSupply = 0;
    const res = reduce(s, { type: 'BUILD', playerId: P(0), tileId: 1 }, createRng(1));
    expect(res.error).toMatch(/No houses left/);
  });

  it('cannot build a hotel when the hotel supply is empty', () => {
    const s = makeGame(2, { houseRules: { evenBuilding: false } });
    own(s, 1, P(0), 4);
    own(s, 3, P(0));
    s.hotelSupply = 0;
    const res = reduce(s, { type: 'BUILD', playerId: P(0), tileId: 1 }, createRng(1));
    expect(res.error).toMatch(/No hotels left/);
  });
});

describe('selling buildings', () => {
  it('refunds 50% of houseCost by default', () => {
    const s = makeGame(2);
    own(s, 1, P(0), 1);
    own(s, 3, P(0));
    const start = s.players[0].cash;
    const { state } = act(s, { type: 'SELL_BUILDING', playerId: P(0), tileId: 1 });
    expect(state.props[1].buildings).toBe(0);
    expect(state.players[0].cash).toBe(start + 25);
    expect(state.houseSupply).toBe(33);
  });

  it('refunds the configured sellRefundPct (80%) when set', () => {
    const s = makeGame(2, { houseRules: { sellRefundPct: 80 } });
    own(s, 1, P(0), 1);
    own(s, 3, P(0));
    const start = s.players[0].cash;
    const { state } = act(s, { type: 'SELL_BUILDING', playerId: P(0), tileId: 1 });
    expect(state.players[0].cash).toBe(start + 40);
  });

  it('evenBuilding rule forces even selling across the set', () => {
    const s = makeGame(2);
    own(s, 1, P(0), 2);
    own(s, 3, P(0), 1);
    const res = reduce(s, { type: 'SELL_BUILDING', playerId: P(0), tileId: 3 }, createRng(1));
    expect(res.error).toMatch(/Sell evenly/);
    const { state } = act(s, { type: 'SELL_BUILDING', playerId: P(0), tileId: 1 });
    expect(state.props[1].buildings).toBe(1);
  });

  it('sells a hotel back into four houses when the supply allows', () => {
    const s = makeGame(2);
    own(s, 1, P(0), 5);
    own(s, 3, P(0));
    s.houseSupply = 10;
    const start = s.players[0].cash;
    const { state } = act(s, { type: 'SELL_BUILDING', playerId: P(0), tileId: 1 });
    expect(state.props[1].buildings).toBe(4);
    expect(state.houseSupply).toBe(6);
    expect(state.hotelSupply).toBe(13);
    expect(state.players[0].cash).toBe(start + 25);
  });

  it('sells the whole hotel when fewer than four houses remain', () => {
    const s = makeGame(2);
    own(s, 1, P(0), 5);
    own(s, 3, P(0));
    s.houseSupply = 2;
    const start = s.players[0].cash;
    const { state } = act(s, { type: 'SELL_BUILDING', playerId: P(0), tileId: 1 });
    expect(state.props[1].buildings).toBe(0);
    expect(state.houseSupply).toBe(2);
    expect(state.hotelSupply).toBe(13);
    expect(state.players[0].cash).toBe(start + 125);
  });
});

describe('mortgage', () => {
  it('mortgages for half price and unmortgages for value + 10%', () => {
    const s = makeGame(2);
    own(s, 1, P(0));
    const start = s.players[0].cash;
    const mortgaged = act(s, { type: 'MORTGAGE', playerId: P(0), tileId: 1 }).state;
    expect(mortgaged.props[1].mortgaged).toBe(true);
    expect(mortgaged.players[0].cash).toBe(start + 30);
    const cleared = act(mortgaged, { type: 'UNMORTGAGE', playerId: P(0), tileId: 1 }).state;
    expect(cleared.props[1].mortgaged).toBe(false);
    expect(cleared.players[0].cash).toBe(start + 30 - unmortgageCost(30));
  });

  it('cannot mortgage a property with buildings on it', () => {
    const s = makeGame(2);
    own(s, 1, P(0), 1);
    const res = reduce(s, { type: 'MORTGAGE', playerId: P(0), tileId: 1 }, createRng(1));
    expect(res.error).toMatch(/buildings/);
  });

  it('cannot mortgage a property while a sibling in its colour set has buildings', () => {
    const s = makeGame(2);
    own(s, 1, P(0), 1);
    own(s, 3, P(0));
    const res = reduce(s, { type: 'MORTGAGE', playerId: P(0), tileId: 3 }, createRng(1));
    expect(res.error).toMatch(/Sell the buildings in this colour set/);
  });

  it('rounds unmortgage cost and mortgage interest UP (odd mortgage value)', () => {
    expect(unmortgageCost(35)).toBe(39); // ceil(35 * 1.1)
    expect(mortgageInterest(35)).toBe(4); // ceil(35 * 0.1)
    expect(unmortgageCost(30)).toBe(33);
    expect(mortgageInterest(30)).toBe(3);
  });

  it('blocks building on a set with a mortgaged property when the full-set rule is on', () => {
    const s = makeGame(2, { houseRules: { requireFullSetForBuilding: true } });
    own(s, 1, P(0));
    own(s, 3, P(0), 0, true);
    const res = reduce(s, { type: 'BUILD', playerId: P(0), tileId: 1 }, createRng(1));
    expect(res.error).toMatch(/colour set is mortgaged/);
  });

  it('blocks building on a set with a mortgaged property even when the full-set rule is off', () => {
    const s = makeGame(2, { houseRules: { requireFullSetForBuilding: false, evenBuilding: false } });
    own(s, 1, P(0));
    own(s, 3, P(0), 0, true);
    const res = reduce(s, { type: 'BUILD', playerId: P(0), tileId: 1 }, createRng(1));
    expect(res.error).toMatch(/colour set is mortgaged/);
  });
});

describe('managing during a buy prompt', () => {
  it('lets the current buyer sell buildings and mortgage to afford the tile', () => {
    const s = makeGame(2);
    own(s, 3, P(0), 1);
    own(s, 5, P(0));
    s.players[0].cash = 0;
    s.phase = { kind: 'AWAIT_BUY', tileId: 1 };

    expect(getLegalActions(s, P(0)).some((a) => a.type === 'BUY')).toBe(false);
    const legal = getLegalActions(s, P(0));
    expect(legal).toContainEqual({ type: 'SELL_BUILDING', playerId: P(0), tileId: 3 });
    expect(legal).toContainEqual({ type: 'MORTGAGE', playerId: P(0), tileId: 5 });
    expect(legal.some((a) => a.type === 'BUILD')).toBe(false);

    const sold = act(s, { type: 'SELL_BUILDING', playerId: P(0), tileId: 3 }).state;
    expect(sold.phase).toEqual({ kind: 'AWAIT_BUY', tileId: 1 });
    expect(sold.props[3].buildings).toBe(0);
    expect(sold.players[0].cash).toBe(25);

    const mortgaged = act(sold, { type: 'MORTGAGE', playerId: P(0), tileId: 5 }).state;
    expect(mortgaged.players[0].cash).toBe(125);
    expect(mortgaged.phase).toEqual({ kind: 'AWAIT_BUY', tileId: 1 });
    expect(getLegalActions(mortgaged, P(0)).some((a) => a.type === 'BUY')).toBe(true);

    const bought = act(mortgaged, { type: 'BUY', playerId: P(0) }).state;
    expect(bought.props[1].ownerId).toBe(P(0));
    expect(bought.players[0].cash).toBe(65);
  });

  it('keeps building, unmortgaging and other players blocked during a buy prompt', () => {
    const s = makeGame(2);
    own(s, 1, P(0));
    own(s, 3, P(0), 0, true);
    own(s, 11, P(1));
    s.phase = { kind: 'AWAIT_BUY', tileId: 39 };

    expect(getLegalActions(s, P(0)).some((a) => a.type === 'UNMORTGAGE')).toBe(false);
    expect(getLegalActions(s, P(0)).some((a) => a.type === 'BUILD')).toBe(false);
    expect(reduce(s, { type: 'BUILD', playerId: P(0), tileId: 1 }, createRng(1)).error).toMatch(
      /Not allowed right now/,
    );
    expect(reduce(s, { type: 'UNMORTGAGE', playerId: P(0), tileId: 3 }, createRng(1)).error).toMatch(
      /Not allowed right now/,
    );

    expect(getLegalActions(s, P(1)).some((a) => a.type === 'MORTGAGE')).toBe(false);
    expect(reduce(s, { type: 'MORTGAGE', playerId: P(1), tileId: 11 }, createRng(1)).error).toMatch(
      /Not allowed right now/,
    );
  });
});
