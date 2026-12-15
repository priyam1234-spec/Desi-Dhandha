import { describe, expect, it } from 'vitest';
import { calcRent } from '../engine/rent.ts';
import { createChaosFixture } from './chaosFixture.ts';

describe('chaos fixture', () => {
  it('sets up a wild game with an active Monsoon event and a coastal hotel', () => {
    const { config, state } = createChaosFixture();
    expect(config.houseRules?.chaosLevel).toBe('wild');
    expect(state.houseRules.chaosLevel).toBe('wild');
    expect(state.chaos.active).toEqual({ eventId: 'monsoon', groupId: null, roundsRemaining: 2 });
    expect(state.chaos.recent).toEqual(['ipl-season']);
    expect(state.props[39]).toMatchObject({ ownerId: 'guest', mortgaged: false, buildings: 5 });
    expect(state.players.every((p) => !p.isBot)).toBe(true);
    expect(state.phase).toEqual({ kind: 'AWAIT_ROLL' });
  });

  it('halves the coastal hotel rent while Monsoon is active', () => {
    const { state } = createChaosFixture();
    const halved = calcRent(state, 39, 0);
    expect(halved).toBeGreaterThan(0);
    const calm = structuredClone(state);
    calm.chaos = { ...calm.chaos, active: null };
    expect(calcRent(calm, 39, 0)).toBe(halved * 2);
  });

  it('?chaos= swaps the active event and deals visible ownership', () => {
    const { state } = createChaosFixture('tourist-boom');
    expect(state.chaos.active).toEqual({ eventId: 'tourist-boom', groupId: null, roundsRemaining: 2 });
    expect(state.props[1].ownerId).toBe('guest');
    expect(state.props[24]).toMatchObject({ ownerId: 'guest', mortgaged: true });
    const festival = createChaosFixture('festival-rush').state;
    expect(festival.chaos.active).toEqual({ eventId: 'festival-rush', groupId: 'RED', roundsRemaining: 2 });
    expect(createChaosFixture('not-an-event').state.chaos.active?.eventId).toBe('monsoon');
  });
});
