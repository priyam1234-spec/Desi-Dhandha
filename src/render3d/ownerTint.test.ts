import { describe, expect, it } from 'vitest';
import type { GameState, Player } from '../engine/types.ts';
import { tileIndexToPosition } from './layout.ts';
import {
  MORTGAGED_DIM_FACTOR,
  OWNER_PLATE_INSET,
  OWNER_TINT_OPACITY,
  dimColor,
  ownerTintChanged,
  ownerTintPlates,
  ownerTintSignature,
} from './ownerTint.ts';

const player = (id: string, color: string): Player =>
  ({ id, name: id, tokenId: 'car', color, cash: 0, position: 0, inJail: false, jailTurns: 0, jailCards: [], bankrupt: false, interestDebt: 0 }) as unknown as Player;

type Props = GameState['props'];
const emptyProps = (): Props =>
  Array.from({ length: 40 }, () => ({ ownerId: null, mortgaged: false, buildings: 0 })) as Props;

function stateWith(owned: Record<number, { ownerId: string; mortgaged?: boolean }>): Pick<GameState, 'props' | 'players'> {
  const props = emptyProps();
  for (const [id, v] of Object.entries(owned)) {
    props[Number(id)] = { ownerId: v.ownerId, mortgaged: v.mortgaged ?? false, buildings: 0 };
  }
  return {
    props,
    players: [player('a', '#f2c14e'), player('b', '#4ade80'), player('c', '#60a5fa')],
  };
}

describe('ownerTintPlates', () => {
  it('tints owned tiles in their owner colour at the shared opacity', () => {
    const plates = ownerTintPlates(stateWith({ 1: { ownerId: 'a' }, 5: { ownerId: 'b' } }), true);
    expect(plates.map((p) => p.tileId)).toEqual([1, 5]);
    expect(plates[0]).toMatchObject({ ownerId: 'a', color: '#f2c14e', mortgaged: false, dimFactor: 1 });
    expect(plates[1]).toMatchObject({ ownerId: 'b', color: '#4ade80' });
    expect(OWNER_TINT_OPACITY).toBeGreaterThanOrEqual(0.25);
    expect(OWNER_TINT_OPACITY).toBeLessThanOrEqual(0.35);
    for (const p of plates) expect(p.opacity).toBe(OWNER_TINT_OPACITY);
  });

  it('returns nothing when the toggle is off or nothing is owned', () => {
    expect(ownerTintPlates(stateWith({ 1: { ownerId: 'a' } }), false)).toEqual([]);
    expect(ownerTintPlates(stateWith({}), true)).toEqual([]);
  });

  it('only plates ownable tiles, even if props claim a corner owner', () => {
    const plates = ownerTintPlates(
      stateWith({ 0: { ownerId: 'a' }, 7: { ownerId: 'a' }, 39: { ownerId: 'c' } }),
      true,
    );
    expect(plates.map((p) => p.tileId)).toEqual([39]);
  });

  it('dims mortgaged tiles (lock stays in the texture beneath)', () => {
    const plates = ownerTintPlates(stateWith({ 39: { ownerId: 'a', mortgaged: true } }), true);
    expect(plates).toHaveLength(1);
    expect(plates[0]).toMatchObject({ mortgaged: true, dimFactor: MORTGAGED_DIM_FACTOR });
    expect(plates[0].color).toBe(dimColor('#f2c14e', MORTGAGED_DIM_FACTOR));
    expect(plates[0].color).not.toBe('#f2c14e');
  });

  it('skips tiles whose owner is not in the player list', () => {
    expect(ownerTintPlates(stateWith({ 1: { ownerId: 'ghost' } }), true)).toEqual([]);
  });

  it('places each plate inside its tile rect (inset on every side)', () => {
    const plates = ownerTintPlates(stateWith({ 1: { ownerId: 'a' }, 11: { ownerId: 'b' }, 39: { ownerId: 'c' } }), true);
    expect(plates).toHaveLength(3);
    for (const p of plates) {
      const laid = tileIndexToPosition(p.tileId);
      expect(p.x).toBe(laid.x);
      expect(p.z).toBe(laid.z);
      expect(p.width).toBeCloseTo(laid.width - OWNER_PLATE_INSET);
      expect(p.depth).toBeCloseTo(laid.depth - OWNER_PLATE_INSET);
      expect(Math.abs(p.x - laid.x) + p.width / 2).toBeLessThanOrEqual(laid.width / 2);
      expect(Math.abs(p.z - laid.z) + p.depth / 2).toBeLessThanOrEqual(laid.depth / 2);
    }
  });
});

describe('dimColor', () => {
  it('scales each channel and clamps the factor', () => {
    expect(dimColor('#f2c14e', 1)).toBe('#f2c14e');
    expect(dimColor('#f2c14e', 0)).toBe('#000000');
    expect(dimColor('#f2c14e', 0.55)).toBe('#856a2b');
    expect(dimColor('#f2c14e', 2)).toBe('#f2c14e');
  });

  it('passes invalid hex through unchanged', () => {
    expect(dimColor('gold', 0.5)).toBe('gold');
    expect(dimColor('#abc', 0.5)).toBe('#abc');
  });
});

describe('ownerTint diff', () => {
  const sig = (owned: Record<number, { ownerId: string; mortgaged?: boolean }>, enabled = true) =>
    ownerTintSignature(ownerTintPlates(stateWith(owned), enabled));

  it('is stable when the plate set is unchanged', () => {
    const a = sig({ 1: { ownerId: 'a' } });
    expect(ownerTintChanged(a, sig({ 1: { ownerId: 'a' } }))).toBe(false);
    expect(ownerTintChanged(a, a)).toBe(false);
  });

  it('changes on ownership, mortgage, and toggle changes', () => {
    const base = sig({ 1: { ownerId: 'a' } });
    expect(ownerTintChanged(base, sig({ 1: { ownerId: 'b' } }))).toBe(true);
    expect(ownerTintChanged(base, sig({ 1: { ownerId: 'a', mortgaged: true } }))).toBe(true);
    expect(ownerTintChanged(base, sig({ 1: { ownerId: 'a' }, 3: { ownerId: 'a' } }))).toBe(true);
    expect(ownerTintChanged(base, sig({ 1: { ownerId: 'a' } }, false))).toBe(true);
  });
});
