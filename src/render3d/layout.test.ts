import { describe, expect, it } from 'vitest';
import { BOARD_UNITS, tileIdAtPoint, tileIndexToPosition } from './layout.ts';

describe('tileIndexToPosition corners (larger 1.5 x 1.5 tiles)', () => {
  it('0 GO is bottom-right', () => {
    expect(tileIndexToPosition(0)).toEqual({ x: 5.25, z: 5.25, width: 1.5, depth: 1.5 });
  });
  it('10 Jail is bottom-left', () => {
    expect(tileIndexToPosition(10)).toEqual({ x: -5.25, z: 5.25, width: 1.5, depth: 1.5 });
  });
  it('20 Free Parking is top-left', () => {
    expect(tileIndexToPosition(20)).toEqual({ x: -5.25, z: -5.25, width: 1.5, depth: 1.5 });
  });
  it('30 Go To Jail is top-right', () => {
    expect(tileIndexToPosition(30)).toEqual({ x: 5.25, z: -5.25, width: 1.5, depth: 1.5 });
  });
});

describe('tileIndexToPosition first/last tile of each side', () => {
  it('bottom side runs right-to-left: 1 then 9', () => {
    expect(tileIndexToPosition(1)).toEqual({ x: 4, z: 5.25, width: 1, depth: 1.5 });
    expect(tileIndexToPosition(9)).toEqual({ x: -4, z: 5.25, width: 1, depth: 1.5 });
  });
  it('left side runs bottom-to-top: 11 then 19', () => {
    expect(tileIndexToPosition(11)).toEqual({ x: -5.25, z: 4, width: 1.5, depth: 1 });
    expect(tileIndexToPosition(19)).toEqual({ x: -5.25, z: -4, width: 1.5, depth: 1 });
  });
  it('top side runs left-to-right: 21 then 29', () => {
    expect(tileIndexToPosition(21)).toEqual({ x: -4, z: -5.25, width: 1, depth: 1.5 });
    expect(tileIndexToPosition(29)).toEqual({ x: 4, z: -5.25, width: 1, depth: 1.5 });
  });
  it('right side runs top-to-bottom: 31 then 39', () => {
    expect(tileIndexToPosition(31)).toEqual({ x: 5.25, z: -4, width: 1.5, depth: 1 });
    expect(tileIndexToPosition(39)).toEqual({ x: 5.25, z: 4, width: 1.5, depth: 1 });
  });
});

describe('tileIndexToPosition whole board', () => {
  it('all 40 centers are unique', () => {
    const centers = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const p = tileIndexToPosition(i);
      centers.add(`${p.x},${p.z}`);
    }
    expect(centers.size).toBe(40);
  });

  it('no two tiles overlap (touching edges allowed) and all fit inside the 12-unit board', () => {
    const rects = Array.from({ length: 40 }, (_, i) => {
      const p = tileIndexToPosition(i);
      return { i, x0: p.x - p.width / 2, x1: p.x + p.width / 2, z0: p.z - p.depth / 2, z1: p.z + p.depth / 2 };
    });
    for (const r of rects) {
      expect(r.x0).toBeGreaterThanOrEqual(-BOARD_UNITS / 2);
      expect(r.x1).toBeLessThanOrEqual(BOARD_UNITS / 2);
      expect(r.z0).toBeGreaterThanOrEqual(-BOARD_UNITS / 2);
      expect(r.z1).toBeLessThanOrEqual(BOARD_UNITS / 2);
    }
    for (let a = 0; a < rects.length; a++) {
      for (let b = a + 1; b < rects.length; b++) {
        const A = rects[a];
        const B = rects[b];
        const overlapX = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0);
        const overlapZ = Math.min(A.z1, B.z1) - Math.max(A.z0, B.z0);
        expect(overlapX > 0 && overlapZ > 0).toBe(false);
      }
    }
  });

  it('consecutive tiles are adjacent along the path (no gaps)', () => {
    for (let i = 0; i < 39; i++) {
      const a = tileIndexToPosition(i);
      const b = tileIndexToPosition(i + 1);
      const dx = Math.abs(a.x - b.x);
      const dz = Math.abs(a.z - b.z);
      // Moving along one axis only, by half of each tile's size on that axis.
      const alongX = dz === 0 && Math.abs(dx - (a.width + b.width) / 2) < 1e-9;
      const alongZ = dx === 0 && Math.abs(dz - (a.depth + b.depth) / 2) < 1e-9;
      expect(alongX || alongZ).toBe(true);
    }
  });

  it('rejects out-of-range indices', () => {
    expect(() => tileIndexToPosition(-1)).toThrow(RangeError);
    expect(() => tileIndexToPosition(40)).toThrow(RangeError);
    expect(() => tileIndexToPosition(1.5)).toThrow(RangeError);
  });
});

describe('tileIdAtPoint (3D picking)', () => {
  it('finds every tile at its own centre', () => {
    for (let id = 0; id < 40; id++) {
      const p = tileIndexToPosition(id);
      expect(tileIdAtPoint(p.x, p.z)).toBe(id);
    }
  });

  it('returns null over the centre felt and off the board', () => {
    expect(tileIdAtPoint(0, 0)).toBeNull();
    expect(tileIdAtPoint(2, -2)).toBeNull();
    expect(tileIdAtPoint(6.5, 0)).toBeNull();
    expect(tileIdAtPoint(0, 7)).toBeNull();
  });

  it('tolerates the hairline gaps between tile boxes', () => {
    const a = tileIndexToPosition(1);
    const b = tileIndexToPosition(2);
    const gapX = (a.x + b.x) / 2;
    expect(tileIdAtPoint(gapX, a.z)).not.toBeNull();
  });
});
