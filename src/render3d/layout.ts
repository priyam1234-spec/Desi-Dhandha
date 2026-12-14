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
