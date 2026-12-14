import { describe, expect, it } from 'vitest';
import {
  BOARD_UNITS,
  TOKEN_FOOTPRINT_RADIUS,
  tileIdAtPoint,
  tileIndexToPosition,
  tokenSlotOffset,
  tokenSlotPosition,
} from './layout.ts';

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

describe('tokenSlotOffset (outer-edge token grid)', () => {
  const R = TOKEN_FOOTPRINT_RADIUS;
  // One representative regular tile per side + every corner.
  const CASES: { tile: number; side: string }[] = [
    { tile: 6, side: 'bottom' },
    { tile: 11, side: 'left' },
    { tile: 24, side: 'top' },
    { tile: 34, side: 'right' },
    { tile: 0, side: 'corner BR' },
    { tile: 10, side: 'corner BL' },
    { tile: 20, side: 'corner TL' },
    { tile: 30, side: 'corner TR' },
  ];

  for (const { tile, side } of CASES) {
    it(`tile ${tile} (${side}): slots for 1..6 tokens stay inside, never overlap, on the outer side`, () => {
      const pos = tileIndexToPosition(tile);
      for (let count = 1; count <= 6; count++) {
        const pts = Array.from({ length: count }, (_, slot) => tokenSlotOffset(tile, slot, count));
        for (const o of pts) {
          // Footprint fully inside the tile.
          expect(Math.abs(o.dx) + R, `tile ${tile} count ${count} dx`).toBeLessThanOrEqual(pos.width / 2 + 1e-9);
          expect(Math.abs(o.dz) + R, `tile ${tile} count ${count} dz`).toBeLessThanOrEqual(pos.depth / 2 + 1e-9);
        }
        // No two footprints overlap.
        for (let a = 0; a < pts.length; a++) {
          for (let b = a + 1; b < pts.length; b++) {
            const d = Math.hypot(pts[a].dx - pts[b].dx, pts[a].dz - pts[b].dz);
            expect(d, `tile ${tile} count ${count} slots ${a}/${b}`).toBeGreaterThanOrEqual(2 * R - 1e-9);
          }
        }
      }
    });
  }

  it('bottom row: outer row sits toward the bottom edge, later rows step inward', () => {
    const row0 = [tokenSlotOffset(6, 0, 6), tokenSlotOffset(6, 1, 6)];
    for (const o of row0) expect(o.dz).toBeGreaterThan(0.4);
    expect(tokenSlotOffset(6, 2, 6).dz).toBeLessThan(row0[0].dz);
    expect(tokenSlotOffset(6, 4, 6).dz).toBeLessThan(tokenSlotOffset(6, 2, 6).dz);
    // Two columns along the edge.
    expect(row0[0].dx).toBeLessThan(0);
    expect(row0[1].dx).toBeGreaterThan(0);
    // A lone token is centred on the outer edge.
    expect(tokenSlotOffset(6, 0, 1)).toEqual({ dx: 0, dz: tokenSlotOffset(6, 0, 6).dz });
  });

  it('top row: outer row sits toward the top edge', () => {
    expect(tokenSlotOffset(24, 0, 4).dz).toBeLessThan(-0.4);
    expect(tokenSlotOffset(24, 2, 4).dz).toBeGreaterThan(tokenSlotOffset(24, 0, 4).dz);
  });

  it('left column: outer row sits toward the left edge', () => {
    expect(tokenSlotOffset(11, 0, 4).dx).toBeLessThan(-0.4);
    expect(tokenSlotOffset(11, 2, 4).dx).toBeGreaterThan(tokenSlotOffset(11, 0, 4).dx);
    // Columns run along the edge (z axis) here.
    expect(tokenSlotOffset(11, 0, 4).dz).toBeLessThan(0);
    expect(tokenSlotOffset(11, 1, 4).dz).toBeGreaterThan(0);
  });

  it('right column: outer row sits toward the right edge', () => {
    expect(tokenSlotOffset(34, 0, 4).dx).toBeGreaterThan(0.4);
    expect(tokenSlotOffset(34, 2, 4).dx).toBeLessThan(tokenSlotOffset(34, 0, 4).dx);
  });

  it('corners anchor toward the outer corner and step inward', () => {
    for (const tile of [0, 10, 20, 30]) {
      const pos = tileIndexToPosition(tile);
      const o = tokenSlotOffset(tile, 0, 6);
      expect(Math.sign(o.dx)).toBe(Math.sign(pos.x));
      expect(Math.sign(o.dz)).toBe(Math.sign(pos.z));
      expect(Math.abs(o.dx)).toBeGreaterThan(0.4);
      expect(Math.abs(o.dz)).toBeGreaterThan(0.4);
    }
    // Slot 1 steps inward along x only; slot 2 along z only.
    const c = tokenSlotOffset(0, 0, 6);
    expect(tokenSlotOffset(0, 1, 6)).toEqual({ dx: expect.closeTo(c.dx - (2 * R + 0.04)), dz: c.dz });
    expect(tokenSlotOffset(0, 2, 6)).toEqual({ dx: c.dx, dz: expect.closeTo(c.dz - (2 * R + 0.04)) });
  });

  it('tokenSlotPosition is tile centre + offset', () => {
    const pos = tileIndexToPosition(34);
    const o = tokenSlotOffset(34, 3, 5);
    expect(tokenSlotPosition(34, 3, 5)).toEqual({ x: pos.x + o.dx, z: pos.z + o.dz });
  });
});
