import { describe, expect, it } from 'vitest';
import { act, makeGame, P } from './testUtils.ts';
import { diceScript, scriptedRng } from './rng.ts';
import { JAIL_TILE_ID } from '../data/boardData.ts';

function jailPlayer(s: ReturnType<typeof makeGame>, turns = 0): void {
  const p = s.players[0];
  p.position = JAIL_TILE_ID;
  p.inJail = true;
  p.jailTurns = turns;
}

describe('jail', () => {
  it('rolling doubles releases the player and moves the dice total', () => {
    const s = makeGame(2);
    jailPlayer(s);
    const { state, events } = act(s, { type: 'ROLL_DICE', playerId: P(0) }, scriptedRng(diceScript([2, 2])));
    const p = state.players[0];
    expect(p.inJail).toBe(false);
    expect(p.position).toBe(14); // 10 + 4 → Bhopal
    expect(state.turn.extraRoll).toBe(false);
    expect(events.some((e) => e.type === 'LEFT_JAIL' && e.how === 'DOUBLES')).toBe(true);
  });

  it('a failed roll counts a jail turn and does not move', () => {
    const s = makeGame(2);
    jailPlayer(s);
    const { state } = act(s, { type: 'ROLL_DICE', playerId: P(0) }, scriptedRng(diceScript([1, 2])));
    const p = state.players[0];
    expect(p.inJail).toBe(true);
    expect(p.jailTurns).toBe(1);
    expect(p.position).toBe(JAIL_TILE_ID);
    expect(state.phase.kind).toBe('AWAIT_END');
  });

  it('on the third failed turn bail is mandatory, then the player moves', () => {
    const s = makeGame(2);
    jailPlayer(s, 2);
    const startCash = s.players[0].cash;
    const { state } = act(s, { type: 'ROLL_DICE', playerId: P(0) }, scriptedRng(diceScript([1, 2])));
    const p = state.players[0];
    expect(p.inJail).toBe(false);
    expect(p.cash).toBe(startCash - 50);
    expect(p.position).toBe(13); // 10 + 3 → Patna
    expect(state.phase.kind).toBe('AWAIT_BUY');
  });

  it('landing on Go To Jail jails the player and ends the turn', () => {
    const s = makeGame(2);
    s.players[0].position = 28;
    const { state } = act(s, { type: 'ROLL_DICE', playerId: P(0) }, scriptedRng(diceScript([1, 1])));
    const p = state.players[0];
    expect(p.inJail).toBe(true);
    expect(p.position).toBe(JAIL_TILE_ID);
    expect(state.phase.kind).toBe('AWAIT_END');
  });

  it('paying bail before rolling releases the player', () => {
    const s = makeGame(2);
    jailPlayer(s);
    const startCash = s.players[0].cash;
    const { state } = act(s, { type: 'PAY_BAIL', playerId: P(0) });
    expect(state.players[0].inJail).toBe(false);
    expect(state.players[0].cash).toBe(startCash - 50);
    expect(state.phase.kind).toBe('AWAIT_ROLL');
  });

  it('a Get Out of Thana Free card releases the player and returns to the deck', () => {
    const s = makeGame(2);
    jailPlayer(s);
    s.players[0].jailCards = ['ch_6'];
    s.decks.CHANCE.draw = s.decks.CHANCE.draw.filter((id) => id !== 'ch_6');
    const { state } = act(s, { type: 'USE_JAIL_CARD', playerId: P(0) });
    expect(state.players[0].inJail).toBe(false);
    expect(state.players[0].jailCards).toHaveLength(0);
    expect(state.decks.CHANCE.draw).toContain('ch_6');
  });
});
