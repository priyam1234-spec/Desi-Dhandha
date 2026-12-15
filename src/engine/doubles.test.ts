import { describe, expect, it } from 'vitest';
import { OWNABLE_TILE_IDS } from './rent.ts';
import { diceScript, scriptedRng } from './rng.ts';
import { act, makeGame, own, P } from './testUtils.ts';
import { JAIL_TILE_ID } from '../data/boardData.ts';

function ownEverything(s: ReturnType<typeof makeGame>, id = P(0)): void {
  for (const tileId of OWNABLE_TILE_IDS) own(s, tileId, id);
}

describe('doubles', () => {
  it('grants another roll after the landing resolves', () => {
    const s = makeGame(2);
    s.players[0].position = 18; // roll 1+1 → Chai Tapri (no action)
    const rng = scriptedRng(diceScript([1, 1]));
    const { state, events } = act(s, { type: 'ROLL_DICE', playerId: P(0) }, rng);
    expect(events.some((e) => e.type === 'DICE' && e.doubles)).toBe(true);
    expect(state.players[0].position).toBe(20);
    expect(state.phase.kind).toBe('AWAIT_ROLL');
    expect(state.turn.doubles).toBe(1);
  });

  it('three consecutive doubles sends the player to jail', () => {
    const s = makeGame(2);
    ownEverything(s);
    let state = s;
    const rng = scriptedRng(diceScript([4, 4], [4, 4], [4, 4]));
    state = act(state, { type: 'ROLL_DICE', playerId: P(0) }, rng).state;
    expect(state.phase.kind).toBe('AWAIT_ROLL');
    state = act(state, { type: 'ROLL_DICE', playerId: P(0) }, rng).state;
    expect(state.phase.kind).toBe('AWAIT_ROLL');
    const { state: final } = act(state, { type: 'ROLL_DICE', playerId: P(0) }, rng);
    expect(final.players[0].inJail).toBe(true);
    expect(final.players[0].position).toBe(JAIL_TILE_ID);
    expect(final.turn.doubles).toBe(3);
  });
});
