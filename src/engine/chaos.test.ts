import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COLOR_GROUPS, GO_SALARY, RAILWAY_TILE_IDS, UTILITY_TILE_IDS, getTile } from '../data/boardData.ts';
import type { ColorGroup } from '../data/boardData.ts';
import {
  CHAOS_EVENT_LIST,
  COASTAL_TILE_IDS,
  chaosAffectedTilesForInstant,
  chaosGuideEntries,
  chaosDurationTag,
  getChaosAffectedTiles,
  goSalaryFor,
  isChaosEventEligible,
  isChaosRound,
  jailBailFor,
  migrateChaosState,
  pickChaosEvent,
  planChaosInstant,
} from './chaos.ts';
import { getLegalActions } from './legal.ts';
import { checkInvariants } from './invariants.ts';
import { calcRent } from './rent.ts';
import { diceScript, scriptedRng } from './rng.ts';
import { playRandomGame } from './simulate.ts';
import { migrateGameState } from './standings.ts';
import { act, makeGame, own, P, setCash } from './testUtils.ts';
import type { ChaosEventId, GameEvent, GameState } from './types.ts';
import { migrateHouseRules, validateHouseRulesPatch } from './types.ts';

const PL = (n: number): string => P(n - 1);

function cashOf(s: GameState, id: string): number {
  return s.players.find((p) => p.id === id)!.cash;
}

function setActive(s: GameState, eventId: ChaosEventId, groupId: ColorGroup | null = null, roundsRemaining = 2): void {
  s.chaos = { ...s.chaos, active: { eventId, groupId, roundsRemaining } };
}

function propRent(id: number): number {
  const tile = getTile(id);
  if (tile.type !== 'PROPERTY') throw new Error(`tile ${id} is not a property`);
  return tile.rent[0];
}

function groupTile(group: ColorGroup): number {
  return COLOR_GROUPS[group].tileIds[0];
}

function chaosEvents(events: GameEvent[]): GameEvent[] {
  return events.filter((e) => e.type === 'CHAOS_STARTED' || e.type === 'CHAOS_ENDED' || e.type === 'CHAOS_INSTANT');
}

function pickedIds(events: GameEvent[]): ChaosEventId[] {
  const ids: ChaosEventId[] = [];
  for (const e of events) {
    if (e.type === 'CHAOS_STARTED' || e.type === 'CHAOS_INSTANT') ids.push(e.eventId);
  }
  return ids;
}

/** Ends turns (forcing AWAIT_END) until the round counter increments; returns that action's events. */
function advanceOneRound(s0: GameState): { state: GameState; events: GameEvent[] } {
  let s = s0;
  const startRound = s.round;
  for (let guard = 0; guard < 20; guard += 1) {
    const playerId = s.players[s.currentIdx].id;
    s.phase = { kind: 'AWAIT_END' };
    const result = act(s, { type: 'END_TURN', playerId });
    s = result.state;
    if (s.round !== startRound || s.phase.kind === 'GAME_OVER') return { state: s, events: result.events };
  }
  throw new Error('round did not wrap');
}

/** Finds a chaos RNG seed whose next pick is the wanted event, and installs it. */
function forcePick(s: GameState, eventId: ChaosEventId): void {
  // Hashed seeds (not sequential): the LCG multiplier is divisible by 5, so
  // sequential seeds only ever reach a few residues for pool sizes multiple of 5.
  for (let i = 0; i < 20000; i += 1) {
    const seed = Math.imul(i, 2654435761) >>> 0;
    s.chaos = { rngState: seed, recent: [], active: null };
    if (pickChaosEvent(s)?.def.id === eventId) return;
  }
  throw new Error(`no seed picks ${eventId}`);
}

describe('chaos schedule', () => {
  it('fires on mild rounds 3,7,11…, medium rounds 2,5,8…, wild even rounds from 2', () => {
    const rounds = Array.from({ length: 12 }, (_, i) => i + 1);
    expect(rounds.filter((r) => isChaosRound('mild', r))).toEqual([3, 7, 11]);
    expect(rounds.filter((r) => isChaosRound('medium', r))).toEqual([2, 5, 8, 11]);
    expect(rounds.filter((r) => isChaosRound('wild', r))).toEqual([2, 4, 6, 8, 10, 12]);
    expect(rounds.filter((r) => isChaosRound('off', r))).toEqual([]);
  });

  it('defaults new games to medium and only fires at the scheduled wrap', () => {
    expect(makeGame(2).houseRules.chaosLevel).toBe('medium');

    const mild = makeGame(2, { houseRules: { chaosLevel: 'mild' } });
    const toRound2 = advanceOneRound(mild);
    expect(toRound2.state.round).toBe(2);
    expect(pickedIds(toRound2.events)).toEqual([]);
    const toRound3 = advanceOneRound(toRound2.state);
    expect(toRound3.state.round).toBe(3);
    expect(pickedIds(toRound3.events)).toHaveLength(1);
    expect(toRound3.state.chaos.recent).toEqual(pickedIds(toRound3.events));

    const off = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    const cashBefore = off.players.map((p) => p.cash);
    const off1 = advanceOneRound(off).state;
    const off2 = advanceOneRound(off1);
    expect(pickedIds(off2.events)).toEqual([]);
    expect(off2.state.players.map((p) => p.cash)).toEqual(cashBefore);
    expect(off2.state.chaos.recent).toEqual([]);
  });

  it('never starts an event on the final round or after game over', () => {
    const nearEnd = makeGame(2, { houseRules: { gameMode: 'quick', roundLimit: 8, chaosLevel: 'wild' } });
    nearEnd.round = 7;
    const finalRound = advanceOneRound(nearEnd);
    expect(finalRound.state.round).toBe(8);
    expect(chaosEvents(finalRound.events)).toEqual([]);

    const atEnd = makeGame(2, { houseRules: { gameMode: 'quick', roundLimit: 8, chaosLevel: 'wild' } });
    atEnd.round = 8;
    const over = advanceOneRound(atEnd);
    expect(over.state.phase.kind).toBe('GAME_OVER');
    expect(chaosEvents(over.events)).toEqual([]);
  });
});

describe('chaos eligibility', () => {
  it('gates conditional events on board state', () => {
    const s = makeGame(3, { houseRules: { chaosLevel: 'off' } });
    expect(isChaosEventEligible(s, 'festival-rush')).toBe(false);
    expect(isChaosEventEligible(s, 'rail-dividend')).toBe(false);
    expect(isChaosEventEligible(s, 'real-estate-boom')).toBe(false);
    expect(isChaosEventEligible(s, 'jailbreak')).toBe(false);
    expect(isChaosEventEligible(s, 'monsoon')).toBe(true);

    own(s, 1, PL(1));
    expect(isChaosEventEligible(s, 'festival-rush')).toBe(true);
    expect(isChaosEventEligible(s, 'real-estate-boom')).toBe(false);
    own(s, 3, PL(1));
    expect(isChaosEventEligible(s, 'real-estate-boom')).toBe(true);

    own(s, RAILWAY_TILE_IDS[0], PL(2));
    expect(isChaosEventEligible(s, 'rail-dividend')).toBe(true);

    expect(isChaosEventEligible(s, 'wealth-tax')).toBe(true);
    expect(isChaosEventEligible(s, 'chai-break')).toBe(true);
    expect(isChaosEventEligible(s, 'lucky-draw')).toBe(true);
    expect(isChaosEventEligible(s, 'pickpocket')).toBe(true);

    s.players.find((p) => p.id === PL(2))!.inJail = true;
    s.players.find((p) => p.id === PL(2))!.position = 10;
    expect(isChaosEventEligible(s, 'jailbreak')).toBe(true);
  });

  it('needs at least two active players for player-count events', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    s.players.find((p) => p.id === PL(2))!.bankrupt = true;
    expect(isChaosEventEligible(s, 'wealth-tax')).toBe(false);
    expect(isChaosEventEligible(s, 'chai-break')).toBe(false);
    expect(isChaosEventEligible(s, 'lucky-draw')).toBe(false);
    expect(isChaosEventEligible(s, 'pickpocket')).toBe(false);
  });

  it('raids only a unique richest active player who is not in jail', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    expect(isChaosEventEligible(s, 'raid')).toBe(false);
    setCash(s, PL(1), 3000);
    expect(isChaosEventEligible(s, 'raid')).toBe(true);
    const richest = s.players.find((p) => p.id === PL(1))!;
    richest.inJail = true;
    richest.position = 10;
    expect(isChaosEventEligible(s, 'raid')).toBe(false);
  });
});

describe('chaos selection', () => {
  it('excludes the last three events for every seed', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    own(s, 1, PL(1));
    const recent: ChaosEventId[] = ['monsoon', 'ipl-season', 'heatwave'];
    for (let seed = 0; seed < 60; seed += 1) {
      s.chaos = { rngState: seed, recent: [...recent], active: null };
      const picked = pickChaosEvent(s);
      expect(picked).not.toBeNull();
      expect(recent).not.toContain(picked!.def.id);
    }
  });

  it('is deterministic for a fixed chaos seed and never repeats within a 4-pick window', () => {
    const sequence = (seed: number): ChaosEventId[] => {
      const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
      s.chaos = { rngState: seed, recent: [], active: null };
      const ids: ChaosEventId[] = [];
      for (let i = 0; i < 8; i += 1) {
        const picked = pickChaosEvent(s)!;
        ids.push(picked.def.id);
        s.chaos = { rngState: picked.rngState, recent: [...s.chaos.recent, picked.def.id].slice(-3), active: null };
      }
      return ids;
    };
    expect(sequence(42)).toEqual(sequence(42));
    const ids = sequence(7);
    for (let i = 0; i + 4 <= ids.length; i += 1) {
      expect(new Set(ids.slice(i, i + 4)).size).toBe(4);
    }
  });

  it('caps recent at three across a wild game', () => {
    let s = makeGame(2, { houseRules: { chaosLevel: 'wild' } });
    const history: ChaosEventId[] = [];
    while (s.round < 9 && s.phase.kind !== 'GAME_OVER') {
      const wrapped = advanceOneRound(s);
      s = wrapped.state;
      history.push(...pickedIds(wrapped.events));
    }
    expect(history.length).toBeGreaterThanOrEqual(4);
    expect(s.chaos.recent.length).toBeLessThanOrEqual(3);
    expect(s.chaos.recent).toEqual(history.slice(-3));
  });

  it('blocks a new pick while a timed event is still active, then expires before the next pick', () => {
    const blocked = makeGame(2, { houseRules: { chaosLevel: 'wild' } });
    setActive(blocked, 'monsoon', null, 2);
    blocked.chaos = { ...blocked.chaos, recent: ['ipl-season'] };
    const stillActive = advanceOneRound(blocked);
    expect(stillActive.state.chaos.active).toEqual({ eventId: 'monsoon', groupId: null, roundsRemaining: 1 });
    expect(chaosEvents(stillActive.events)).toEqual([]);
    expect(stillActive.state.chaos.recent).toEqual(['ipl-season']);

    const expiring = makeGame(2, { houseRules: { chaosLevel: 'wild' } });
    forcePick(expiring, 'monsoon');
    let wrapped = advanceOneRound(expiring);
    expect(wrapped.state.chaos.active?.eventId).toBe('monsoon');
    wrapped = advanceOneRound(wrapped.state);
    expect(wrapped.state.chaos.active?.roundsRemaining).toBe(1);
    wrapped = advanceOneRound(wrapped.state);
    const types = chaosEvents(wrapped.events).map((e) => e.type);
    expect(types[0]).toBe('CHAOS_ENDED');
    expect(types).toHaveLength(2);
    expect(wrapped.state.chaos.recent).toHaveLength(2);
  });
});

describe('chaos rent modifiers', () => {
  it('halves coastal rent (rounded up) and leaves other cities alone', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    const coastalId = COASTAL_TILE_IDS[0];
    const coastalGroup = (getTile(coastalId) as { colorGroup: ColorGroup }).colorGroup;
    const inlandId = COLOR_GROUPS.BROWN.tileIds.find((id) => id !== coastalId)!;
    const inland = coastalGroup === 'BROWN' ? groupTile('RED') : inlandId;
    own(s, coastalId, PL(1));
    own(s, inland, PL(1));
    setActive(s, 'monsoon');
    expect(calcRent(s, coastalId, 0)).toBe(Math.ceil(propRent(coastalId) * 0.5));
    expect(calcRent(s, coastalId, 0)).toBeLessThan(propRent(coastalId));
    expect(calcRent(s, inland, 0)).toBe(propRent(inland));
  });

  it('boosts railway rent in IPL season and zeroes it during a strike', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    own(s, RAILWAY_TILE_IDS[0], PL(1));
    setActive(s, 'ipl-season');
    expect(calcRent(s, RAILWAY_TILE_IDS[0], 0)).toBe(38);
    setActive(s, 'railway-strike', null, 1);
    expect(calcRent(s, RAILWAY_TILE_IDS[0], 0)).toBe(0);
    expect(calcRent(s, groupTile('BROWN'), 0)).toBe(0);
  });

  it('doubles utility rent in a heatwave and zeroes it in a power cut', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    own(s, UTILITY_TILE_IDS[0], PL(1));
    setActive(s, 'heatwave');
    expect(calcRent(s, UTILITY_TILE_IDS[0], 8)).toBe(64);
    own(s, UTILITY_TILE_IDS[1], PL(1));
    expect(calcRent(s, UTILITY_TILE_IDS[0], 8)).toBe(160);
    setActive(s, 'power-cut', null, 1);
    expect(calcRent(s, UTILITY_TILE_IDS[0], 8)).toBe(0);
  });

  it('boosts Green and Dark Blue rents in a startup boom only', () => {
    const s = makeGame(3, { houseRules: { chaosLevel: 'off' } });
    const green = groupTile('GREEN');
    const darkBlue = groupTile('DARK_BLUE');
    const brown = groupTile('BROWN');
    own(s, green, PL(1));
    own(s, darkBlue, PL(2));
    own(s, brown, PL(3));
    setActive(s, 'startup-boom');
    expect(calcRent(s, green, 0)).toBe(Math.ceil(propRent(green) * 1.5));
    expect(calcRent(s, darkBlue, 0)).toBe(Math.ceil(propRent(darkBlue) * 1.5));
    expect(calcRent(s, brown, 0)).toBe(propRent(brown));
  });

  it('doubles only the festival group, after the full-set doubling', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    const red = groupTile('RED');
    const brown = groupTile('BROWN');
    own(s, red, PL(1));
    own(s, brown, PL(2));
    setActive(s, 'festival-rush', 'RED');
    expect(calcRent(s, red, 0)).toBe(propRent(red) * 2);
    expect(calcRent(s, brown, 0)).toBe(propRent(brown));

    setActive(s, 'festival-rush', null);
    expect(calcRent(s, red, 0)).toBe(propRent(red));

    const full = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    own(full, 1, PL(1));
    own(full, 3, PL(1));
    setActive(full, 'festival-rush', 'BROWN');
    expect(calcRent(full, 1, 0)).toBe(propRent(1) * 4);
  });

  it('cuts all rent in a recession and boosts only built tiles in a construction boom', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    own(s, 1, PL(1));
    own(s, RAILWAY_TILE_IDS[0], PL(1));
    setActive(s, 'recession');
    expect(calcRent(s, 1, 0)).toBe(2);
    expect(calcRent(s, RAILWAY_TILE_IDS[0], 0)).toBe(19);

    const built = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    const tile = getTile(6);
    if (tile.type !== 'PROPERTY') throw new Error('tile 6 shape');
    own(built, 6, PL(1), 2);
    own(built, 8, PL(2));
    setActive(built, 'construction-boom');
    expect(calcRent(built, 6, 0)).toBe(Math.ceil(tile.rent[2] * 1.25));
    const tile8 = getTile(8);
    if (tile8.type !== 'PROPERTY') throw new Error('tile 8 shape');
    expect(calcRent(built, 8, 0)).toBe(tile8.rent[0]);
  });

  it('doubles the GO salary under Bonus Salary and leaves rent unchanged', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    own(s, 1, PL(1));
    expect(goSalaryFor(s)).toBe(GO_SALARY);
    setActive(s, 'bonus-salary');
    expect(goSalaryFor(s)).toBe(GO_SALARY * 2);
    expect(calcRent(s, 1, 0)).toBe(propRent(1));
  });

  it('charges the modified rent (and modified GO salary) through real moves', () => {
    const monsoon = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    const coastalId = COASTAL_TILE_IDS[0];
    own(monsoon, coastalId, PL(2));
    setActive(monsoon, 'monsoon');
    const mover = monsoon.players[monsoon.currentIdx];
    mover.position = (coastalId - 3 + 40) % 40;
    monsoon.phase = { kind: 'AWAIT_ROLL' };
    const expected = Math.ceil(propRent(coastalId) * 0.5);
    const cashBefore = cashOf(monsoon, mover.id);
    const landed = act(monsoon, { type: 'ROLL_DICE', playerId: mover.id }, scriptedRng(diceScript([1, 2])));
    expect(landed.events).toContainEqual(
      expect.objectContaining({ type: 'PAYMENT', reason: 'RENT', amount: expected }),
    );
    expect(cashOf(landed.state, mover.id)).toBe(cashBefore - expected);

    const bonus = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    setActive(bonus, 'bonus-salary');
    const goMover = bonus.players[bonus.currentIdx];
    goMover.position = 38;
    bonus.phase = { kind: 'AWAIT_ROLL' };
    const goCash = cashOf(bonus, goMover.id);
    const passed = act(bonus, { type: 'ROLL_DICE', playerId: goMover.id }, scriptedRng(diceScript([1, 2])));
    expect(passed.events).toContainEqual(
      expect.objectContaining({ type: 'PAYMENT', reason: 'GO', amount: GO_SALARY * 2 }),
    );
    expect(cashOf(passed.state, goMover.id)).toBe(goCash + GO_SALARY * 2);
  });
});

describe('chaos instant cash plans', () => {
  const planMap = (s: GameState, id: ChaosEventId): Record<string, number> =>
    Object.fromEntries(planChaosInstant(s, id, s.chaos.rngState).results.map((r) => [r.playerId, r.amount]));

  it('pays everyone a Diwali bonus and skips bankrupt players', () => {
    const s = makeGame(3, { houseRules: { chaosLevel: 'off' } });
    s.players.find((p) => p.id === PL(3))!.bankrupt = true;
    expect(planMap(s, 'diwali-bonus')).toEqual({ [PL(1)]: 100, [PL(2)]: 100 });
  });

  it('taxes per owned property, capped at cash on hand', () => {
    const s = makeGame(3, { houseRules: { chaosLevel: 'off' } });
    own(s, 1, PL(1));
    own(s, 3, PL(1));
    own(s, 6, PL(3));
    own(s, 8, PL(3));
    own(s, 9, PL(3));
    setCash(s, PL(3), 5);
    expect(planMap(s, 'tax-season')).toEqual({ [PL(1)]: -20, [PL(3)]: -5 });
  });

  it('awards one lucky-draw prize', () => {
    const s = makeGame(3, { houseRules: { chaosLevel: 'off' } });
    const results = planChaosInstant(s, 'lucky-draw', 1234).results;
    expect(results).toHaveLength(1);
    expect(results[0].amount).toBe(200);
    expect([PL(1), PL(2), PL(3)]).toContain(results[0].playerId);
  });

  it('refunds 5% of cash, clamped to 20 minimum and 150 maximum', () => {
    const s = makeGame(3, { houseRules: { chaosLevel: 'off' } });
    setCash(s, PL(1), 1000);
    setCash(s, PL(2), 100);
    setCash(s, PL(3), 10000);
    expect(planMap(s, 'tax-refund')).toEqual({ [PL(1)]: 50, [PL(2)]: 20, [PL(3)]: 150 });
  });

  it('wealth-taxes the highest net worth player(s), including ties, capped at cash', () => {
    const s = makeGame(3, { houseRules: { chaosLevel: 'off' } });
    setCash(s, PL(1), 3000);
    expect(planMap(s, 'wealth-tax')).toEqual({ [PL(1)]: -100 });

    const tied = makeGame(3, { houseRules: { chaosLevel: 'off' } });
    setCash(tied, PL(1), 3000);
    setCash(tied, PL(2), 3000);
    expect(planMap(tied, 'wealth-tax')).toEqual({ [PL(1)]: -100, [PL(2)]: -100 });

    const capped = makeGame(3, { houseRules: { chaosLevel: 'off' } });
    setCash(capped, PL(1), 30);
    setCash(capped, PL(2), 100);
    setCash(capped, PL(3), 100);
    own(capped, 39, PL(1));
    expect(planMap(capped, 'wealth-tax')).toEqual({ [PL(1)]: -30 });
  });

  it('gives chai money to the lowest-cash player(s), including ties', () => {
    const s = makeGame(3, { houseRules: { chaosLevel: 'off' } });
    setCash(s, PL(1), 500);
    setCash(s, PL(2), 900);
    setCash(s, PL(3), 500);
    expect(planMap(s, 'chai-break')).toEqual({ [PL(1)]: 150, [PL(3)]: 150 });
  });

  it('pays rail dividends per railway and boom payouts per complete set', () => {
    const s = makeGame(3, { houseRules: { chaosLevel: 'off' } });
    own(s, RAILWAY_TILE_IDS[0], PL(1));
    own(s, RAILWAY_TILE_IDS[1], PL(1));
    own(s, RAILWAY_TILE_IDS[2], PL(2));
    expect(planMap(s, 'rail-dividend')).toEqual({ [PL(1)]: 100, [PL(2)]: 50 });

    own(s, 1, PL(1));
    own(s, 3, PL(1));
    own(s, 6, PL(2));
    expect(planMap(s, 'real-estate-boom')).toEqual({ [PL(1)]: 100 });
  });

  it('pickpockets one player, capped at their cash (including a zero-cash victim)', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    setCash(s, PL(1), 50);
    setCash(s, PL(2), 50);
    const capped = planChaosInstant(s, 'pickpocket', 99).results;
    expect(capped).toHaveLength(1);
    expect(capped[0].amount).toBe(-50);

    setCash(s, PL(1), 0);
    setCash(s, PL(2), 0);
    const zero = planChaosInstant(s, 'pickpocket', 99).results;
    expect(zero).toHaveLength(1);
    expect(zero[0].amount).toBe(0);
  });

  it('plans jailbreak for jailed players and raid only for a unique richest player', () => {
    const s = makeGame(3, { houseRules: { chaosLevel: 'off' } });
    s.players.find((p) => p.id === PL(1))!.inJail = true;
    s.players.find((p) => p.id === PL(3))!.inJail = true;
    expect(planMap(s, 'jailbreak')).toEqual({ [PL(1)]: 0, [PL(3)]: 0 });
    expect(planChaosInstant(s, 'raid', 5).results).toEqual([]);

    const raid = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    setCash(raid, PL(2), 3000);
    expect(planMap(raid, 'raid')).toEqual({ [PL(2)]: 0 });
  });
});

describe('chaos instant effects at the round wrap', () => {
  it('applies a Diwali bonus through the bank with money conserved', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'medium' } });
    forcePick(s, 'diwali-bonus');
    const before = s.players.map((p) => p.cash);
    const wrapped = advanceOneRound(s);
    expect(wrapped.state.round).toBe(2);
    expect(wrapped.events).toContainEqual(
      expect.objectContaining({ type: 'CHAOS_INSTANT', eventId: 'diwali-bonus' }),
    );
    expect(wrapped.state.players.map((p) => p.cash)).toEqual(before.map((c) => c + 100));
    expect(wrapped.state.bankFlow).toBe(200);
    expect(wrapped.state.chaos.active).toBeNull();
    expect(checkInvariants(wrapped.state)).toEqual([]);
  });

  it('caps Tax Season at cash on hand: no debt, no bankruptcy, turn proceeds', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'medium' } });
    own(s, 1, PL(1));
    own(s, 3, PL(1));
    setCash(s, PL(1), 5);
    forcePick(s, 'tax-season');
    const wrapped = advanceOneRound(s);
    expect(cashOf(wrapped.state, PL(1))).toBe(0);
    expect(wrapped.state.players.every((p) => !p.bankrupt)).toBe(true);
    expect(wrapped.state.debtQueue).toEqual([]);
    expect(wrapped.state.phase.kind).toBe('AWAIT_ROLL');
    expect(checkInvariants(wrapped.state)).toEqual([]);
  });

  it('Thana Break frees everyone before the next turn and keeps their Thana cards', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'medium' } });
    const gojfId = Object.values(s.cards).find((c) => c.action === 'GET_OUT_OF_JAIL')!.id;
    const deck = s.decks[s.cards[gojfId].deck];
    deck.draw = deck.draw.filter((id) => id !== gojfId);
    const next = s.players[0];
    next.inJail = true;
    next.position = 10;
    next.jailCards = [gojfId];
    const other = s.players[1];
    other.inJail = true;
    other.position = 10;
    s.currentIdx = 1;
    forcePick(s, 'jailbreak');
    const wrapped = advanceOneRound(s);
    const freed = wrapped.state.players.find((p) => p.id === next.id)!;
    expect(freed.inJail).toBe(false);
    expect(freed.jailCards).toEqual([gojfId]);
    expect(wrapped.state.players.every((p) => !p.inJail)).toBe(true);
    expect(wrapped.events).toContainEqual(expect.objectContaining({ type: 'LEFT_JAIL', playerId: next.id, how: 'CHAOS' }));
    expect(wrapped.state.players[wrapped.state.currentIdx].id).toBe(next.id);
    expect(wrapped.state.phase.kind).toBe('AWAIT_ROLL');
    expect(checkInvariants(wrapped.state)).toEqual([]);
  });

  it('Raid sends the unique richest player to jail before their turn starts', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'medium' } });
    const next = s.players[0];
    setCash(s, next.id, 3000);
    s.currentIdx = 1;
    forcePick(s, 'raid');
    const wrapped = advanceOneRound(s);
    const raided = wrapped.state.players.find((p) => p.id === next.id)!;
    expect(raided.inJail).toBe(true);
    expect(raided.position).toBe(10);
    expect(raided.jailTurns).toBe(0);
    expect(wrapped.events).toContainEqual(expect.objectContaining({ type: 'SENT_TO_JAIL', playerId: next.id }));
    expect(wrapped.state.players[wrapped.state.currentIdx].id).toBe(next.id);
    expect(wrapped.state.phase.kind).toBe('AWAIT_ROLL');
    expect(checkInvariants(wrapped.state)).toEqual([]);
  });
});

describe('chaos wave 2 timed effects', () => {
  it('Tourist Boom lifts Light Blue and Orange rent x1.5 only', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    own(s, COLOR_GROUPS.LIGHT_BLUE.tileIds[0], PL(1));
    own(s, COLOR_GROUPS.ORANGE.tileIds[0], PL(1));
    own(s, COLOR_GROUPS.BROWN.tileIds[0], PL(1));
    setActive(s, 'tourist-boom');
    for (const group of ['LIGHT_BLUE', 'ORANGE'] as const) {
      const tileId = COLOR_GROUPS[group].tileIds[0];
      expect(calcRent(s, tileId, 0)).toBe(Math.ceil(propRent(tileId) * 1.5));
    }
    expect(calcRent(s, COLOR_GROUPS.BROWN.tileIds[0], 0)).toBe(propRent(COLOR_GROUPS.BROWN.tileIds[0]));
  });

  it('Bollywood Premiere lifts Yellow and Red rent x1.5 only', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    own(s, COLOR_GROUPS.YELLOW.tileIds[0], PL(1));
    own(s, COLOR_GROUPS.RED.tileIds[0], PL(1));
    own(s, COLOR_GROUPS.PINK.tileIds[0], PL(1));
    setActive(s, 'bollywood-premiere');
    for (const group of ['YELLOW', 'RED'] as const) {
      const tileId = COLOR_GROUPS[group].tileIds[0];
      expect(calcRent(s, tileId, 0)).toBe(Math.ceil(propRent(tileId) * 1.5));
    }
    expect(calcRent(s, COLOR_GROUPS.PINK.tileIds[0], 0)).toBe(propRent(COLOR_GROUPS.PINK.tileIds[0]));
  });

  it('Double Dhamaka doubles all rent and Rent Freeze zeroes it', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    own(s, 1, PL(1));
    own(s, RAILWAY_TILE_IDS[0], PL(1));
    own(s, UTILITY_TILE_IDS[0], PL(1));
    setActive(s, 'double-dhamaka', null, 1);
    expect(calcRent(s, 1, 0)).toBe(propRent(1) * 2);
    expect(calcRent(s, RAILWAY_TILE_IDS[0], 0)).toBe(50);
    expect(calcRent(s, UTILITY_TILE_IDS[0], 8)).toBe(64);

    setActive(s, 'rent-freeze', null, 1);
    expect(calcRent(s, 1, 0)).toBe(0);
    expect(calcRent(s, RAILWAY_TILE_IDS[0], 0)).toBe(0);
    expect(calcRent(s, UTILITY_TILE_IDS[0], 8)).toBe(0);
  });

  it('Salary Strike halves the GO salary (rounded up) and leaves rent unchanged', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    own(s, 1, PL(1));
    expect(goSalaryFor(s)).toBe(GO_SALARY);
    setActive(s, 'salary-strike');
    expect(goSalaryFor(s)).toBe(100);
    expect(calcRent(s, 1, 0)).toBe(propRent(1));
  });

  it('Amnesty Week makes bail free: PAY_BAIL at zero cash works and stays legal', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    const jailed = s.players[0];
    jailed.inJail = true;
    jailed.position = 10;
    setCash(s, jailed.id, 0);
    expect(jailBailFor(s)).toBe(50);
    expect(getLegalActions(s, jailed.id).some((a) => a.type === 'PAY_BAIL')).toBe(false);

    setActive(s, 'amnesty-week');
    expect(jailBailFor(s)).toBe(0);
    expect(getLegalActions(s, jailed.id).some((a) => a.type === 'PAY_BAIL')).toBe(true);

    const bankBefore = s.bankFlow;
    const { state } = act(s, { type: 'PAY_BAIL', playerId: jailed.id });
    expect(state.players[0].inJail).toBe(false);
    expect(state.players[0].cash).toBe(0);
    expect(state.bankFlow).toBe(bankBefore);
    expect(checkInvariants(state)).toEqual([]);
  });
});

describe('chaos wave 2 instant effects', () => {
  const planMap = (s: GameState, id: ChaosEventId, rngState = 987654321): Record<string, number> => {
    const { results } = planChaosInstant(s, id, rngState);
    const map: Record<string, number> = {};
    for (const r of results) map[r.playerId] = (map[r.playerId] ?? 0) + r.amount;
    return map;
  };

  it('Cricket Win Bonus pays only the property leader(s), and is ineligible on ties or no properties', () => {
    const s = makeGame(3, { houseRules: { chaosLevel: 'off' } });
    own(s, 1, PL(1));
    own(s, 3, PL(1));
    own(s, 6, PL(2));
    expect(isChaosEventEligible(s, 'cricket-win-bonus')).toBe(true);
    expect(planMap(s, 'cricket-win-bonus')).toEqual({ [PL(1)]: 150 });

    const tied = makeGame(3, { houseRules: { chaosLevel: 'off' } });
    own(tied, 1, PL(1));
    own(tied, 6, PL(2));
    own(tied, 8, PL(3));
    expect(isChaosEventEligible(tied, 'cricket-win-bonus')).toBe(false);

    expect(isChaosEventEligible(makeGame(2, { houseRules: { chaosLevel: 'off' } }), 'cricket-win-bonus')).toBe(false);
  });

  it('Shopping Spree charges 5% rounded up, clamped 10-100 and capped at cash (0-cash pays nothing)', () => {
    const s = makeGame(4, { houseRules: { chaosLevel: 'off' } });
    setCash(s, PL(1), 1500);
    setCash(s, PL(2), 101);
    setCash(s, PL(3), 5);
    setCash(s, PL(4), 10000);
    // PL4 is the 4th player; the spec cases ride on the first three plus the max cap.
    expect(planMap(s, 'shopping-spree')).toEqual({
      [PL(1)]: -75,
      [PL(2)]: -10,
      [PL(3)]: -5,
      [PL(4)]: -100,
    });
    const broke = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    setCash(broke, PL(1), 0);
    expect(planMap(broke, 'shopping-spree')[PL(1)] ?? 0).toBe(0);
  });

  it('Kitty Party collects min(20, cash) from each and pays the whole pot to one random active player', () => {
    const s = makeGame(3, { houseRules: { chaosLevel: 'off' } });
    setCash(s, PL(1), 100);
    setCash(s, PL(2), 10);
    setCash(s, PL(3), 0);
    expect(isChaosEventEligible(s, 'kitty-party')).toBe(true);
    const { results } = planChaosInstant(s, 'kitty-party', 424242);
    expect(results.reduce((sum, r) => sum + r.amount, 0)).toBe(0);
    expect(results.filter((r) => r.amount > 0)).toEqual([expect.objectContaining({ amount: 30 })]);
    expect(results.filter((r) => r.amount < 0).map((r) => r.amount).sort((a, b) => a - b)).toEqual([-20, -10]);

    const solo = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    solo.players[1].bankrupt = true;
    expect(isChaosEventEligible(solo, 'kitty-party')).toBe(false);
  });

  it('Building Inspection charges 20/house and 100/hotel capped at cash, only when buildings exist', () => {
    const s = makeGame(3, { houseRules: { chaosLevel: 'off' } });
    own(s, 6, PL(1), 2);
    own(s, 8, PL(1), 5);
    expect(isChaosEventEligible(s, 'building-inspection')).toBe(true);
    expect(planMap(s, 'building-inspection')).toEqual({ [PL(1)]: -140 });

    setCash(s, PL(1), 30);
    expect(planMap(s, 'building-inspection')).toEqual({ [PL(1)]: -30 });

    expect(isChaosEventEligible(makeGame(2, { houseRules: { chaosLevel: 'off' } }), 'building-inspection')).toBe(false);
  });

  it('Jugaad Fix frees exactly one mortgaged tile of a random holder, ownership untouched', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    own(s, 1, PL(1), 0, true);
    own(s, 6, PL(2), 0, true);
    expect(isChaosEventEligible(s, 'jugaad-fix')).toBe(true);
    const { results } = planChaosInstant(s, 'jugaad-fix', 13579);
    expect(results).toHaveLength(1);
    const [result] = results;
    expect(result.amount).toBe(0);
    expect(result.tileId).toBeDefined();
    expect(s.props[result.tileId!].ownerId).toBe(result.playerId);
    expect(s.props[result.tileId!].mortgaged).toBe(true); // planning alone changes nothing

    expect(isChaosEventEligible(makeGame(2, { houseRules: { chaosLevel: 'off' } }), 'jugaad-fix')).toBe(false);
  });

  it('Jugaad Fix at the wrap unmortgages for free with no cash movement or debt', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'medium' } });
    own(s, 1, PL(1), 0, true);
    own(s, 3, PL(1), 0, true);
    const cashBefore = s.players.map((p) => p.cash);
    forcePick(s, 'jugaad-fix');
    const wrapped = advanceOneRound(s);
    const freed = Object.values(wrapped.state.props).filter((ps) => ps.ownerId === PL(1) && !ps.mortgaged);
    expect(freed).toHaveLength(1);
    expect(wrapped.state.props[1].ownerId).toBe(PL(1));
    expect(wrapped.state.props[3].ownerId).toBe(PL(1));
    expect(wrapped.state.players.map((p) => p.cash)).toEqual(cashBefore);
    expect(wrapped.state.debtQueue).toEqual([]);
    expect(checkInvariants(wrapped.state)).toEqual([]);
  });

  it('Wrong Platform eligibility needs two non-jailed players on different tiles', () => {
    const s = makeGame(3, { houseRules: { chaosLevel: 'off' } });
    s.players[0].position = 5;
    s.players[1].position = 20;
    s.players[2].inJail = true;
    s.players[2].position = 10;
    expect(isChaosEventEligible(s, 'wrong-platform')).toBe(true);

    const jailed = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    jailed.players.forEach((p) => {
      p.inJail = true;
      p.position = 10;
    });
    expect(isChaosEventEligible(jailed, 'wrong-platform')).toBe(false);

    const stacked = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    stacked.players.forEach((p) => {
      p.position = 7;
    });
    expect(isChaosEventEligible(stacked, 'wrong-platform')).toBe(false);
  });

  it('Wrong Platform plan swaps two distinct non-jailed players and nothing else', () => {
    const s = makeGame(3, { houseRules: { chaosLevel: 'off' } });
    s.players[0].position = 5;
    s.players[1].position = 20;
    s.players[2].position = 10;
    s.players[2].inJail = true;
    const { results } = planChaosInstant(s, 'wrong-platform', 24680);
    expect(results).toHaveLength(2);
    const byId = new Map(results.map((r) => [r.playerId, r.toPosition]));
    expect([...byId.keys()].sort()).toEqual([PL(1), PL(2)]);
    expect(byId.get(PL(1))).toBe(20);
    expect(byId.get(PL(2))).toBe(5);
    expect(results.every((r) => r.amount === 0)).toBe(true);
  });

  it('Wrong Platform at the wrap swaps positions only: no salary, no landing, jail flags intact', () => {
    const s = makeGame(3, { houseRules: { chaosLevel: 'medium' } });
    s.players[0].position = 35;
    s.players[1].position = 5;
    s.players[2].position = 10;
    s.players[2].inJail = true;
    s.currentIdx = 2;
    const cashBefore = s.players.map((p) => p.cash);
    const bankBefore = s.bankFlow;
    forcePick(s, 'wrong-platform');
    const wrapped = advanceOneRound(s);
    expect(wrapped.state.players[0].position).toBe(5);
    expect(wrapped.state.players[1].position).toBe(35);
    expect(wrapped.state.players[2].position).toBe(10);
    expect(wrapped.state.players[2].inJail).toBe(true);
    expect(wrapped.state.players.map((p) => p.cash)).toEqual(cashBefore);
    expect(wrapped.state.bankFlow).toBe(bankBefore);
    expect(wrapped.state.debtQueue).toEqual([]);
    expect(wrapped.events).toContainEqual(
      expect.objectContaining({ type: 'CHAOS_INSTANT', eventId: 'wrong-platform' }),
    );
    expect(wrapped.events.some((e) => e.type === 'MOVED')).toBe(false);
    expect(checkInvariants(wrapped.state)).toEqual([]);
  });
});

describe('chaos migration and validation', () => {
  it('migrates the legacy chaosEvents boolean in house rules and patches', () => {
    expect(migrateHouseRules({ chaosEvents: true }).chaosLevel).toBe('mild');
    expect(migrateHouseRules({ chaosEvents: false }).chaosLevel).toBe('off');
    expect(migrateHouseRules({ chaosEvents: true, chaosLevel: 'wild' }).chaosLevel).toBe('wild');
    expect(validateHouseRulesPatch({ chaosLevel: 'wild' })).toEqual({ ok: true, value: { chaosLevel: 'wild' } });
    expect(validateHouseRulesPatch({ chaosLevel: 'mayhem' }).ok).toBe(false);
    expect(validateHouseRulesPatch({ chaosEvents: true })).toEqual({ ok: true, value: { chaosLevel: 'mild' } });
    expect(validateHouseRulesPatch({ chaosEvents: false, chaosLevel: 'wild' })).toEqual({
      ok: true,
      value: { chaosLevel: 'wild' },
    });
    expect(validateHouseRulesPatch({ chaosEvents: 'yes' }).ok).toBe(false);
  });

  it('migrates old saved states: no chaos keys means off, legacy true means mild', () => {
    const legacy = structuredClone(makeGame(2)) as unknown as { chaos?: unknown; houseRules: Record<string, unknown> };
    delete legacy.chaos;
    delete legacy.houseRules.chaosLevel;
    const migrated = migrateGameState(legacy as unknown as GameState);
    expect(migrated.houseRules.chaosLevel).toBe('off');
    expect(migrated.chaos.active).toBeNull();
    expect(migrated.chaos.recent).toEqual([]);
    expect(typeof migrated.chaos.rngState).toBe('number');

    const legacyTrue = structuredClone(makeGame(2)) as unknown as { chaos?: unknown; houseRules: Record<string, unknown> };
    delete legacyTrue.chaos;
    delete legacyTrue.houseRules.chaosLevel;
    legacyTrue.houseRules.chaosEvents = true;
    const migratedTrue = migrateGameState(legacyTrue as unknown as GameState);
    expect(migratedTrue.houseRules.chaosLevel).toBe('mild');
  });

  it('repairs corrupted chaos state', () => {
    expect(migrateChaosState(undefined).state.active).toBeNull();
    expect(migrateChaosState({ rngState: 'x', recent: ['bogus', 'monsoon'], active: { eventId: 'nope' } }).state).toEqual({
      rngState: 0x9e3779b9,
      recent: ['monsoon'],
      active: null,
    });
    const clamped = migrateChaosState({
      rngState: 7,
      recent: [],
      active: { eventId: 'festival-rush', groupId: 'RED', roundsRemaining: 0 },
    });
    expect(clamped.state.active).toEqual({ eventId: 'festival-rush', groupId: 'RED', roundsRemaining: 1 });
  });
});

describe('seeded chaos simulation', () => {
  it('finishes a wild Quick all-bot game with no invariant violations', () => {
    const result = playRandomGame(11, {
      players: 4,
      maxSteps: 8000,
      houseRules: { gameMode: 'quick', roundLimit: 8, chaosLevel: 'wild' },
    });
    expect(result.violations).toEqual([]);
    expect(result.finished).toBe(true);
    expect(result.state.phase.kind).toBe('GAME_OVER');
    expect(result.state.chaos.recent.length).toBeLessThanOrEqual(3);
    expect(checkInvariants(result.state)).toEqual([]);
  });
});

describe('getChaosAffectedTiles', () => {
  const NO_TILE_EVENTS: ChaosEventId[] = ['diwali-bonus', 'lucky-draw', 'tax-refund', 'wealth-tax', 'chai-break', 'pickpocket', 'shopping-spree', 'kitty-party'];

  it('every event definition declares affectedTiles (new events cannot forget)', () => {
    for (const def of CHAOS_EVENT_LIST) {
      expect(typeof def.affectedTiles, def.id).toBe('function');
    }
  });

  it('returns [] with no active event and for cash-only events', () => {
    const s = makeGame();
    expect(getChaosAffectedTiles(s)).toEqual([]);
    for (const id of NO_TILE_EVENTS) {
      expect(getChaosAffectedTiles(s, id), id).toEqual([]);
    }
  });

  it('maps rent scopes to their tiles', () => {
    const s = makeGame();
    expect(getChaosAffectedTiles(s, 'monsoon')).toEqual([...COASTAL_TILE_IDS].sort((a, b) => a - b));
    expect(getChaosAffectedTiles(s, 'ipl-season')).toEqual([...RAILWAY_TILE_IDS].sort((a, b) => a - b));
    expect(getChaosAffectedTiles(s, 'heatwave')).toEqual([...UTILITY_TILE_IDS].sort((a, b) => a - b));
    expect(getChaosAffectedTiles(s, 'recession')).toHaveLength(28);
    expect(getChaosAffectedTiles(s, 'tourist-boom')).toEqual(expect.arrayContaining([6, 8, 16, 18]));
  });

  it('festival-rush follows the active group and is empty without one', () => {
    const s = makeGame();
    expect(getChaosAffectedTiles(s, 'festival-rush')).toEqual([]);
    expect(getChaosAffectedTiles(s, 'festival-rush', 'RED')).toEqual([...COLOR_GROUPS.RED.tileIds].sort((a, b) => a - b));
    setActive(s, 'festival-rush', 'RED');
    expect(getChaosAffectedTiles(s)).toEqual([...COLOR_GROUPS.RED.tileIds].sort((a, b) => a - b));
  });

  it('built scope follows buildings in state', () => {
    const s = makeGame();
    own(s, 11, P(0));
    s.props[11].buildings = 2;
    expect(getChaosAffectedTiles(s, 'construction-boom')).toEqual([11]);
    expect(getChaosAffectedTiles(s, 'building-inspection')).toEqual([11]);
  });

  it('GO/jail events highlight their tiles; jugaad highlights mortgaged tiles', () => {
    const s = makeGame();
    expect(getChaosAffectedTiles(s, 'bonus-salary')).toEqual([0]);
    expect(getChaosAffectedTiles(s, 'salary-strike')).toEqual([0]);
    expect(getChaosAffectedTiles(s, 'amnesty-week')).toEqual([10]);
    own(s, 24, P(1));
    s.props[24].mortgaged = true;
    expect(getChaosAffectedTiles(s, 'jugaad-fix')).toEqual([24]);
  });

  it('instant specific results win over the definition (jugaad tile, wrong-platform swaps)', () => {
    const s = makeGame();
    own(s, 24, P(1));
    s.props[24].mortgaged = true;
    own(s, 35, P(1));
    s.props[35].mortgaged = true;
    expect(chaosAffectedTilesForInstant(s, 'jugaad-fix', [{ playerId: P(1), amount: 0, tileId: 35 }])).toEqual([35]);
    s.players[0].position = 3;
    s.players[1].position = 17;
    expect(chaosAffectedTilesForInstant(s, 'wrong-platform', [
      { playerId: P(0), amount: 0, toPosition: 17 },
      { playerId: P(1), amount: 0, toPosition: 3 },
    ])).toEqual([3, 17]);
  });

  it('CHAOS_STARTED/CHAOS_INSTANT events carry affectedTileIds', () => {
    const s = makeGame();
    forcePick(s, 'monsoon');
    const { state, events } = advanceOneRound(s);
    const started = events.find((e) => e.type === 'CHAOS_STARTED');
    expect(started?.type).toBe('CHAOS_STARTED');
    if (started?.type === 'CHAOS_STARTED') {
      expect(started.affectedTileIds).toEqual([...COASTAL_TILE_IDS].sort((a, b) => a - b));
    }
    expect(state.chaos.active?.eventId).toBe('monsoon');
  });
});

describe('chaos guide data', () => {
  it('every chaos event has a one-line description, name and emoji', () => {
    for (const def of CHAOS_EVENT_LIST) {
      expect(def.description.trim().length, def.id).toBeGreaterThan(10);
      expect(def.description.includes('\n'), def.id).toBe(false);
      expect(def.name.trim().length, def.id).toBeGreaterThan(0);
      expect(def.emoji.trim().length, def.id).toBeGreaterThan(0);
    }
  });

  it('guide entries are generated from the defs, one per event, with duration tags', () => {
    const entries = chaosGuideEntries();
    expect(entries.map((e) => e.id)).toEqual(CHAOS_EVENT_LIST.map((d) => d.id));
    for (const entry of entries) {
      const def = CHAOS_EVENT_LIST.find((d) => d.id === entry.id)!;
      expect(entry.description).toBe(def.description);
      expect(entry.durationTag).toBe(chaosDurationTag(def));
    }
    expect(chaosDurationTag(CHAOS_EVENT_LIST.find((d) => d.id === 'diwali-bonus')!)).toBe('Instant');
    expect(chaosDurationTag(CHAOS_EVENT_LIST.find((d) => d.id === 'railway-strike')!)).toBe('1 round');
    expect(chaosDurationTag(CHAOS_EVENT_LIST.find((d) => d.id === 'monsoon')!)).toBe('2 rounds');
  });

  it('RULES.md lists every chaos event by name (drift check)', () => {
    const rules = readFileSync(new URL('../../RULES.md', import.meta.url), 'utf8');
    for (const def of CHAOS_EVENT_LIST) {
      expect(rules, def.id).toContain(def.name);
    }
  });
});

