import { describe, expect, it } from 'vitest';
import {
  INITIAL_CONTEXT_STATE,
  canGoBackTo3D,
  is3DActive,
  reduceContextLoss,
} from './contextLoss.ts';
import type { ContextLossState } from './contextLoss.ts';

const STATES: ContextLossState[] = ['active', 'lost', 'fallback', 'offered'];

describe('reduceContextLoss happy path', () => {
  it('goes 3d -> lost -> 2d -> restored -> offered -> back to 3d', () => {
    let state = INITIAL_CONTEXT_STATE;
    expect(state).toBe('active');
    expect(is3DActive(state)).toBe(true);
    expect(canGoBackTo3D(state)).toBe(false);

    state = reduceContextLoss(state, 'LOST');
    expect(state).toBe('lost');

    state = reduceContextLoss(state, 'FALLBACK');
    expect(state).toBe('fallback');
    expect(is3DActive(state)).toBe(false);
    expect(canGoBackTo3D(state)).toBe(false);

    state = reduceContextLoss(state, 'RESTORED');
    expect(state).toBe('offered');
    expect(canGoBackTo3D(state)).toBe(true);

    state = reduceContextLoss(state, 'BACK_TO_3D');
    expect(state).toBe('active');
    expect(is3DActive(state)).toBe(true);
    expect(canGoBackTo3D(state)).toBe(false);
  });

  it('lets the user dismiss the restored offer and stay in 2d', () => {
    expect(reduceContextLoss('offered', 'DISMISS')).toBe('fallback');
  });
});

describe('reduceContextLoss invalid transitions', () => {
  it('ignores unexpected events instead of corrupting state', () => {
    // A restore that arrives while 3D is still on screen must not switch
    // anything; the view only changes on loss or an explicit user tap.
    expect(reduceContextLoss('active', 'RESTORED')).toBe('active');
    expect(reduceContextLoss('active', 'BACK_TO_3D')).toBe('active');
    expect(reduceContextLoss('active', 'FALLBACK')).toBe('active');
    expect(reduceContextLoss('active', 'DISMISS')).toBe('active');

    // Duplicate lost signals while already lost stay lost.
    expect(reduceContextLoss('lost', 'LOST')).toBe('lost');
    expect(reduceContextLoss('lost', 'RESTORED')).toBe('lost');
    expect(reduceContextLoss('lost', 'BACK_TO_3D')).toBe('lost');

    // In 2D fallback only a restore advances the machine.
    expect(reduceContextLoss('fallback', 'LOST')).toBe('fallback');
    expect(reduceContextLoss('fallback', 'BACK_TO_3D')).toBe('fallback');
    expect(reduceContextLoss('fallback', 'DISMISS')).toBe('fallback');

    // Once offered, only the user accepts (or dismisses); a second restore
    // or a late duplicate loss must not move the machine.
    expect(reduceContextLoss('offered', 'LOST')).toBe('offered');
    expect(reduceContextLoss('offered', 'RESTORED')).toBe('offered');
    expect(reduceContextLoss('offered', 'FALLBACK')).toBe('offered');
  });

  it('offers Back to 3D only in the offered state', () => {
    for (const state of STATES) {
      expect(canGoBackTo3D(state)).toBe(state === 'offered');
    }
  });

  it('reports 3D active only in the initial active state', () => {
    for (const state of STATES) {
      expect(is3DActive(state)).toBe(state === 'active');
    }
  });
});
