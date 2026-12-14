import { describe, expect, it } from 'vitest';
import { createPolishFixture } from './polishFixture.ts';

describe('polish fixture', () => {
  it('puts both tokens on one tile with a mortgaged property and buildings', () => {
    const { config, state } = createPolishFixture();
    expect(config.seats).toHaveLength(2);
    expect(state.players[0].position).toBe(state.players[1].position);
    expect(state.props[5]).toMatchObject({ mortgaged: true, buildings: 0 });
    expect(state.props[39]?.buildings).toBe(5);
    expect(state.props[11]?.buildings).toBeGreaterThan(0);
    expect(state.props[31]?.buildings).toBe(3);
    expect(state.props[34]?.buildings).toBe(2);
    expect(state.players.every((p) => !p.isBot)).toBe(true);
  });
});
