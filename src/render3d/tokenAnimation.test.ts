import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../engine/types.ts';
import { TokenTracker } from './tokenAnimation.ts';

const moved = (playerId: string, from: number, to: number, passedGo = false): GameEvent => ({
  type: 'MOVED',
  playerId,
  from,
  to,
  passedGo,
});

const cardDrawn = (playerId: string, cardId: string): GameEvent => ({
  type: 'CARD_DRAWN',
  playerId,
  cardId,
  deck: 'CHANCE',
  title: 'Card',
  text: 'text',
});

describe('TokenTracker basics', () => {
  it('starts snapped to the initial state', () => {
    const tracker = new TokenTracker([{ id: 'p1', position: 7 }]);
    expect(tracker.getCurrentTile('p1')).toBe(7);
    expect(tracker.getRenderState('p1')).toEqual({ kind: 'idle', fromTile: 7, toTile: 7, progress: 0 });
    expect(tracker.hasActiveAnimations()).toBe(false);
  });

  it('walks a dice move tile by tile, wrapping past Go', () => {
    const tracker = new TokenTracker([{ id: 'p1', position: 38 }]);
    tracker.applyEvents([moved('p1', 38, 2, true)]);
    expect(tracker.getDestinationTile('p1')).toBe(2);
    expect(tracker.hasActiveAnimations('p1')).toBe(true);

    tracker.advance(200);
    expect(tracker.getCurrentTile('p1')).toBe(39);
    tracker.advance(400);
    expect(tracker.getCurrentTile('p1')).toBe(1);
    expect(tracker.advance(200)).toBe(false);
    expect(tracker.getCurrentTile('p1')).toBe(2);
    expect(tracker.getRenderState('p1')?.kind).toBe('idle');
  });

  it('arcs both tokens to their swapped tiles on Wrong Platform and converges', () => {
    const tracker = new TokenTracker([
      { id: 'p1', position: 5 },
      { id: 'p2', position: 20 },
    ]);
    const swap: GameEvent = {
      type: 'CHAOS_INSTANT',
      eventId: 'wrong-platform',
      results: [
        { playerId: 'p1', amount: 0, toPosition: 20 },
        { playerId: 'p2', amount: 0, toPosition: 5 },
      ],
    };
    tracker.applyEvents([swap]);
    expect(tracker.getRenderState('p1')).toMatchObject({ kind: 'arc', fromTile: 5, toTile: 20 });
    expect(tracker.getRenderState('p2')).toMatchObject({ kind: 'arc', fromTile: 20, toTile: 5 });

    // State sync while busy must not strand the tokens; they drain to the swapped tiles.
    tracker.syncToState([
      { id: 'p1', position: 20 },
      { id: 'p2', position: 5 },
    ]);
    expect(tracker.advance(5000)).toBe(false);
    expect(tracker.getCurrentTile('p1')).toBe(20);
    expect(tracker.getCurrentTile('p2')).toBe(5);
    expect(tracker.getRenderState('p1')?.kind).toBe('idle');
  });

  it('snaps swapped tokens immediately when syncToState finds them idle (no event batch)', () => {
    const tracker = new TokenTracker([
      { id: 'p1', position: 5 },
      { id: 'p2', position: 20 },
    ]);
    tracker.syncToState([
      { id: 'p1', position: 20 },
      { id: 'p2', position: 5 },
    ]);
    expect(tracker.getCurrentTile('p1')).toBe(20);
    expect(tracker.getCurrentTile('p2')).toBe(5);
    expect(tracker.hasActiveAnimations()).toBe(false);
  });
});

describe('TokenTracker queueing', () => {
  it('plays consecutive moves for one player in order', () => {
    const tracker = new TokenTracker([{ id: 'p1', position: 0 }]);
    tracker.applyEvents([moved('p1', 0, 3), moved('p1', 3, 6)]);
    tracker.advance(600);
    expect(tracker.getCurrentTile('p1')).toBe(3);
    tracker.advance(600);
    expect(tracker.getCurrentTile('p1')).toBe(6);
    expect(tracker.hasActiveAnimations()).toBe(false);
  });

  it('keeps other players moving independently', () => {
    const tracker = new TokenTracker([
      { id: 'p1', position: 0 },
      { id: 'p2', position: 10 },
    ]);
    tracker.applyEvents([moved('p1', 0, 2), moved('p2', 10, 11)]);
    tracker.advance(200);
    expect(tracker.getCurrentTile('p2')).toBe(11);
    expect(tracker.getCurrentTile('p1')).toBe(1);
    tracker.advance(10_000);
    expect(tracker.getCurrentTile('p1')).toBe(2);
  });
});

describe('TokenTracker teleports and cards', () => {
  it('goes to jail with one direct arc, not a walk', () => {
    const tracker = new TokenTracker([{ id: 'p1', position: 30 }]);
    tracker.applyEvents([moved('p1', 28, 30), { type: 'SENT_TO_JAIL', playerId: 'p1' }]);
    expect(tracker.getDestinationTile('p1')).toBe(10);
    tracker.advance(400); // the 2-tile walk finishes; the arc has not moved yet
    expect(tracker.getCurrentTile('p1')).toBe(30);
    expect(tracker.getRenderState('p1')).toMatchObject({ kind: 'arc', fromTile: 30, toTile: 10 });
    tracker.advance(10_000);
    expect(tracker.getCurrentTile('p1')).toBe(10);
  });

  it('walks a MOVE_BACK card backward tile by tile', () => {
    const tracker = new TokenTracker([{ id: 'p1', position: 7 }]);
    tracker.applyEvents([cardDrawn('p1', 'ch_7'), moved('p1', 7, 4)], { ch_7: { action: 'MOVE_BACK' } });
    tracker.advance(200);
    expect(tracker.getCurrentTile('p1')).toBe(6);
    tracker.advance(200);
    expect(tracker.getCurrentTile('p1')).toBe(5);
    tracker.advance(200);
    expect(tracker.getCurrentTile('p1')).toBe(4);
    expect(tracker.hasActiveAnimations()).toBe(false);
  });

  it('infers MOVE_BACK from a short backward hop after CARD_DRAWN without a card lookup', () => {
    const tracker = new TokenTracker([{ id: 'p1', position: 7 }]);
    tracker.applyEvents([cardDrawn('p1', 'whatever'), moved('p1', 7, 4)]);
    tracker.advance(10_000);
    expect(tracker.getCurrentTile('p1')).toBe(4);
    expect(tracker.getDestinationTile('p1')).toBe(4);
  });

  it('takes a MOVE_TO card as one direct arc', () => {
    const tracker = new TokenTracker([{ id: 'p1', position: 5 }]);
    tracker.applyEvents([cardDrawn('p1', 'ch_3'), moved('p1', 5, 25, true)], { ch_3: { action: 'MOVE_TO' } });
    tracker.advance(1);
    expect(tracker.getRenderState('p1')).toMatchObject({ kind: 'arc', fromTile: 5, toTile: 25 });
    tracker.advance(10_000);
    expect(tracker.getCurrentTile('p1')).toBe(25);
  });
});

describe('TokenTracker reconciliation', () => {
  it('final position equals game state after a sequence of events', () => {
    const tracker = new TokenTracker([
      { id: 'p1', position: 0 },
      { id: 'p2', position: 0 },
    ]);
    tracker.applyEvents(
      [
        moved('p1', 0, 7),
        cardDrawn('p1', 'ch_7'),
        moved('p1', 7, 4),
        moved('p2', 0, 12),
        { type: 'SENT_TO_JAIL', playerId: 'p2' },
        moved('p2', 10, 13),
      ],
      { ch_7: { action: 'MOVE_BACK' } },
    );
    tracker.syncToState([
      { id: 'p1', position: 4 },
      { id: 'p2', position: 13 },
    ]);
    tracker.advance(60_000);
    expect(tracker.getCurrentTile('p1')).toBe(4);
    expect(tracker.getCurrentTile('p2')).toBe(13);
    expect(tracker.getRenderState('p1')?.kind).toBe('idle');
    expect(tracker.getRenderState('p2')?.kind).toBe('idle');
  });

  it('snaps to state when idle (dropped event, no animation pending)', () => {
    const tracker = new TokenTracker([{ id: 'p1', position: 3 }]);
    tracker.syncToState([{ id: 'p1', position: 9 }]);
    expect(tracker.getCurrentTile('p1')).toBe(9);
  });

  it('converges to state after the queue drains when an event was dropped mid-animation', () => {
    const tracker = new TokenTracker([{ id: 'p1', position: 0 }]);
    tracker.applyEvents([moved('p1', 0, 5)]);
    tracker.advance(200); // now on tile 1, still walking to 5
    // The 5 -> 9 move event never arrives, but the state moved on.
    tracker.syncToState([{ id: 'p1', position: 9 }]);
    expect(tracker.getCurrentTile('p1')).toBe(1);
    tracker.advance(60_000);
    expect(tracker.getCurrentTile('p1')).toBe(9);
    expect(tracker.getDestinationTile('p1')).toBe(9);
  });

  it('restarts from the event origin when the queued destination disagrees', () => {
    const tracker = new TokenTracker([{ id: 'p1', position: 0 }]);
    tracker.applyEvents([moved('p1', 0, 3)]);
    tracker.advance(200);
    // Earlier events were missed entirely; this move starts at 8.
    tracker.applyEvents([moved('p1', 8, 10)]);
    expect(tracker.getDestinationTile('p1')).toBe(10);
    tracker.advance(200);
    expect(tracker.getCurrentTile('p1')).toBe(9);
    tracker.advance(200);
    expect(tracker.getCurrentTile('p1')).toBe(10);
  });

  it('snapToState discards queued animation (reconnect / refresh)', () => {
    const tracker = new TokenTracker([{ id: 'p1', position: 0 }]);
    tracker.applyEvents([moved('p1', 0, 9)]);
    tracker.snapToState([{ id: 'p1', position: 20 }]);
    expect(tracker.hasActiveAnimations()).toBe(false);
    expect(tracker.getCurrentTile('p1')).toBe(20);
  });
});
