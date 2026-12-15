import { describe, expect, it } from 'vitest';
import { BOARD_TILES, getTile } from '../data/boardData.ts';
import { sideFor, tileIndexToPosition, tileTextZoneRectWithStrips, tokenLaneRect } from './layout.ts';
import {
  BUILDING_DROP_HEIGHT,
  HOUSE_DROP_MS,
  HOUSE_SHRINK_MS,
  SNAPSHOT_JUMP_TILE_THRESHOLD,
  STAGGER_CAP_MS,
  STAGGER_MS,
  UPGRADE_SWAP_MS,
  buildingPlacements,
  buildingSignature,
  colourBandAcross,
  diffBuildingEvents,
  houseSlotOffsets,
} from './buildings.ts';
import type { GameState } from '../engine/types.ts';

type Props = GameState['props'];

function propsWith(overrides: Record<number, Partial<{ buildings: number; mortgaged: boolean; ownerId: string | null }>>): Props {
  const props: Props = Array.from({ length: 40 }, () => ({ ownerId: null, mortgaged: false, buildings: 0 }));
  for (const [id, v] of Object.entries(overrides)) props[Number(id)] = { ...props[Number(id)], ...v };
  return props;
}

const rectContainsPoint = (r: { minDx: number; maxDx: number; minDz: number; maxDz: number }, dx: number, dz: number) =>
  dx >= r.minDx && dx <= r.maxDx && dz >= r.minDz && dz <= r.maxDz;

describe('houseSlotOffsets', () => {
  it('centres 0-4 houses with fixed spacing', () => {
    expect(houseSlotOffsets(0)).toEqual([]);
    expect(houseSlotOffsets(1)).toEqual([0]);
    expect(houseSlotOffsets(2)).toEqual([-0.12, 0.12]);
    expect(houseSlotOffsets(3)).toEqual([-0.24, 0, 0.24]);
    expect(houseSlotOffsets(4)).toEqual([-0.36, -0.12, 0.12, 0.36]);
    expect(houseSlotOffsets(9)).toHaveLength(4);
  });
});

describe('buildingPlacements', () => {
  it('produces no placements for empty properties, railways and utilities', () => {
    const { houses, hotels, locks } = buildingPlacements(propsWith({ 11: { buildings: 0 }, 5: { buildings: 3 }, 12: { buildings: 2 } }));
    // 11 Ludhiana has none; 5 is a railway (never built on); 12 is a utility.
    expect(houses.map((h) => h.tileId)).toEqual([]);
    expect(hotels).toEqual([]);
    expect(locks).toEqual([]);
  });

  it('places 1-4 houses and a centred hotel per property tile', () => {
    const { houses, hotels } = buildingPlacements(
      propsWith({ 1: { buildings: 2 }, 11: { buildings: 4 }, 21: { buildings: 5 }, 31: { buildings: 1 } }),
    );
    expect(houses).toHaveLength(7);
    expect(hotels).toHaveLength(1);
    expect(hotels[0].tileId).toBe(21);
    expect(houses.filter((h) => h.tileId === 11)).toHaveLength(4);
    // Hotel sits at the tile centre along the edge.
    const pos = tileIndexToPosition(21);
    expect(hotels[0].x).toBe(pos.x);
  });

  it('keeps every house/hotel clear of the text zone and token lane on all sides', () => {
    const overrides: Record<number, { buildings: number }> = {};
    for (const t of BOARD_TILES) if (t.type === 'PROPERTY') overrides[t.id] = { buildings: 4 };
    overrides[39] = { buildings: 5 };
    const { houses, hotels } = buildingPlacements(propsWith(overrides));
    const all = [...houses, ...hotels];
    expect(all.length).toBeGreaterThan(40);
    for (const p of all) {
      const pos = tileIndexToPosition(p.tileId);
      const dx = p.x - pos.x;
      const dz = p.z - pos.z;
      // Inside the tile footprint even with the house roof's 0.105 half-width.
      expect(Math.abs(dx)).toBeLessThanOrEqual(pos.width / 2 + 1e-9);
      expect(Math.abs(dz)).toBeLessThanOrEqual(pos.depth / 2 + 1e-9);
      // Disjoint from the text zone (with building strip reserved) and token lane.
      expect(rectContainsPoint(tileTextZoneRectWithStrips(p.tileId, true), dx, dz)).toBe(false);
      expect(rectContainsPoint(tokenLaneRect(p.tileId), dx, dz)).toBe(false);
    }
  });

  it('rotates buildings to face the board centre per side', () => {
    const { houses } = buildingPlacements(propsWith({ 1: { buildings: 1 }, 11: { buildings: 1 }, 21: { buildings: 1 }, 31: { buildings: 1 } }));
    const byTile = new Map(houses.map((h) => [h.tileId, h.rotationY]));
    expect(byTile.get(1)).toBe(Math.PI); // bottom: front toward -z
    expect(byTile.get(11)).toBe(Math.PI / 2); // left: front toward +x
    expect(byTile.get(21)).toBe(0); // top: front toward +z
    expect(byTile.get(31)).toBe(-Math.PI / 2); // right: front toward -x
    for (const p of houses) expect(sideFor(p.tileId)).toBeDefined();
  });

  it('places lock badges in the colour band, clear of house slots', () => {
    const { locks, houses } = buildingPlacements(
      propsWith({ 1: { buildings: 4, mortgaged: true }, 21: { mortgaged: true }, 5: { mortgaged: true } }),
    );
    expect(locks.map((l) => l.tileId).sort((a, b) => a - b)).toEqual([1, 5, 21]);
    for (const lock of locks) {
      const pos = tileIndexToPosition(lock.tileId);
      const dx = lock.x - pos.x;
      const dz = lock.z - pos.z;
      const across = sideFor(lock.tileId) === 'bottom' || sideFor(lock.tileId) === 'top' ? dz : dx;
      const band = colourBandAcross(lock.tileId);
      expect(Math.abs(across - band)).toBeLessThan(1e-9);
      // No house slot shares the badge centre.
      for (const h of houses.filter((x) => x.tileId === lock.tileId)) {
        expect(Math.hypot(h.x - lock.x, h.z - lock.z)).toBeGreaterThan(0.12);
      }
    }
  });

  it('clamps out-of-range building counts', () => {
    const { houses, hotels } = buildingPlacements(propsWith({ 1: { buildings: 9 } }));
    expect(houses).toHaveLength(0);
    expect(hotels).toHaveLength(1);
  });

  it('signature changes with buildings/mortgage only', () => {
    const a = buildingSignature(propsWith({ 11: { buildings: 2 } }));
    expect(a).toBe(buildingSignature(propsWith({ 11: { buildings: 2 } })));
    expect(a).not.toBe(buildingSignature(propsWith({ 11: { buildings: 3 } })));
    expect(a).not.toBe(buildingSignature(propsWith({ 11: { buildings: 2, mortgaged: true } })));
    expect(buildingSignature(propsWith({}))).toBe('');
  });
});

describe('diffBuildingEvents', () => {
  const at = (buildings: number) => ({ buildings });

  it('emits house-drop for additions', () => {
    expect(diffBuildingEvents([at(1)], [at(3)]).map((e) => [e.kind, e.houseIndex])).toEqual([
      ['house-drop', 1],
      ['house-drop', 2],
    ]);
    const ev = diffBuildingEvents([at(0)], [at(1)]);
    expect(ev).toHaveLength(1);
    expect(ev[0].delayMs).toBe(0);
  });

  it('emits house-shrink for removals', () => {
    expect(diffBuildingEvents([at(4)], [at(2)]).map((e) => [e.kind, e.houseIndex])).toEqual([
      ['house-shrink', 2],
      ['house-shrink', 3],
    ]);
  });

  it('upgrade: houses shrink first, hotel drops after the swap phase', () => {
    const ev = diffBuildingEvents([at(4)], [at(5)]);
    expect(ev.map((e) => e.kind)).toEqual(['house-shrink', 'house-shrink', 'house-shrink', 'house-shrink', 'hotel-drop']);
    expect(ev[4].delayMs).toBeGreaterThanOrEqual(UPGRADE_SWAP_MS);
    expect(ev[4].delayMs).toBe(4 * STAGGER_MS + UPGRADE_SWAP_MS);
  });

  it('downgrade: hotel shrinks, then houses drop in', () => {
    const ev = diffBuildingEvents([at(5)], [at(2)]);
    expect(ev.map((e) => e.kind)).toEqual(['hotel-shrink', 'house-drop', 'house-drop']);
    expect(ev[1].delayMs).toBeGreaterThanOrEqual(UPGRADE_SWAP_MS);
    expect(ev[2].delayMs).toBe(ev[1].delayMs + STAGGER_MS);
  });

  it('hotel sold to zero only shrinks the hotel', () => {
    expect(diffBuildingEvents([at(5)], [at(0)]).map((e) => e.kind)).toEqual(['hotel-shrink']);
  });

  it('no events when nothing changes (first render / mode switch settle)', () => {
    const props = [at(0), at(4), at(5)];
    expect(diffBuildingEvents(props, props)).toEqual([]);
    expect(diffBuildingEvents([], [])).toEqual([]);
  });

  it('staggers events by 60ms capped at 360ms', () => {
    // Exactly 9 changed tiles (at the snapshot threshold) with 2 drops each.
    const prev9 = Array.from({ length: 40 }, () => at(0));
    const next9 = Array.from({ length: 40 }, () => at(0));
    for (let i = 0; i < 9; i++) next9[i] = at(2);
    const ev = diffBuildingEvents(prev9, next9);
    expect(ev).toHaveLength(18);
    expect(ev[0].delayMs).toBe(0);
    expect(ev[1].delayMs).toBe(STAGGER_MS);
    expect(ev[17].delayMs).toBe(STAGGER_CAP_MS);
    for (const e of ev) expect(e.delayMs).toBeLessThanOrEqual(STAGGER_CAP_MS);
  });

  it('treats a many-tile jump as a snapshot (rejoin) with no animation', () => {
    const prev = Array.from({ length: 40 }, () => at(0));
    const next = Array.from({ length: 40 }, () => at(1));
    expect(SNAPSHOT_JUMP_TILE_THRESHOLD).toBe(9);
    expect(diffBuildingEvents(prev, next)).toEqual([]);
  });

  it('exposes the animation durations', () => {
    expect(HOUSE_DROP_MS).toBe(350);
    expect(HOUSE_SHRINK_MS).toBe(200);
    expect(BUILDING_DROP_HEIGHT).toBe(0.6);
    expect(UPGRADE_SWAP_MS).toBe(150);
  });

  it('only property tiles exist in the placement source data', () => {
    // Guard against fixture drift: getTile-based types used by placements.
    expect(getTile(39).type).toBe('PROPERTY');
    expect(getTile(5).type).toBe('RAILWAY');
  });
});
