import { BOARD_TILES, isOwnable } from '../data/boardData.ts';
import type { GameState } from '../engine/types.ts';
import { sideFor, tileIndexToPosition } from './layout.ts';

/**
 * Pure placement + animation-diff logic for 3D buildings. DOM/WebGL-free so
 * slot geometry (never over the text zone or token lane) and the
 * add/upgrade/downgrade/remove event diff are unit-testable without WebGL.
 * Board3D feeds the placements into two InstancedMeshes (houses, hotels).
 *
 * Placement (settled state): houses/hotels stand centred on the tile's
 * colour BAND (18% of the across size at the inner edge); the mortgage lock
 * badge sits in the reserved strip beside the band. The band is far enough
 * from the name/price text zone that even the buildings' projected height
 * at the fixed 65° camera elevation (which shifts the visible top toward
 * the far side — into the price row on top-row tiles) stays clear of the
 * text on every side. The previous layout stood buildings in the strip
 * beside the band; on the top row their roofs projected onto the price
 * glyphs. Footprint/height constants below mirror the Board3D geometries
 * so tests can assert the settled clearance in pure code.
 */

export interface BuildingPlacement {
  tileId: number;
  /** House index on the tile (0..3); 0 for the single hotel. */
  index: number;
  /** World XZ of the building centre (tile centre + slot offset). */
  x: number;
  z: number;
  /** Y rotation so the building length/front align with the tile side. */
  rotationY: number;
}

export interface LockBadgePlacement {
  tileId: number;
  x: number;
  z: number;
  rotationY: number;
}

/** Colour band fraction of the across size (mirrors the texture/lane math). */
const BAND_FRACTION = 0.18;
/** Reserved lock-badge strip fraction beside the band (mirrors tileTextZoneRectWithStrips). */
const STRIP_FRACTION = 0.16;
/** Centre-to-centre spacing of houses along the tile edge (board units). */
export const HOUSE_SPACING = 0.24;
/** Lock badge centre distance from the tile trailing edge along the band. */
export const LOCK_BADGE_INSET = 0.15;

/**
 * Settled footprint half-extents (board units) of the Board3D meshes,
 * along/across the tile edge, plus total mesh height. House: box
 * 0.19×0.12 (along×across) under a pitched roof 0.21 wide × 0.144 deep,
 * apex at y=0.195. Hotel: plates 0.52×0.155, top at y≈0.261. Lock badge:
 * disc radius 0.075.
 */
export const HOUSE_FOOTPRINT = { alongHalf: 0.105, acrossHalf: 0.072, height: 0.195 } as const;
export const HOTEL_FOOTPRINT = { alongHalf: 0.26, acrossHalf: 0.0775, height: 0.261 } as const;
export const LOCK_FOOTPRINT_RADIUS = 0.075;

export const HOUSE_DROP_MS = 350;
export const HOUSE_SHRINK_MS = 200;
/** Houses shrink / hotel shrinks phase before the replacement appears. */
export const UPGRADE_SWAP_MS = 150;
export const STAGGER_MS = 60;
export const STAGGER_CAP_MS = 360;
/** Drop-in start height above the tile surface (board units). */
export const BUILDING_DROP_HEIGHT = 0.6;
/** More changed tiles than this in one diff is a snapshot (rejoin), not animation. */
export const SNAPSHOT_JUMP_TILE_THRESHOLD = 9;

interface SideGeometry {
  alongX: boolean;
  edgeLen: number;
  acrossSize: number;
  /** Sign toward the board centre on the across axis. */
  innerSign: 1 | -1;
  rotationY: number;
}

function sideGeometry(tileId: number): SideGeometry {
  const pos = tileIndexToPosition(tileId);
  const side = sideFor(tileId);
  const alongX = side === 'bottom' || side === 'top';
  return {
    alongX,
    edgeLen: alongX ? pos.width : pos.depth,
    acrossSize: alongX ? pos.depth : pos.width,
    innerSign: side === 'bottom' ? -1 : side === 'top' ? 1 : side === 'left' ? 1 : -1,
    rotationY: side === 'bottom' ? Math.PI : side === 'top' ? 0 : side === 'left' ? Math.PI / 2 : -Math.PI / 2,
  };
}

/** World position for an (along, across) tile-local offset on `tileId`. */
function offsetToWorld(tileId: number, along: number, across: number): { x: number; z: number } {
  const pos = tileIndexToPosition(tileId);
  const g = sideGeometry(tileId);
  return g.alongX
    ? { x: pos.x + along, z: pos.z + across }
    : { x: pos.x + across, z: pos.z + along };
}

/** Across-offset of the colour-band centre (where buildings stand). */
export function buildingBandAcross(tileId: number): number {
  const g = sideGeometry(tileId);
  return g.innerSign * (g.acrossSize / 2 - (BAND_FRACTION / 2) * g.acrossSize);
}

/** Across-offset of the reserved lock strip centre beside the band (where lock badges sit). */
export function lockStripAcross(tileId: number): number {
  const g = sideGeometry(tileId);
  const fromInnerEdge = BAND_FRACTION + STRIP_FRACTION / 2;
  return g.innerSign * (g.acrossSize / 2 - fromInnerEdge * g.acrossSize);
}

/** Slot offsets along the tile edge for `count` houses (1..4), centred. */
export function houseSlotOffsets(count: number): number[] {
  const n = Math.max(0, Math.min(4, Math.floor(count)));
  return Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * HOUSE_SPACING);
}

export interface BuildingPlacements {
  houses: BuildingPlacement[];
  hotels: BuildingPlacement[];
  locks: LockBadgePlacement[];
}

/**
 * Settled 3D placements for every built/mortgaged tile: up to 4 houses in a
 * row centred on the colour band, or one centred hotel on the band; lock
 * badges in the reserved strip beside the band. The text zone already
 * excludes band + strip (tileTextZoneRectWithStrips), so every footprint —
 * including the top projected at the fixed camera elevation — stays clear
 * of the name, price, lock badge, token lane and neighbouring buildings
 * on all four sides (asserted in buildings.test.ts).
 */
export function buildingPlacements(props: GameState['props']): BuildingPlacements {
  const houses: BuildingPlacement[] = [];
  const hotels: BuildingPlacement[] = [];
  const locks: LockBadgePlacement[] = [];
  for (const tile of BOARD_TILES) {
    const ps = props[tile.id];
    if (!ps) continue;
    const g = sideGeometry(tile.id);
    const bandAcross = buildingBandAcross(tile.id);
    const buildings = Math.max(0, Math.min(5, ps.buildings));
    if (tile.type === 'PROPERTY') {
      if (buildings === 5) {
        const w = offsetToWorld(tile.id, 0, bandAcross);
        hotels.push({ tileId: tile.id, index: 0, x: w.x, z: w.z, rotationY: g.rotationY });
      } else {
        houseSlotOffsets(buildings).forEach((along, index) => {
          const w = offsetToWorld(tile.id, along, bandAcross);
          houses.push({ tileId: tile.id, index, x: w.x, z: w.z, rotationY: g.rotationY });
        });
      }
    }
    if (ps.mortgaged && isOwnable(tile)) {
      const along = -g.edgeLen / 2 + LOCK_BADGE_INSET;
      const w = offsetToWorld(tile.id, along, lockStripAcross(tile.id));
      locks.push({ tileId: tile.id, x: w.x, z: w.z, rotationY: g.rotationY });
    }
  }
  return { houses, hotels, locks };
}

/** Signature of everything building/lock instances depend on (effect key). */
export function buildingSignature(props: GameState['props']): string {
  let sig = '';
  for (const tile of BOARD_TILES) {
    const ps = props[tile.id];
    if (ps && (ps.buildings > 0 || ps.mortgaged)) sig += `${tile.id}:${ps.buildings}:${ps.mortgaged ? 1 : 0};`;
  }
  return sig;
}

export type BuildingAnimKind = 'house-drop' | 'house-shrink' | 'hotel-drop' | 'hotel-shrink';

export interface BuildingAnimEvent {
  tileId: number;
  kind: BuildingAnimKind;
  /** House index for house events; undefined for hotel events. */
  houseIndex?: number;
  /** Delay from batch start (stagger, capped, plus the upgrade swap phase). */
  delayMs: number;
}

type BuildingsLike =
  | ReadonlyArray<{ buildings: number } | undefined>
  | Readonly<Record<number, { buildings: number } | undefined>>;

function clampBuildings(n: number | undefined): number {
  return Math.max(0, Math.min(5, Math.floor(n ?? 0)));
}

/**
 * Diff two building states into animation events ordered by tile, then by
 * phase. Pure additions drop in, removals shrink away, 4-houses→hotel
 * shrinks the houses then drops the hotel, and hotel→houses shrinks the
 * hotel then drops the houses. A diff touching more tiles than
 * SNAPSHOT_JUMP_TILE_THRESHOLD is a rejoin/snapshot, not an animation.
 */
export function diffBuildingEvents(prev: BuildingsLike, next: BuildingsLike): BuildingAnimEvent[] {
  const changed: number[] = [];
  for (let tileId = 0; tileId < 40; tileId++) {
    if (clampBuildings(prev[tileId]?.buildings) !== clampBuildings(next[tileId]?.buildings)) changed.push(tileId);
  }
  if (changed.length === 0 || changed.length > SNAPSHOT_JUMP_TILE_THRESHOLD) return [];

  const events: Array<Omit<BuildingAnimEvent, 'delayMs'> & { phase: number }> = [];
  for (const tileId of changed) {
    const p = clampBuildings(prev[tileId]?.buildings);
    const n = clampBuildings(next[tileId]?.buildings);
    if (p === n) continue;
    if (n === 5 && p < 5) {
      for (let i = 0; i < p; i++) events.push({ tileId, kind: 'house-shrink', houseIndex: i, phase: 0 });
      events.push({ tileId, kind: 'hotel-drop', phase: 1 });
    } else if (p === 5 && n < 5) {
      events.push({ tileId, kind: 'hotel-shrink', phase: 0 });
      for (let i = 0; i < n; i++) events.push({ tileId, kind: 'house-drop', houseIndex: i, phase: 1 });
    } else if (n > p) {
      for (let i = p; i < n; i++) events.push({ tileId, kind: 'house-drop', houseIndex: i, phase: 0 });
    } else {
      for (let i = n; i < p; i++) events.push({ tileId, kind: 'house-shrink', houseIndex: i, phase: 0 });
    }
  }
  return events.map((e, seq) => ({
    tileId: e.tileId,
    kind: e.kind,
    houseIndex: e.houseIndex,
    delayMs: Math.min(seq * STAGGER_MS, STAGGER_CAP_MS) + (e.phase === 1 ? UPGRADE_SWAP_MS : 0),
  }));
}
