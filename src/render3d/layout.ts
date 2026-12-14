/**
 * Pure board geometry for the 3D view. Mirrors GameBoard.cellFor exactly:
 * board is 12 units wide (9 regular tiles + 2 corners at 1.5 each per side),
 * XZ plane with Y up. Camera sits on +Z looking toward -Z, so the layout
 * matches the 2D board: 0 GO bottom-right, 1-9 bottom right-to-left,
 * 10 bottom-left, 11-19 up the left side, 20 top-left, 21-29 along the top
 * left-to-right, 30 top-right, 31-39 down the right side.
 */

export const BOARD_UNITS = 12;
export const CORNER_SIZE = 1.5;
export const REGULAR_SIZE = 1;

export interface TileLayout {
  /** Center on the XZ plane, in board units (range -5.25..5.25). */
  x: number;
  z: number;
  /** Size along X / Z: 1.5 for corners and for the side a tile sits on, else 1. */
  width: number;
  depth: number;
}

export type BoardSide = 'bottom' | 'left' | 'top' | 'right';

/** Which side of the board a tile belongs to (corners start their side's run). */
export function sideFor(index: number): BoardSide {
  if (index <= 10) return 'bottom';
  if (index <= 20) return 'left';
  if (index <= 30) return 'top';
  return 'right';
}

/** Grid cell (1..11) per tile — identical mapping to GameBoard.cellFor. */
function cellFor(index: number): { row: number; col: number } {
  if (index <= 10) return { row: 11, col: 11 - index };
  if (index <= 20) return { row: 21 - index, col: 1 };
  if (index <= 30) return { row: 1, col: index - 19 };
  return { row: index - 29, col: 11 };
}

function trackWidth(track: number): number {
  return track === 1 || track === 11 ? CORNER_SIZE : REGULAR_SIZE;
}

/** Center of grid track 1..11 in world units (-6..6), corners weighted 1.5. */
function trackCenter(track: number): number {
  const before = track === 1 ? 0 : CORNER_SIZE + (track - 2) * REGULAR_SIZE;
  return before + trackWidth(track) / 2 - BOARD_UNITS / 2;
}

/** Center position and size of tile `index` (0..39) on the XZ plane.
 * Throws on out-of-range indices (unlike getTile, layout does not wrap).
 */
export function tileIndexToPosition(index: number): TileLayout {
  if (!Number.isInteger(index) || index < 0 || index > 39) {
    throw new RangeError(`Tile index out of range: ${index}`);
  }
  const { row, col } = cellFor(index);
  return {
    x: trackCenter(col),
    z: trackCenter(row),
    width: trackWidth(col),
    depth: trackWidth(row),
  };
}

/**
 * Which tile contains the board-plane point (x, z), for 3D tap/hover
 * picking. Rects expand by `tolerance` (default 0.04 units) so taps that
 * land in the hairline gaps between raised tile boxes still register.
 * Returns null over the centre felt or off the board.
 */
export function tileIdAtPoint(x: number, z: number, tolerance = 0.04): number | null {
  for (let id = 0; id < 40; id++) {
    const p = tileIndexToPosition(id);
    if (Math.abs(x - p.x) <= p.width / 2 + tolerance && Math.abs(z - p.z) <= p.depth / 2 + tolerance) {
      return id;
    }
  }
  return null;
}

/**
 * Token footprint radius (board units) used for slot spacing. The 3D pawn's
 * base cylinder uses this radius (Board3D TOKEN_RADIUS), so slots computed
 * with it never overlap the mesh. Sized so two columns fit a 1-unit-wide
 * tile with margin and inward rows stay clear of the inner name lines as
 * long as possible.
 */
export const TOKEN_FOOTPRINT_RADIUS = 0.17;

/** Inset from the tile edge kept around a token footprint. */
const TOKEN_EDGE_INSET = 0.03;

export interface TokenSlotOffset {
  /** Offset from the tile centre on the XZ plane, in board units. */
  dx: number;
  dz: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Offset of token `slot` (0-based, assigned per tile by occupancy order)
 * among `count` tokens sharing `tileId`. Pure placement only — animation
 * (hop path, durations) lives in tokenAnimation.ts and is untouched.
 *
 * Mirrors the 2D board (GameBoard.tileAnchor/tokenGrid): tokens sit along
 * the tile's OUTER edge — away from the centre, where the name/price text
 * zone is not — in a 2-column grid running along that edge, with extra
 * rows stepping inward. Corners anchor toward the outer corner, stepping
 * inward along both axes. A single token is centred on the outer edge
 * (corners: at the outer corner itself).
 *
 * Guarantees for slot < count <= 6: no two footprints overlap (centre
 * distance >= 2*radius) and every footprint lies inside the tile
 * (|offset| + radius <= half size on both axes). Beyond 6 tokens offsets
 * keep stepping inward and are clamped inside the tile.
 */
export function tokenSlotOffset(
  tileId: number,
  slot: number,
  count: number,
  radius: number = TOKEN_FOOTPRINT_RADIUS,
): TokenSlotOffset {
  const pos = tileIndexToPosition(tileId);
  const r = Math.max(0.05, radius);
  const i = Math.max(0, Math.floor(slot));
  const col = i % 2;
  const row = Math.floor(i / 2);
  const step = 2 * r + 0.04;

  const isCorner = tileId === 0 || tileId === 10 || tileId === 20 || tileId === 30;
  if (isCorner) {
    const sx = pos.x > 0 ? 1 : -1;
    const sz = pos.z > 0 ? 1 : -1;
    const outerX = pos.width / 2 - r - TOKEN_EDGE_INSET;
    const outerZ = pos.depth / 2 - r - TOKEN_EDGE_INSET;
    return {
      dx: clamp(sx * (outerX - col * step), -(pos.width / 2 - r), pos.width / 2 - r),
      dz: clamp(sz * (outerZ - row * step), -(pos.depth / 2 - r), pos.depth / 2 - r),
    };
  }

  const side = sideFor(tileId);
  const alongX = side === 'bottom' || side === 'top';
  const edgeLen = alongX ? pos.width : pos.depth;
  const acrossSize = alongX ? pos.depth : pos.width;
  const outer = acrossSize / 2 - r - TOKEN_EDGE_INSET;
  // Two columns along the edge; a lone token is centred on it.
  const u = count <= 1 ? 0 : (col - 0.5) * step;
  const v = outer - row * step;
  const along = clamp(u, -(edgeLen / 2 - r), edgeLen / 2 - r);
  const across = clamp(v, -(acrossSize / 2 - r), acrossSize / 2 - r);
  switch (side) {
    case 'bottom':
      return { dx: along, dz: across };
    case 'top':
      return { dx: along, dz: -across };
    case 'left':
      return { dx: -across, dz: along };
    case 'right':
      return { dx: across, dz: along };
  }
}

/** World XZ position of token `slot` on `tileId` (tile centre + slot offset). */
export function tokenSlotPosition(
  tileId: number,
  slot: number,
  count: number,
  radius: number = TOKEN_FOOTPRINT_RADIUS,
): { x: number; z: number } {
  const pos = tileIndexToPosition(tileId);
  const o = tokenSlotOffset(tileId, slot, count, radius);
  return { x: pos.x + o.dx, z: pos.z + o.dz };
}
