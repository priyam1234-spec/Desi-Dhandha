import { describe, expect, it } from 'vitest';
import { DESI_CARDS } from '../data/boardData.ts';
import { renderCardText } from './reduce.ts';
import { diceScript, scriptedRng } from './rng.ts';
import { act, makeGame, own, P, setCash } from './testUtils.ts';
import type { GameState } from './types.ts';

function putOnTop(s: GameState, deck: 'CHANCE' | 'COMMUNITY_CHEST', cardId: string): void {
  const d = s.decks[deck];
  d.draw = [cardId, ...d.draw.filter((id) => id !== cardId)];
}

function landOnKismat(s: GameState): void {
  s.players[0].position = 0;
}

describe('cards', () => {
  it('collects money from the bank', () => {
    const s = makeGame(2);
    landOnKismat(s);
    putOnTop(s, 'CHANCE', 'ch_15'); // collect 100
    const { state, events } = act(s, { type: 'ROLL_DICE', playerId: P(0) }, scriptedRng(diceScript([3, 4])));
    expect(state.players[0].position).toBe(7);
    expect(state.players[0].cash).toBe(1600);
    expect(state.decks.CHANCE.discard).toContain('ch_15');
    expect(events.some((e) => e.type === 'CARD_DRAWN' && e.cardId === 'ch_15')).toBe(true);
  });

  it('keeps a Get Out of Jail Free card in hand (not discarded)', () => {
    const s = makeGame(2);
    putOnTop(s, 'CHANCE', 'ch_6');
    const { state } = act(s, { type: 'ROLL_DICE', playerId: P(0) }, scriptedRng(diceScript([3, 4])));
    expect(state.players[0].jailCards).toContain('ch_6');
    expect(state.decks.CHANCE.discard).not.toContain('ch_6');
    expect(state.decks.CHANCE.draw).not.toContain('ch_6');
  });

  it('moves to a target tile without collecting GO when it does not wrap', () => {
    const s = makeGame(2);
    putOnTop(s, 'CHANCE', 'ch_3'); // advance to New Delhi Railway (25)
    const { state } = act(s, { type: 'ROLL_DICE', playerId: P(0) }, scriptedRng(diceScript([3, 4])));
    expect(state.players[0].position).toBe(25);
    expect(state.players[0].cash).toBe(1500);
    expect(state.phase.kind).toBe('AWAIT_BUY');
  });

  it('collects GO salary when a card wraps past GO', () => {
    const s = makeGame(2);
    putOnTop(s, 'CHANCE', 'ch_12'); // advance to GO
    const { state } = act(s, { type: 'ROLL_DICE', playerId: P(0) }, scriptedRng(diceScript([3, 4])));
    expect(state.players[0].position).toBe(0);
    expect(state.players[0].cash).toBe(1700);
  });

  it('move back never collects GO and resolves the landed tile', () => {
    const s = makeGame(2);
    putOnTop(s, 'CHANCE', 'ch_7'); // go back 3 → Income Tax (4)
    const { state } = act(s, { type: 'ROLL_DICE', playerId: P(0) }, scriptedRng(diceScript([3, 4])));
    expect(state.players[0].position).toBe(4);
    expect(state.players[0].cash).toBe(1300);
  });

  it('charges repairs per house and per hotel', () => {
    const s = makeGame(2);
    own(s, 1, P(0), 2);
    own(s, 3, P(0), 5);
    putOnTop(s, 'CHANCE', 'ch_16'); // 25/house, 100/hotel
    const { state } = act(s, { type: 'ROLL_DICE', playerId: P(0) }, scriptedRng(diceScript([3, 4])));
    expect(state.players[0].cash).toBe(1500 - (2 * 25 + 100));
  });

  it('collects from every other player', () => {
    const s = makeGame(3);
    s.players[0].position = 14; // +3 → Community Chest 17
    putOnTop(s, 'COMMUNITY_CHEST', 'cc_1'); // collect 50 from each
    const { state } = act(s, { type: 'ROLL_DICE', playerId: P(0) }, scriptedRng(diceScript([1, 2])));
    expect(state.players[0].cash).toBe(1600);
    expect(state.players[1].cash).toBe(1450);
    expect(state.players[2].cash).toBe(1450);
  });

  it('pays every other player', () => {
    const s = makeGame(3);
    putOnTop(s, 'CHANCE', 'ch_5'); // pay 40 to each
    const { state } = act(s, { type: 'ROLL_DICE', playerId: P(0) }, scriptedRng(diceScript([3, 4])));
    expect(state.players[0].cash).toBe(1420);
    expect(state.players[1].cash).toBe(1540);
    expect(state.players[2].cash).toBe(1540);
  });

  it('pays a random other player', () => {
    const s = makeGame(3);
    putOnTop(s, 'CHANCE', 'ch_2'); // pay 100 to a random other
    const rng = scriptedRng([...diceScript([3, 4]), 0]); // target = others[0] = p2
    const { state } = act(s, { type: 'ROLL_DICE', playerId: P(0) }, rng);
    expect(state.players[0].cash).toBe(1400);
    expect(state.players[1].cash).toBe(1600);
  });

  it('reshuffles the discard pile when the draw pile empties', () => {
    const s = makeGame(2);
    s.decks.CHANCE.draw = [];
    s.decks.CHANCE.discard = ['ch_15'];
    const { state } = act(s, { type: 'ROLL_DICE', playerId: P(0) }, scriptedRng(diceScript([3, 4])));
    expect(state.players[0].cash).toBe(1600);
  });

  it('renders placeholders from data', () => {
    const card = DESI_CARDS.find((c) => c.id === 'ch_1')!;
    const text = renderCardText(card, 'Asha', 'Ravi');
    expect(text).toContain('Asha');
    expect(text).toContain('Ravi');
    expect(text).toContain('₹120');
    expect(text).not.toContain('{');
  });

  it('does not charge a player who already has enough cash', () => {
    const s = makeGame(2);
    setCash(s, P(0), 2000);
    putOnTop(s, 'CHANCE', 'ch_14'); // pay 150
    const { state } = act(s, { type: 'ROLL_DICE', playerId: P(0) }, scriptedRng(diceScript([3, 4])));
    expect(state.players[0].cash).toBe(1850);
  });
});
