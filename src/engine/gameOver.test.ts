import { describe, expect, it } from 'vitest';
import { STARTING_CASH } from '../data/boardData.ts';
import { GAME_MODE_PRESETS } from './gameModes.ts';
import { reduce } from './reduce.ts';
import { createRng, diceScript, scriptedRng } from './rng.ts';
import { playRandomGame } from './simulate.ts';
import { computeGameOverResult, computeStandings, migrateGameState } from './standings.ts';
import { act, makeGame, own, P, setCash } from './testUtils.ts';
import type { GameState, Phase } from './types.ts';

describe('Quick mode presets', () => {
  it('derives starting cash from the mode instead of a stored rule', () => {
    const classic = makeGame(2);
    const quick = makeGame(2, { houseRules: { gameMode: 'quick' } });
    expect(classic.players.every((p) => p.cash === STARTING_CASH)).toBe(true);
    expect(quick.players.every((p) => p.cash === GAME_MODE_PRESETS.quick.startingCash)).toBe(true);
    expect(classic.houseRules.gameMode).toBe('classic');
    expect(classic.houseRules.roundLimit).toBe(null);
    expect(quick.houseRules.requireFullSetForBuilding).toBe(false);
    expect(quick.houseRules.evenBuilding).toBe(false);

    own(quick, 1, P(0), 2);
    own(quick, 3, P(0), 0);
    quick.phase = { kind: 'AWAIT_END' };
    const built = act(quick, { type: 'BUILD', playerId: P(0), tileId: 1 }).state;
    expect(built.props[1].buildings).toBe(3);
  });
});

describe('round counting', () => {
  it('increments only when the seat order wraps', () => {
    const s = makeGame(2, { houseRules: { gameMode: 'quick', roundLimit: 8 } });
    s.phase = { kind: 'AWAIT_END' };
    const afterFirst = act(s, { type: 'END_TURN', playerId: P(0) }).state;
    expect(afterFirst.currentIdx).toBe(1);
    expect(afterFirst.round).toBe(1);
    afterFirst.phase = { kind: 'AWAIT_END' };
    const afterWrap = act(afterFirst, { type: 'END_TURN', playerId: P(1) }).state;
    expect(afterWrap.currentIdx).toBe(0);
    expect(afterWrap.round).toBe(2);
  });

  it('skips bankrupt seats when deciding the wrap', () => {
    const s = makeGame(3, { houseRules: { gameMode: 'quick', roundLimit: 8 } });
    s.players[1].bankrupt = true;
    s.currentIdx = 2;
    s.phase = { kind: 'AWAIT_END' };
    const next = act(s, { type: 'END_TURN', playerId: P(2) }).state;
    expect(next.currentIdx).toBe(0);
    expect(next.round).toBe(2);
  });

  it('keeps counting after a mid-round bankruptcy', () => {
    const s = makeGame(3, { houseRules: { gameMode: 'quick', roundLimit: 8 } });
    setCash(s, P(0), 0);
    s.phase = { kind: 'DEBT' };
    s.debtQueue = [{ debtorId: P(0), payments: [{ to: 'BANK', amount: 500 }], reason: 'TAX' }];
    const bankrupt = act(s, { type: 'DECLARE_BANKRUPTCY', playerId: P(0) }).state;
    expect(bankrupt.players[0].bankrupt).toBe(true);
    expect(bankrupt.bankruptcyOrder).toEqual([P(0)]);
    expect(bankrupt.round).toBe(1);
    expect(bankrupt.currentIdx).toBe(1);

    bankrupt.currentIdx = 2;
    bankrupt.phase = { kind: 'AWAIT_END' };
    const next = act(bankrupt, { type: 'END_TURN', playerId: P(2) }).state;
    expect(next.round).toBe(2);
    expect(next.currentIdx).toBe(1);
  });

  it('does not count a doubles extra roll as a new round', () => {
    const s = makeGame(2, { houseRules: { gameMode: 'quick', roundLimit: 8 } });
    const rolled = act(s, { type: 'ROLL_DICE', playerId: P(0) }, scriptedRng(diceScript([2, 2]))).state;
    expect(rolled.turn.lastDice).toEqual([2, 2]);
    expect(rolled.phase.kind).toBe('AWAIT_ROLL');
    expect(rolled.currentIdx).toBe(0);
    expect(rolled.round).toBe(1);
  });
});

describe('eliminated players hold no assets', () => {
  it('returns a bankrupt-to-bank player’s properties to the bank, unowned', () => {
    const s = makeGame(3);
    own(s, 1, P(0));
    own(s, 3, P(0), 0, true);
    setCash(s, P(0), 0);
    s.phase = { kind: 'DEBT' };
    s.debtQueue = [{ debtorId: P(0), payments: [{ to: 'BANK', amount: 500 }], reason: 'TAX' }];
    const after = act(s, { type: 'DECLARE_BANKRUPTCY', playerId: P(0) }).state;
    expect(after.players[0].bankrupt).toBe(true);
    expect(after.props[1].ownerId).toBeNull();
    expect(after.props[3].ownerId).toBeNull();
    const row = computeStandings(after).find((standing) => standing.playerId === P(0));
    expect(row).toMatchObject({ eliminated: true, propertyCount: 0, buildingCount: 0, cash: 0, netWorth: 0 });
  });

  it('transfers a bankrupt-to-player debtor’s properties to the creditor', () => {
    const s = makeGame(3);
    own(s, 1, P(0));
    own(s, 5, P(0));
    setCash(s, P(0), 0);
    s.phase = { kind: 'DEBT' };
    s.debtQueue = [{ debtorId: P(0), payments: [{ to: P(1), amount: 500 }], reason: 'RENT' }];
    const after = act(s, { type: 'DECLARE_BANKRUPTCY', playerId: P(0) }).state;
    expect(after.props[1].ownerId).toBe(P(1));
    expect(after.props[5].ownerId).toBe(P(1));
    const row = computeStandings(after).find((standing) => standing.playerId === P(0));
    expect(row).toMatchObject({ eliminated: true, propertyCount: 0, buildingCount: 0, cash: 0, netWorth: 0 });
  });
});

describe('round limit', () => {
  it('ends the game before start-of-turn debt/interest when the final round wraps', () => {
    const s = makeGame(2, { houseRules: { gameMode: 'quick', roundLimit: 8 } });
    s.currentIdx = 1;
    s.round = 8;
    s.phase = { kind: 'AWAIT_END' };
    s.players[0].interestDebt = 50;

    const { state, events } = act(s, { type: 'END_TURN', playerId: P(1) });
    expect(state.phase.kind).toBe('GAME_OVER');
    if (state.phase.kind !== 'GAME_OVER') throw new Error('expected game over');
    expect(state.phase.reason).toBe('ROUND_LIMIT');
    expect(state.phase.standings.length).toBe(2);
    expect(state.round).toBe(8);
    expect(state.debtQueue).toHaveLength(0);
    expect(state.players[0].interestDebt).toBe(50);
    expect(events.some((e) => e.type === 'GAME_OVER' && e.reason === 'ROUND_LIMIT')).toBe(true);
    expect(reduce(state, { type: 'ROLL_DICE', playerId: P(0) }, createRng(1)).error).toBe('The game is over');
  });

  it('prefers LAST_PLAYER when the last opponent goes bankrupt on the final turn', () => {
    const s = makeGame(2, { houseRules: { gameMode: 'quick', roundLimit: 8 } });
    s.round = 8;
    setCash(s, P(0), 0);
    s.phase = { kind: 'DEBT' };
    s.debtQueue = [{ debtorId: P(0), payments: [{ to: P(1), amount: 500 }], reason: 'RENT' }];
    const { state } = act(s, { type: 'DECLARE_BANKRUPTCY', playerId: P(0) });
    expect(state.phase.kind).toBe('GAME_OVER');
    if (state.phase.kind !== 'GAME_OVER') throw new Error('expected game over');
    expect(state.phase.reason).toBe('LAST_PLAYER');
    expect(state.phase.winnerIds).toEqual([P(1)]);
  });
});

describe('standings', () => {
  it('uses net worth, then cash, then property count, sharing ranks on full ties', () => {
    const s = makeGame(2, { houseRules: { gameMode: 'quick' } });
    setCash(s, P(0), 2060);
    setCash(s, P(1), 2000);
    own(s, 1, P(1)); // 60 equity == the cash gap: net worth ties, P1 wins on cash
    let standings = computeStandings(s);
    expect(standings.map((x) => [x.playerId, x.rank])).toEqual([
      [P(0), 1],
      [P(1), 2],
    ]);

    const property = makeGame(2, { houseRules: { gameMode: 'quick' } });
    setCash(property, P(0), 2000);
    own(property, 9, P(0)); // 120 in one property
    own(property, 1, P(1));
    own(property, 3, P(1)); // 120 across two properties: wins the property tie-break
    standings = computeStandings(property);
    expect(standings.map((x) => [x.playerId, x.rank, x.propertyCount])).toEqual([
      [P(1), 1, 2],
      [P(0), 2, 1],
    ]);

    const tied = makeGame(2, { houseRules: { gameMode: 'quick' } });
    own(tied, 31, P(0));
    own(tied, 32, P(1));
    standings = computeStandings(tied);
    expect(standings.map((x) => [x.playerId, x.rank])).toEqual([
      [P(0), 1],
      [P(1), 1],
    ]);
    const result = computeGameOverResult(tied, 'ROUND_LIMIT');
    expect(result.winnerIds).toEqual([P(0), P(1)]);
    expect(result.winnerId).toBe(null);
  });

  it('lists eliminated players after active ones, latest elimination first', () => {
    const s = makeGame(4);
    s.bankruptcyOrder = [P(1), P(2)]; // P2 went bankrupt most recently
    s.players[1].bankrupt = true;
    s.players[2].bankrupt = true;
    s.players[1].cash = 0;
    s.players[2].cash = 0;
    const standings = computeStandings(s);
    expect(standings.slice(0, 2).every((x) => !x.eliminated)).toBe(true);
    expect(standings.slice(2).map((x) => x.playerId)).toEqual([P(2), P(1)]);
    expect(standings.slice(2).map((x) => x.rank)).toEqual([3, 4]);
  });

  it('makes a sole survivor win regardless of net worth', () => {
    const s = makeGame(2);
    s.players[0].cash = 0;
    s.players[1].bankrupt = true;
    s.players[1].cash = 0;
    const result = computeGameOverResult(s, 'LAST_PLAYER');
    expect(result.winnerIds).toEqual([P(0)]);
    expect(result.winnerId).toBe(P(0));
  });

  it('counts buildings and properties for every player', () => {
    const s = makeGame(2);
    own(s, 1, P(0), 2);
    own(s, 3, P(0), 5);
    own(s, 5, P(0));
    const standing = computeStandings(s).find((x) => x.playerId === P(0))!;
    expect(standing.propertyCount).toBe(3);
    expect(standing.buildingCount).toBe(7);
    expect(standing.netWorth).toBeGreaterThan(0);
  });
});

describe('old state migration', () => {
  it('fills round, bankruptcy order, rule defaults and GAME_OVER fields', () => {
    const source: GameState = makeGame(2);
    const legacy = structuredClone(source) as GameState & {
      round?: number;
      bankruptcyOrder?: string[];
      phase: Phase;
    };
    delete (legacy as unknown as { round?: number }).round;
    delete (legacy as unknown as { bankruptcyOrder?: string[] }).bankruptcyOrder;
    delete (legacy.houseRules as { gameMode?: string }).gameMode;
    delete (legacy.houseRules as { roundLimit?: number | null }).roundLimit;
    legacy.phase = { kind: 'GAME_OVER', winnerId: P(0) } as Phase;

    const migrated = migrateGameState(legacy);
    expect(migrated.round).toBe(1);
    expect(migrated.bankruptcyOrder).toEqual([]);
    expect(migrated.houseRules.gameMode).toBe('classic');
    expect(migrated.houseRules.roundLimit).toBe(null);
    if (migrated.phase.kind !== 'GAME_OVER') throw new Error('expected game over');
    expect(migrated.phase.reason).toBe('LAST_PLAYER');
    expect(migrated.phase.winnerIds).toEqual([P(0)]);
    expect(migrated.phase.standings.length).toBe(2);
  });
});

describe('seeded all-bot Quick simulation', () => {
  it('reaches a final result within the round limit without breaking invariants', () => {
    const result = playRandomGame(7, {
      players: 4,
      maxSteps: 6000,
      houseRules: { gameMode: 'quick', roundLimit: 8, maxBuildsPerTurn: 2 },
    });
    expect(result.violations).toEqual([]);
    expect(result.state.phase.kind).toBe('GAME_OVER');
    expect(result.state.round).toBeLessThanOrEqual(8);
  });
});
