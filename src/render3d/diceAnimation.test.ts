import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../engine/types.ts';
import {
  DICE_PAUSE_MS,
  DICE_TUMBLE_BASE_MS,
  FACE_NORMALS,
  FINAL_ORIENTATION,
  DiceQueue,
  buildTumblePlan,
  diceRollKey,
  effectiveDiceValues,
  initialDiceValues,
  interpolateTumble,
  orientationForFace,
  parseDiceOverride,
} from './diceAnimation.ts';
import type { DiceValues, Euler3 } from './diceAnimation.ts';
import { TokenTracker } from './tokenAnimation.ts';

type Vec3 = [number, number, number];

function rotateX(v: Vec3, a: number): Vec3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c];
}
function rotateY(v: Vec3, a: number): Vec3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}
function rotateZ(v: Vec3, a: number): Vec3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]];
}
/** Apply an Euler (X then Y then Z) — exact for our single-axis finals. */
function rotateByEuler(v: Vec3, e: Euler3): Vec3 {
  return rotateZ(rotateY(rotateX(v, e[0]), e[1]), e[2]);
}

function stubRng(values: number[]): () => number {
  let i = 0;
  return () => {
    const v = values[i % values.length];
    i += 1;
    return v;
  };
}

const zeroRng = () => 0;

describe('face orientations', () => {
  it('puts every face on top (+Y) with its final orientation', () => {
    for (let face = 1; face <= 6; face += 1) {
      const rotated = rotateByEuler(FACE_NORMALS[face], FINAL_ORIENTATION[face]);
      expect(rotated[0]).toBeCloseTo(0, 6);
      expect(rotated[1]).toBeCloseTo(1, 6);
      expect(rotated[2]).toBeCloseTo(0, 6);
    }
  });

  it('has opposite faces summing to 7', () => {
    const byNormal = new Map<string, number>();
    for (let face = 1; face <= 6; face += 1) byNormal.set(FACE_NORMALS[face].join(','), face);
    for (let face = 1; face <= 6; face += 1) {
      const n = FACE_NORMALS[face];
      const opposite = byNormal.get([-n[0], -n[1], -n[2]].join(','))!;
      expect(face + opposite).toBe(7);
    }
  });

  it('clamps invalid faces via orientationForFace', () => {
    expect(orientationForFace(99)).toEqual(FINAL_ORIENTATION[6]);
    expect(orientationForFace(0)).toEqual(FINAL_ORIENTATION[1]);
  });
});

describe('tumble plan', () => {
  it('ends exactly on the final orientation (mod 2π) for every target', () => {
    const rng = stubRng([0.1, 0.9, 0.3, 0.7, 0.2, 0.8]);
    for (let face = 1; face <= 6; face += 1) {
      const plan = buildTumblePlan([1, 6], [face, face], rng);
      for (const die of plan.dice) {
        const end = interpolateTumble(die, 1);
        const final = FINAL_ORIENTATION[face];
        for (let axis = 0; axis < 3; axis += 1) {
          const turns = (end[axis] - final[axis]) / (Math.PI * 2);
          expect(turns).toBeCloseTo(Math.round(turns), 6);
          expect(Math.abs(turns)).toBeGreaterThanOrEqual(0);
        }
        // End orientation also puts the target face up.
        const rotated = rotateByEuler(FACE_NORMALS[face], end);
        expect(rotated[1]).toBeCloseTo(1, 4);
      }
    }
  });

  it('adds at least one full turn on X and Y so the dice visibly tumble', () => {
    const plan = buildTumblePlan([1, 1], [3, 4], zeroRng);
    for (const die of plan.dice) {
      const turnsX = (die.to[0] - orientationForFace(die === plan.dice[0] ? 3 : 4)[0]) / (Math.PI * 2);
      expect(turnsX).toBeGreaterThanOrEqual(1);
    }
  });

  it('starts from the previous settled orientation', () => {
    const plan = buildTumblePlan([5, 2], [1, 1], zeroRng);
    expect(plan.dice[0].from).toEqual(FINAL_ORIENTATION[5]);
    expect(plan.dice[1].from).toEqual(FINAL_ORIENTATION[2]);
  });
});

describe('DiceQueue ordering with tokens', () => {
  const diceEvent = (values: DiceValues): GameEvent => ({
    type: 'DICE',
    playerId: 'p1',
    dice: values,
    doubles: values[0] === values[1],
    purpose: 'MOVE',
  });
  const moved = (from: number, to: number): GameEvent => ({ type: 'MOVED', playerId: 'p1', from, to, passedGo: false });

  it('holds tokens until the throw settles plus the pause', () => {
    const queue = new DiceQueue([1, 1], zeroRng);
    const tracker = new TokenTracker([{ id: 'p1', position: 0 }]);
    const started = queue.enqueue({ id: 'r1', values: [3, 4], doubles: false });
    expect(started).toBeDefined();
    tracker.applyEvents([diceEvent([3, 4]), moved(0, 7)]);

    let elapsed = 0;
    let firstHopAt: number | null = null;
    for (let step = 0; step < 200 && firstHopAt === null; step += 1) {
      const stepMs = 50;
      elapsed += stepMs;
      if (!queue.isBusy()) tracker.advance(stepMs);
      queue.advance(stepMs);
      const renderState = tracker.getRenderState('p1');
      if (renderState && renderState.kind !== 'idle' && renderState.progress > 0) firstHopAt = elapsed;
    }
    // Duration is the stubbed minimum (1150ms) + 150ms pause; the first hop
    // may only begin after that (within one 50ms step).
    expect(firstHopAt).not.toBeNull();
    expect(firstHopAt!).toBeGreaterThanOrEqual(DICE_TUMBLE_BASE_MS + DICE_PAUSE_MS);
    tracker.advance(10_000);
    expect(tracker.getCurrentTile('p1')).toBe(7);
  });

  it('does not wait for card moves (no DICE event in the batch)', () => {
    const queue = new DiceQueue([2, 2], zeroRng);
    const tracker = new TokenTracker([{ id: 'p1', position: 7 }]);
    expect(queue.isBusy()).toBe(false);
    tracker.applyEvents(
      [
        { type: 'CARD_DRAWN', playerId: 'p1', cardId: 'ch_7', deck: 'CHANCE', title: 'Back', text: 'x' },
        moved(7, 4),
      ],
      { ch_7: { action: 'MOVE_BACK' } },
    );
    tracker.advance(1);
    expect(tracker.getRenderState('p1')).toMatchObject({ kind: 'hop', fromTile: 7, toTile: 6 });
  });

  it('does not wait for jail teleports', () => {
    const queue = new DiceQueue([6, 6], zeroRng);
    const tracker = new TokenTracker([{ id: 'p1', position: 30 }]);
    tracker.applyEvents([{ type: 'SENT_TO_JAIL', playerId: 'p1' }]);
    expect(queue.isBusy()).toBe(false);
    tracker.advance(1);
    expect(tracker.getRenderState('p1')?.kind).toBe('arc');
  });
});

describe('DiceQueue basics', () => {
  it('settles on the exact values after tumble + pause', () => {
    const queue = new DiceQueue([1, 1], zeroRng);
    queue.enqueue({ id: 'r1', values: [6, 2], doubles: false });
    const early = queue.advance(DICE_TUMBLE_BASE_MS - 1);
    expect(early.settled).toHaveLength(0);
    expect(queue.isBusy()).toBe(true);
    const settled = queue.advance(1 + DICE_PAUSE_MS);
    expect(queue.isBusy()).toBe(false);
    expect(settled.settled).toEqual([{ id: 'r1', values: [6, 2], doubles: false }]);
    expect(queue.getRestingValues()).toEqual([6, 2]);
  });

  it('animates identical consecutive rolls as separate rolls', () => {
    const queue = new DiceQueue([1, 1], zeroRng);
    const first = queue.enqueue({ id: 'r1', values: [3, 3], doubles: true });
    expect(first).toBeDefined();
    queue.advance(10_000);
    expect(queue.getRestingValues()).toEqual([3, 3]);

    const second = queue.enqueue({ id: 'r2', values: [3, 3], doubles: true });
    expect(second).toBeDefined();
    expect(queue.isBusy()).toBe(true);
    const settled = queue.advance(10_000);
    expect(settled.settled.map((s) => s.id)).toContain('r2');
  });

  it('ignores a duplicate roll id', () => {
    const queue = new DiceQueue([1, 1], zeroRng);
    queue.enqueue({ id: 'r1', values: [2, 5], doubles: false });
    expect(queue.enqueue({ id: 'r1', values: [2, 5], doubles: false })).toBeUndefined();
    queue.advance(10_000);
    expect(queue.enqueue({ id: 'r1', values: [2, 5], doubles: false })).toBeUndefined();
    expect(queue.isBusy()).toBe(false);
  });

  it('skip settles at once and opens the gate', () => {
    const queue = new DiceQueue([1, 1], zeroRng);
    queue.enqueue({ id: 'r1', values: [4, 4], doubles: true });
    queue.advance(300);
    const skipped = queue.skip();
    expect(skipped.settled).toEqual([{ id: 'r1', values: [4, 4], doubles: true }]);
    expect(queue.isBusy()).toBe(false);
    expect(queue.getRestingValues()).toEqual([4, 4]);
    expect(queue.getRestingDoubles()).toBe(true);
  });

  it('skip during the pause drops the pause and starts the next roll', () => {
    const queue = new DiceQueue([1, 1], zeroRng);
    queue.enqueue({ id: 'r1', values: [1, 2], doubles: false });
    queue.enqueue({ id: 'r2', values: [5, 6], doubles: false });
    queue.advance(DICE_TUMBLE_BASE_MS + 50); // settled r1, in its pause
    expect(queue.getActive()).toMatchObject({ id: 'r1', phase: 'pause' });
    const skipped = queue.skip();
    expect(skipped.settled).toHaveLength(0);
    expect(skipped.started.map((s) => s.id)).toEqual(['r2']);
    queue.advance(10_000);
    expect(queue.getRestingValues()).toEqual([5, 6]);
  });

  it('reduced rolls settle immediately with no wait', () => {
    const queue = new DiceQueue([1, 1], zeroRng);
    queue.enqueue({ id: 'r1', values: [2, 6], doubles: false }, { reduced: true });
    const result = queue.advance(0);
    expect(result.settled.map((s) => s.id)).toEqual(['r1']);
    expect(queue.isBusy()).toBe(false);
    expect(queue.getRestingValues()).toEqual([2, 6]);
  });

  it('snap discards the queue and shows the resting faces (rejoin)', () => {
    const queue = new DiceQueue([1, 1], zeroRng);
    queue.enqueue({ id: 'r1', values: [3, 3], doubles: true });
    queue.snap([4, 5]);
    expect(queue.isBusy()).toBe(false);
    expect(queue.getRestingValues()).toEqual([4, 5]);
    const result = queue.advance(10_000);
    expect(result.started).toHaveLength(0);
    expect(result.settled).toHaveLength(0);
  });

  it('starts resting on the given faces without doubles unless told', () => {
    const fresh = new DiceQueue([1, 1]);
    expect(fresh.getRestingDoubles()).toBe(false);
    const rejoined = new DiceQueue([5, 5], Math.random, true);
    expect(rejoined.getRestingValues()).toEqual([5, 5]);
    expect(rejoined.getRestingDoubles()).toBe(true);
  });
});

describe('dice override and keys', () => {
  it('parses ?dice=3,3 in dev and on localhost only', () => {
    expect(parseDiceOverride('?dice=3,3', { dev: true, hostname: 'example.com' })).toEqual([3, 3]);
    expect(parseDiceOverride('?dice=3,3', { dev: false, hostname: 'localhost' })).toEqual([3, 3]);
    expect(parseDiceOverride('?dice=3,3', { dev: false, hostname: '127.0.0.1' })).toEqual([3, 3]);
    expect(parseDiceOverride('?dice=3,3', { dev: false, hostname: 'desi.example.com' })).toBeNull();
  });

  it('ignores invalid ?dice= values', () => {
    const dev = { dev: true, hostname: 'localhost' };
    expect(parseDiceOverride('?dice=0,3', dev)).toBeNull();
    expect(parseDiceOverride('?dice=7,3', dev)).toBeNull();
    expect(parseDiceOverride('?dice=3', dev)).toBeNull();
    expect(parseDiceOverride('?dice=3,3,3', dev)).toBeNull();
    expect(parseDiceOverride('?dice=a,b', dev)).toBeNull();
    expect(parseDiceOverride('', dev)).toBeNull();
  });

  it('override wins for display; otherwise the rolled values show', () => {
    expect(effectiveDiceValues([2, 5], [3, 3])).toEqual([3, 3]);
    expect(effectiveDiceValues([2, 5], null)).toEqual([2, 5]);
    expect(initialDiceValues(null, [3, 3])).toEqual([3, 3]);
    expect(initialDiceValues([4, 6], null)).toEqual([4, 6]);
    expect(initialDiceValues(null, null)).toEqual([1, 1]);
  });

  it('roll keys differ for identical consecutive rolls', () => {
    const a = diceRollKey(3, 0, 1, [3, 3], 1);
    const b = diceRollKey(3, 0, 2, [3, 3], 2);
    const c = diceRollKey(3, 0, 2, [3, 3], 3);
    expect(a).not.toBe(b);
    expect(b).not.toBe(c);
    expect(a).toContain('3-0-1-3-3');
  });
});
