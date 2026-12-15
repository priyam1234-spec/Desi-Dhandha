import { describe, expect, it } from 'vitest';
import { COLOR_GROUPS, getTile } from '../data/boardData.ts';
import type { ColorGroup } from '../data/boardData.ts';
import { pickChaosEvent } from './chaos.ts';
import { checkInvariants } from './invariants.ts';
import {
  eligibleHotTiles,
  freeParkingPotOf,
  hasMutator,
  isHotProperty,
  jackpotActive,
} from './mutators.ts';
import { applyAllRentMultipliers, calcRent, netWorth, ownsFullGroup } from './rent.ts';
import { createRng, diceScript, scriptedRng } from './rng.ts';
import { migrateGameState } from './standings.ts';
import { act, makeGame, own, P, setCash } from './testUtils.ts';
import type { ChaosEventId, GameState } from './types.ts';
import { DEFAULT_HOUSE_RULES, migrateHouseRules, validateHouseRulesPatch } from './types.ts';

function cashOf(s: GameState, id: string): number {
  return s.players.find((p) => p.id === id)!.cash;
}

function setActive(s: GameState, eventId: ChaosEventId, groupId: ColorGroup | null = null, roundsRemaining = 2): void {
  s.chaos = { ...s.chaos, active: { eventId, groupId, roundsRemaining } };
}

/** Ends turns (forcing AWAIT_END) until the round counter increments. */
function advanceOneRound(s0: GameState): { state: GameState; events: ReturnType<typeof act>['events'] } {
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
  for (let i = 0; i < 20000; i += 1) {
    const seed = Math.imul(i, 2654435761) >>> 0;
    s.chaos = { rngState: seed, recent: [], active: null };
    if (pickChaosEvent(s)?.def.id === eventId) return;
  }
  throw new Error(`no seed picks ${eventId}`);
}

function roll(s: GameState, playerId: string, dice: [number, number]): ReturnType<typeof act> {
  return act(s, { type: 'ROLL_DICE', playerId }, scriptedRng(diceScript(dice)));
}

describe('Random Starting Deals', () => {
  it('deals 2 streets per player from distinct groups, never a complete set', () => {
    const s = makeGame(4, { houseRules: { chaosLevel: 'off', mutators: ['random-starting-deals'] } });
    const ownedIds = Object.entries(s.props)
      .filter(([, ps]) => ps.ownerId !== null)
      .map(([id]) => Number(id));
    expect(ownedIds).toHaveLength(8);
    expect(new Set(ownedIds).size).toBe(8);
    for (const player of s.players) {
      const mine = ownedIds.filter((id) => s.props[id].ownerId === player.id);
      expect(mine).toHaveLength(2);
      const groups = mine.map((id) => {
        const tile = getTile(id);
        expect(tile.type).toBe('PROPERTY'); // streets only: no railways/utilities
        return (tile as { colorGroup: ColorGroup }).colorGroup;
      });
      expect(new Set(groups).size).toBe(2);
      for (const group of Object.keys(COLOR_GROUPS) as ColorGroup[]) {
        expect(ownsFullGroup(s, player.id, group, false)).toBe(false);
      }
      // Free: cash untouched.
      expect(player.cash).toBe(s.players[0].cash);
    }
  });

  it('is deterministic for a seed and differs for another', () => {
    const rules = { chaosLevel: 'off' as const, mutators: ['random-starting-deals' as const] };
    const a = makeGame(4, { houseRules: rules });
    const b = makeGame(4, { houseRules: rules });
    const owners = (s: GameState) => Object.values(s.props).map((ps) => ps.ownerId ?? '-').join(',');
    expect(owners(a)).toBe(owners(b));
    const c = makeGame(4, { houseRules: rules, rng: createRng(7) });
    expect(owners(c)).not.toBe(owners(a));
  });

  it('works for 6 players and is off by default', () => {
    const six = makeGame(6, { houseRules: { chaosLevel: 'off', mutators: ['random-starting-deals'] } });
    expect(Object.values(six.props).filter((ps) => ps.ownerId !== null)).toHaveLength(12);
    const plain = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    expect(Object.values(plain.props).every((ps) => ps.ownerId === null)).toBe(true);
  });
});

describe('Free Parking Jackpot', () => {
  const jackpotGame = () =>
    makeGame(2, { houseRules: { chaosLevel: 'off', mutators: ['free-parking-jackpot'] } });

  it('banks Income Tax and Luxury Tax into the pot', () => {
    const s = jackpotGame();
    s.players[0].position = 2;
    const afterTax = roll(s, P(0), [1, 1]).state; // lands tile 4: Income Tax 200
    expect(freeParkingPotOf(afterTax)).toBe(200);
    expect(checkInvariants(afterTax)).toEqual([]);

    const s2 = jackpotGame();
    s2.players[0].position = 36;
    const afterLuxury = roll(s2, P(0), [1, 1]).state; // lands tile 38: Luxury Tax 100
    expect(freeParkingPotOf(afterLuxury)).toBe(100);
  });

  it('banks bank-bound card fines (PAY and REPAIRS style debts)', () => {
    const s = jackpotGame();
    s.decks.CHANCE.draw = ['ch_14', ...s.decks.CHANCE.draw.filter((id) => id !== 'ch_14')];
    s.players[0].position = 5;
    const after = roll(s, P(0), [1, 1]).state; // Chance tile 7 -> ch_14 pays 150 to Bank
    expect(freeParkingPotOf(after)).toBe(150);
  });

  it('banks bail, but a free Amnesty bail adds nothing', () => {
    const s = jackpotGame();
    const jailed = s.players[0];
    jailed.inJail = true;
    const after = act(s, { type: 'PAY_BAIL', playerId: jailed.id }).state;
    expect(freeParkingPotOf(after)).toBe(50);

    const amnesty = jackpotGame();
    setActive(amnesty, 'amnesty-week');
    const jailed2 = amnesty.players[0];
    jailed2.inJail = true;
    const afterFree = act(amnesty, { type: 'PAY_BAIL', playerId: jailed2.id }).state;
    expect(freeParkingPotOf(afterFree)).toBe(0);
  });

  it('excludes property purchases and chaos event payments', () => {
    const s = jackpotGame();
    s.players[0].position = 1;
    const bought = roll(s, P(0), [1, 1]).state; // tile 3, unowned -> AWAIT_BUY
    expect(bought.phase.kind).toBe('AWAIT_BUY');
    const owned = act(bought, { type: 'BUY', playerId: P(0) }).state;
    expect(freeParkingPotOf(owned)).toBe(0);

    const chaos = makeGame(2, {
      houseRules: { chaosLevel: 'wild', mutators: ['free-parking-jackpot'] },
    });
    forcePick(chaos, 'shopping-spree');
    const cashBefore = chaos.players.map((p) => p.cash);
    const wrapped = advanceOneRound(chaos).state;
    // Shopping Spree took cash from everyone, but none of it entered the pot.
    expect(wrapped.players.map((p) => p.cash)).toEqual(cashBefore.map((c) => c - 75));
    expect(freeParkingPotOf(wrapped)).toBe(0);
  });

  it('pays the whole pot on Free Parking and empties it', () => {
    const s = jackpotGame();
    s.freeParkingPot = 350;
    s.players[0].position = 18;
    const cashBefore = cashOf(s, P(0));
    const { state, events } = roll(s, P(0), [1, 1]); // tile 20
    expect(cashOf(state, P(0))).toBe(cashBefore + 350);
    expect(freeParkingPotOf(state)).toBe(0);
    expect(events.some((e) => e.type === 'PAYMENT' && e.reason === 'JACKPOT' && e.amount === 350)).toBe(true);
    expect(checkInvariants(state)).toEqual([]);
  });

  it('does nothing on an empty pot and stays inert when the mutator is off', () => {
    const off = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    off.freeParkingPot = 0;
    off.players[0].position = 2;
    const taxed = roll(off, P(0), [1, 1]).state;
    expect(freeParkingPotOf(taxed)).toBe(0);

    const s = jackpotGame();
    s.players[0].position = 18;
    const cashBefore = cashOf(s, P(0));
    const landed = roll(s, P(0), [1, 1]).state;
    expect(cashOf(landed, P(0))).toBe(cashBefore);
  });

  it('keeps the pot out of net worth', () => {
    const s = jackpotGame();
    own(s, 1, P(1));
    const before = netWorth(s, P(1));
    s.freeParkingPot = 999;
    expect(netWorth(s, P(1))).toBe(before);
    expect(jackpotActive(s.houseRules)).toBe(true);
    expect(hasMutator(s.houseRules, 'free-parking-jackpot')).toBe(true);
  });
});

describe('Rent Rush stacking', () => {
  it('multiplies all rent by 1.5 (ceil)', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off', mutators: ['rent-rush'] } });
    own(s, 6, P(1), 1); // Panaji 1-house rent 30
    expect(calcRent(s, 6, 2)).toBe(45);
  });

  it('stacks multiplicatively with chaos with a single ceil at the end', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off', mutators: ['rent-rush'] } });
    own(s, 6, P(1), 1);
    setActive(s, 'recession'); // all rent x0.75
    // Single ceil: ceil(30 * 0.75 * 1.5) = ceil(33.75) = 34 (double-ceil would give 35).
    expect(calcRent(s, 6, 2)).toBe(34);
    expect(applyAllRentMultipliers(s, 6, 30, 1)).toBe(34);
    setActive(s, 'double-dhamaka'); // all rent x2
    expect(calcRent(s, 6, 2)).toBe(90);
  });

  it('is inert without the mutator', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    own(s, 6, P(1), 1);
    setActive(s, 'recession');
    expect(calcRent(s, 6, 2)).toBe(23); // ceil(30 * 0.75)
  });
});

describe('Hot Property', () => {
  it('starts hot on an owned tile at creation when deals are on', () => {
    const s = makeGame(3, {
      houseRules: { chaosLevel: 'off', mutators: ['hot-property', 'random-starting-deals'] },
    });
    expect(s.hotPropertyTileId).not.toBeNull();
    expect(eligibleHotTiles(s)).toContain(s.hotPropertyTileId);
    expect(isHotProperty(s, s.hotPropertyTileId!)).toBe(true);
  });

  it('is null at creation with nothing owned, and doubles rent while hot', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off', mutators: ['hot-property'] } });
    expect(s.hotPropertyTileId).toBeNull();
    own(s, 6, P(1), 1);
    s.hotPropertyTileId = 6;
    expect(calcRent(s, 6, 2)).toBe(60);
    // Stacks with Rent Rush too.
    s.houseRules = { ...s.houseRules, mutators: ['hot-property', 'rent-rush'] };
    expect(calcRent(s, 6, 2)).toBe(90);
  });

  it('re-rolls every round and never picks mortgaged/unowned tiles', () => {
    const s = makeGame(2, {
      houseRules: { chaosLevel: 'off', mutators: ['hot-property', 'random-starting-deals'] },
    });
    own(s, 1, P(1), 0, true); // mortgaged: never eligible
    const seen = new Set<number>();
    let cur = s;
    for (let round = 0; round < 6; round += 1) {
      cur = advanceOneRound(cur).state;
      expect(cur.hotPropertyTileId).not.toBeNull();
      expect(eligibleHotTiles(cur)).toContain(cur.hotPropertyTileId);
      expect(cur.hotPropertyTileId).not.toBe(1);
      seen.add(cur.hotPropertyTileId!);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('loses its effect while mortgaged (rent is zero anyway)', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off', mutators: ['hot-property'] } });
    own(s, 6, P(1), 1, true);
    s.hotPropertyTileId = 6;
    expect(isHotProperty(s, 6)).toBe(false);
    expect(calcRent(s, 6, 2)).toBe(0);
  });
});

describe('Underdog Boost', () => {
  const boostGame = (n = 2) =>
    makeGame(n, { houseRules: { chaosLevel: 'off', mutators: ['underdog-boost'] } });

  it('pays the lowest net-worth player 50 from round 2 (not at creation)', () => {
    const s = boostGame();
    const startCash = cashOf(s, P(0));
    expect(cashOf(s, P(1))).toBe(startCash); // no round-1 payout
    setCash(s, P(0), 200);
    setCash(s, P(1), 900);
    const wrapped = advanceOneRound(s).state;
    expect(wrapped.round).toBe(2);
    expect(cashOf(wrapped, P(0))).toBe(250);
    expect(cashOf(wrapped, P(1))).toBe(900);
    expect(checkInvariants(wrapped)).toEqual([]);
  });

  it('pays every tied lowest player', () => {
    const s = boostGame(3);
    setCash(s, P(0), 300);
    setCash(s, P(1), 300);
    setCash(s, P(2), 800);
    const wrapped = advanceOneRound(s).state;
    expect(cashOf(wrapped, P(0))).toBe(350);
    expect(cashOf(wrapped, P(1))).toBe(350);
    expect(cashOf(wrapped, P(2))).toBe(800);
  });

  it('excludes bankrupt players even when their net worth is lowest', () => {
    const s = boostGame(3);
    setCash(s, P(0), 400);
    setCash(s, P(1), 100);
    setCash(s, P(2), 900);
    s.players[1].bankrupt = true;
    const wrapped = advanceOneRound(s).state;
    expect(cashOf(wrapped, P(0))).toBe(450);
    expect(cashOf(wrapped, P(1))).toBe(100);
    expect(cashOf(wrapped, P(2))).toBe(900);
  });

  it('is inert when the mutator is off', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    setCash(s, P(0), 200);
    setCash(s, P(1), 900);
    const wrapped = advanceOneRound(s).state;
    expect(cashOf(wrapped, P(0))).toBe(200);
  });
});

describe('mutator validation and migration', () => {
  it('accepts valid mutator patches (and syncs the legacy jackpot flag)', () => {
    expect(validateHouseRulesPatch({ mutators: ['rent-rush'] })).toEqual({
      ok: true,
      value: { mutators: ['rent-rush'], freeParkingJackpot: false },
    });
    expect(validateHouseRulesPatch({ mutators: ['free-parking-jackpot', 'hot-property'] })).toEqual({
      ok: true,
      value: { mutators: ['free-parking-jackpot', 'hot-property'], freeParkingJackpot: true },
    });
    const all = [
      'free-parking-jackpot',
      'random-starting-deals',
      'rent-rush',
      'hot-property',
      'underdog-boost',
    ] as const;
    expect(validateHouseRulesPatch({ mutators: [...all] }).ok).toBe(true);
    // Duplicates are deduped.
    expect(validateHouseRulesPatch({ mutators: ['rent-rush', 'rent-rush'] })).toEqual({
      ok: true,
      value: { mutators: ['rent-rush'], freeParkingJackpot: false },
    });
  });

  it('rejects unknown ids, non-arrays, non-strings and more than 5 entries', () => {
    expect(validateHouseRulesPatch({ mutators: ['bogus'] }).ok).toBe(false);
    expect(validateHouseRulesPatch({ mutators: 'rent-rush' }).ok).toBe(false);
    expect(validateHouseRulesPatch({ mutators: [42] }).ok).toBe(false);
    expect(
      validateHouseRulesPatch({
        mutators: [
          'free-parking-jackpot',
          'random-starting-deals',
          'rent-rush',
          'hot-property',
          'underdog-boost',
          'rent-rush',
        ],
      }).ok,
    ).toBe(false);
  });

  it('migrates tolerant input: filters unknowns, dedupes, defaults to []', () => {
    expect(migrateHouseRules({}).mutators).toEqual([]);
    expect(migrateHouseRules(null).mutators).toEqual([]);
    expect(migrateHouseRules({ mutators: ['rent-rush', 'bogus', 'rent-rush', 'hot-property'] }).mutators).toEqual([
      'rent-rush',
      'hot-property',
    ]);
    // The migrated array is a copy, never the shared default reference.
    expect(migrateHouseRules({}).mutators).not.toBe(DEFAULT_HOUSE_RULES.mutators);
  });

  it('migrates the legacy freeParkingJackpot boolean to the mutator', () => {
    const migrated = migrateHouseRules({ freeParkingJackpot: true });
    expect(migrated.mutators).toContain('free-parking-jackpot');
    expect(migrated.freeParkingJackpot).toBe(true);
    const fromMutator = migrateHouseRules({ mutators: ['free-parking-jackpot'] });
    expect(fromMutator.freeParkingJackpot).toBe(true);
  });

  it('migrates old game states to mutators [] / pot 0 / hot null', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off', mutators: ['rent-rush'] } });
    const old = structuredClone(s) as GameState;
    const raw = old as unknown as Record<string, unknown>;
    delete raw.freeParkingPot;
    delete raw.hotPropertyTileId;
    const rawRules = old.houseRules as unknown as Record<string, unknown>;
    delete rawRules.mutators;
    const migrated = migrateGameState(old);
    expect(migrated.houseRules.mutators).toEqual([]);
    expect(migrated.freeParkingPot).toBe(0);
    expect(migrated.hotPropertyTileId).toBeNull();

    const bogus = structuredClone(s);
    (bogus.houseRules as unknown as Record<string, unknown>).mutators = ['bogus', 'rent-rush'];
    expect(migrateGameState(bogus).houseRules.mutators).toEqual(['rent-rush']);
  });
});
