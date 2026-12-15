import { describe, expect, it } from 'vitest';
import { netWorth } from './rent.ts';
import { diceScript, scriptedRng } from './rng.ts';
import { playRandomGame } from './simulate.ts';
import { migrateGameState } from './standings.ts';
import { createGameStats } from './stats.ts';
import { act, makeGame, own, P } from './testUtils.ts';
import type { GameState } from './types.ts';

describe('engine stats', () => {
  it('records rent, turns taken and one net-worth snapshot per completed round', () => {
    const s = makeGame(2, { houseRules: { gameMode: 'quick', roundLimit: 8, chaosLevel: 'off' } });
    own(s, 3, P(1));
    expect(s.stats.players[P(0)].turnsTaken).toBe(1);
    expect(s.stats.players[P(1)].turnsTaken).toBe(0);

    const landed = act(s, { type: 'ROLL_DICE', playerId: P(0) }, scriptedRng(diceScript([1, 2]))).state;
    expect(landed.stats.players[P(1)].rentReceived).toBeGreaterThan(0);
    expect(landed.stats.players[P(0)].rentPaid).toBe(landed.stats.players[P(1)].rentReceived);
    expect(landed.stats.netWorthByRound).toHaveLength(0);

    landed.phase = { kind: 'AWAIT_END' };
    const secondTurn = act(landed, { type: 'END_TURN', playerId: P(0) }).state;
    expect(secondTurn.stats.players[P(1)].turnsTaken).toBe(1);
    expect(secondTurn.stats.netWorthByRound).toHaveLength(0);

    secondTurn.phase = { kind: 'AWAIT_END' };
    const wrapped = act(secondTurn, { type: 'END_TURN', playerId: P(1) }).state;
    expect(wrapped.currentIdx).toBe(0);
    expect(wrapped.round).toBe(2);
    expect(wrapped.stats.netWorthByRound).toHaveLength(1);
    expect(wrapped.stats.netWorthByRound[0].round).toBe(1);
    expect(wrapped.stats.netWorthByRound[0].values[P(0)]).toBe(netWorth(wrapped, P(0)));
    expect(wrapped.stats.netWorthByRound[0].values[P(1)]).toBe(netWorth(wrapped, P(1)));

    wrapped.round = 8;
    wrapped.phase = { kind: 'AWAIT_END' };
    const finalTurn = act(wrapped, { type: 'END_TURN', playerId: P(0) }).state;
    finalTurn.phase = { kind: 'AWAIT_END' };
    const over = act(finalTurn, { type: 'END_TURN', playerId: P(1) }).state;
    expect(over.phase.kind).toBe('GAME_OVER');
    expect(over.stats.netWorthByRound.map((entry) => entry.round)).toEqual([1, 8]);
  });

  it('migrates a pre-stats saved state to empty stats', () => {
    const legacy = structuredClone(makeGame(2)) as GameState & { stats?: unknown };
    delete (legacy as { stats?: unknown }).stats;
    const migrated = migrateGameState(legacy);
    expect(migrated.stats.players[P(0)]).toEqual({ rentReceived: 0, rentPaid: 0, turnsTaken: 0 });
    expect(migrated.stats.players[P(1)]).toEqual({ rentReceived: 0, rentPaid: 0, turnsTaken: 0 });
    expect(migrated.stats.netWorthByRound).toEqual([]);
  });

  it('does not change a seeded game result when stats are disabled', () => {
    const opts = {
      players: 4,
      maxSteps: 6000,
      houseRules: { gameMode: 'quick' as const, roundLimit: 8 as const, maxBuildsPerTurn: 2 },
    };
    const tracked = playRandomGame(7, opts);
    const untracked = playRandomGame(7, { ...opts, trackStats: false });
    const ids = tracked.state.players.map((player) => player.id);
    const strip = (state: GameState): GameState => {
      const copy = structuredClone(state);
      copy.stats = createGameStats(ids);
      return copy;
    };

    expect(tracked.violations).toEqual([]);
    expect(untracked.violations).toEqual([]);
    expect(tracked.steps).toBe(untracked.steps);
    expect(tracked.actionCounts).toEqual(untracked.actionCounts);
    expect(strip(tracked.state)).toEqual(strip(untracked.state));
    expect(tracked.state.stats.netWorthByRound).toHaveLength(8);
    expect(untracked.state.stats.netWorthByRound).toHaveLength(0);
  });
});
