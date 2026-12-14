import { describe, expect, it } from 'vitest';
import {
  BOARD_UNITS,
  TOKEN_FOOTPRINT_RADIUS,
  TOKEN_LANE_FRACTION,
  TOKEN_LANE_GAP,
  rotatedSideTextLayout,
  tileIdAtPoint,
  tileIndexToPosition,
  tileTextZoneRect,
  tileTextZoneRectWithStrips,
  tokenLaneRect,
  tokenRadiusForCount,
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

describe('tokenSlotOffset (token lane)', () => {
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
    it(`tile ${tile} (${side}): footprints for 1..6 tokens stay inside the lane and never overlap`, () => {
      const lane = tokenLaneRect(tile);
      for (let count = 1; count <= 6; count++) {
        const r = tokenRadiusForCount(count);
        const pts = Array.from({ length: count }, (_, slot) => tokenSlotOffset(tile, slot, count));
        for (const o of pts) {
          expect(o.dx - r, `tile ${tile} count ${count} lane minDx`).toBeGreaterThanOrEqual(lane.minDx - 1e-9);
          expect(o.dx + r, `tile ${tile} count ${count} lane maxDx`).toBeLessThanOrEqual(lane.maxDx + 1e-9);
          expect(o.dz - r, `tile ${tile} count ${count} lane minDz`).toBeGreaterThanOrEqual(lane.minDz - 1e-9);
          expect(o.dz + r, `tile ${tile} count ${count} lane maxDz`).toBeLessThanOrEqual(lane.maxDz + 1e-9);
        }
        for (let a = 0; a < pts.length; a++) {
          for (let b = a + 1; b < pts.length; b++) {
            const d = Math.hypot(pts[a].dx - pts[b].dx, pts[a].dz - pts[b].dz);
            expect(d, `tile ${tile} count ${count} slots ${a}/${b}`).toBeGreaterThanOrEqual(2 * r - 1e-9);
          }
        }
      }
    });

    it(`tile ${tile} (${side}): lane never intersects the text zone`, () => {
      const lane = tokenLaneRect(tile);
      const text = tileTextZoneRect(tile);
      const overlapX = Math.min(lane.maxDx, text.maxDx) - Math.max(lane.minDx, text.minDx);
      const overlapZ = Math.min(lane.maxDz, text.maxDz) - Math.max(lane.minDz, text.minDz);
      expect(overlapX > 0 && overlapZ > 0).toBe(false);
      // Separated by exactly the lane gap on the across axis.
      const gap =
        lane.minDz >= text.maxDz
          ? lane.minDz - text.maxDz
          : lane.minDx >= text.maxDx
            ? lane.minDx - text.maxDx
            : text.minDz - lane.maxDz >= 0
              ? text.minDz - lane.maxDz
              : text.minDx - lane.maxDx;
      expect(gap).toBeCloseTo(TOKEN_LANE_GAP, 9);
    });
  }

  it('pawn radius scales down as tokens-per-tile grows', () => {
    expect(tokenRadiusForCount(1)).toBe(TOKEN_FOOTPRINT_RADIUS);
    expect(tokenRadiusForCount(2)).toBe(TOKEN_FOOTPRINT_RADIUS);
    expect(tokenRadiusForCount(3)).toBeCloseTo(TOKEN_FOOTPRINT_RADIUS * 0.92);
    expect(tokenRadiusForCount(4)).toBeCloseTo(TOKEN_FOOTPRINT_RADIUS * 0.62);
    expect(tokenRadiusForCount(6)).toBeCloseTo(TOKEN_FOOTPRINT_RADIUS * 0.62);
  });

  it('a single token centres in the lane', () => {
    // Bottom tile 6: lane dz centre = 0.75 - 0.45/2 = 0.525, dx centred.
    expect(tokenSlotOffset(6, 0, 1)).toEqual({ dx: 0, dz: 0.525 });
    expect(tokenSlotOffset(24, 0, 1)).toEqual({ dx: 0, dz: -0.525 });
    expect(tokenSlotOffset(11, 0, 1)).toEqual({ dx: -0.525, dz: 0 });
    expect(tokenSlotOffset(34, 0, 1)).toEqual({ dx: 0.525, dz: 0 });
  });

  it('1-3 tokens form one row in the lane; 4-6 form two rows (outer first)', () => {
    // Bottom: 3 across centred in the lane.
    const three = [0, 1, 2].map((s) => tokenSlotOffset(6, s, 3));
    for (const o of three) expect(o.dz).toBeCloseTo(0.525);
    expect(three[0].dx).toBeLessThan(0);
    expect(three[1].dx).toBe(0);
    expect(three[2].dx).toBeGreaterThan(0);
    // Six: slots 0-2 outer row (larger dz), slots 3-5 inner row, all in lane.
    const six = [0, 1, 2, 3, 4, 5].map((s) => tokenSlotOffset(6, s, 6));
    expect(six[0].dz).toBeGreaterThan(six[3].dz);
    expect(six[3].dz).toBeGreaterThan(0.3); // inner row still inside lane (>= 0.3)
    // Four: balanced 2+2.
    const four = [0, 1, 2, 3].map((s) => tokenSlotOffset(6, s, 4));
    expect(four[0].dz).toBe(four[1].dz);
    expect(four[2].dz).toBe(four[3].dz);
    expect(four[0].dz).toBeGreaterThan(four[2].dz);
  });

  it('top/left/right rows sit on their outer side', () => {
    expect(tokenSlotOffset(24, 0, 6).dz).toBeLessThan(-0.5); // top outer row
    expect(tokenSlotOffset(24, 3, 6).dz).toBeGreaterThan(tokenSlotOffset(24, 0, 6).dz);
    expect(tokenSlotOffset(11, 0, 6).dx).toBeLessThan(-0.5); // left outer row
    expect(tokenSlotOffset(11, 3, 6).dx).toBeGreaterThan(tokenSlotOffset(11, 0, 6).dx);
    expect(tokenSlotOffset(34, 0, 6).dx).toBeGreaterThan(0.5); // right outer row
    expect(tokenSlotOffset(34, 3, 6).dx).toBeLessThan(tokenSlotOffset(34, 0, 6).dx);
  });

  it('corners use the lane strip on their side (sideFor)', () => {
    expect(tokenSlotOffset(0, 0, 1).dz).toBeGreaterThan(0); // bottom-right corner faces +z
    expect(tokenSlotOffset(10, 0, 1).dz).toBeGreaterThan(0); // bottom-left corner faces +z
    expect(tokenSlotOffset(30, 0, 1).dz).toBeLessThan(0); // top-right corner faces -z
    // 20 is the left side's starting corner (sideFor), so its strip is the left edge.
    expect(tokenSlotOffset(20, 0, 1).dx).toBeLessThan(0);
    expect(tokenSlotOffset(20, 0, 1).dz).toBe(0);
  });

  it('tokenSlotPosition is tile centre + offset', () => {
    const pos = tileIndexToPosition(34);
    const o = tokenSlotOffset(34, 3, 5);
    expect(tokenSlotPosition(34, 3, 5)).toEqual({ x: pos.x + o.dx, z: pos.z + o.dz });
  });
});

describe('rotatedSideTextLayout (left/right tile text block)', () => {
  const LEFT = [11, 15, 19];
  const RIGHT = [31, 36, 39];

  it('left tiles rotate -90deg (bottom-to-top), right tiles +90deg (top-to-bottom)', () => {
    for (const tile of LEFT) {
      expect(rotatedSideTextLayout(tile, false, false, true)?.angle).toBeCloseTo(-Math.PI / 2);
    }
    for (const tile of RIGHT) {
      expect(rotatedSideTextLayout(tile, false, false, true)?.angle).toBeCloseTo(Math.PI / 2);
    }
  });

  it('returns null for bottom/top tiles and every corner', () => {
    for (const tile of [0, 6, 10, 20, 24, 30]) {
      expect(rotatedSideTextLayout(tile, false, true, true)).toBeNull();
    }
  });

  for (const tile of [...LEFT, ...RIGHT]) {
    it(`tile ${tile}: zone fits the rotated block and stays clear of the lane`, () => {
      for (const buildings of [false, true]) {
        for (const [icon, price] of [
          [false, true],
          [true, true],
          [true, false],
          [false, false],
        ] as const) {
          const layout = rotatedSideTextLayout(tile, buildings, icon, price);
          expect(layout).not.toBeNull();
          if (!layout) continue;
          // Zone is the texture zone and is disjoint from the token lane,
          // separated by at least TOKEN_LANE_GAP on the across (x) axis.
          expect(layout.zone).toEqual(tileTextZoneRectWithStrips(tile, buildings));
          const lane = tokenLaneRect(tile);
          const overlapX = Math.min(layout.zone.maxDx, lane.maxDx) - Math.max(layout.zone.minDx, lane.minDx);
          const overlapZ = Math.min(layout.zone.maxDz, lane.maxDz) - Math.max(layout.zone.minDz, lane.minDz);
          expect(overlapX > 0 && overlapZ > 0).toBe(false);
          const sep =
            tile < 20
              ? layout.zone.minDx - lane.maxDx // left: lane on -x side
              : lane.minDx - layout.zone.maxDx; // right: lane on +x side
          expect(sep).toBeGreaterThanOrEqual(TOKEN_LANE_GAP - 1e-9);
          // Rotated reading uses the zone's longer (z) span: lane+band clip
          // the across (x) span of these 1.5-wide tiles down below it.
          expect(layout.along).toBeGreaterThan(layout.across);
          // Stacked block (name cap + icon + price + gaps) fits across zone.
          const total =
            layout.maxNameBlock +
            layout.priceFont * 1.18 +
            layout.iconSize * 1.1 +
            layout.gapAfterName +
            layout.gapAfterIcon;
          expect(total).toBeLessThanOrEqual(layout.across * 0.96 + 1e-9);
          if (price) expect(layout.priceFont).toBeLessThanOrEqual(layout.across * 0.24 + 1e-9);
          if (icon) expect(layout.iconSize).toBeLessThanOrEqual(layout.across * 0.22 + 1e-9);
          // Lane fraction is untouched by the text rotation.
          expect(TOKEN_LANE_FRACTION).toBe(0.3);
        }
      }
    });
  }
});
