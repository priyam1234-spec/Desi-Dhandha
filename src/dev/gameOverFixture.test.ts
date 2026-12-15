import { describe, expect, it } from 'vitest';
import { createGameOverFixture } from './gameOverFixture.ts';

describe('gameover fixture', () => {
  it('builds a four-player GAME_OVER state with stats and an eliminated player', () => {
    const { config, state } = createGameOverFixture();
    expect(config.seats).toHaveLength(4);
    expect(state.phase.kind).toBe('GAME_OVER');
    if (state.phase.kind !== 'GAME_OVER') throw new Error('expected game over');
    expect(state.phase.reason).toBe('ROUND_LIMIT');
    expect(state.phase.standings).toHaveLength(4);
    expect(state.phase.standings.some((standing) => standing.eliminated)).toBe(true);
    expect(state.stats.netWorthByRound).toHaveLength(7);
    expect(Object.values(state.stats.players).every((stats) => stats.turnsTaken > 0)).toBe(true);
  });
});
