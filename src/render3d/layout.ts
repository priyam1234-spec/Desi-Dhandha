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
 * Token footprint radius (board units) at full pawn size, used for slot
 * spacing. The 3D pawn's base cylinder uses this radius (Board3D
 * TOKEN_RADIUS), so slots computed with it never overlap the mesh.
 */
export const TOKEN_FOOTPRINT_RADIUS = 0.17;

/**
 * Fraction of a tile's across size (depth for bottom/top, width for
 * left/right, depth for corners) reserved on the OUTER side — away from
 * the colour band — as the text-free token lane. The board texture lays
 * name/price out only outside this strip (plus TOKEN_LANE_GAP), and pawn
 * slots are confined to it, so tokens can never cover tile text.
 */
export const TOKEN_LANE_FRACTION = 0.3;

/** Gap (board units) kept between the lane and the nearest text. */
export const TOKEN_LANE_GAP = 0.05;

export interface TokenSlotOffset {
  /** Offset from the tile centre on the XZ plane, in board units. */
  dx: number;
  dz: number;
}

export interface TileRect {
  minDx: number;
  maxDx: number;
  minDz: number;
  maxDz: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Lane/text geometry shared by slot placement and the board texture. */
function laneGeometry(tileId: number): {
  alongX: boolean;
  edgeLen: number;
  acrossSize: number;
  laneT: number;
  outerSign: 1 | -1;
} {
  const pos = tileIndexToPosition(tileId);
  const side = sideFor(tileId);
  const alongX = side === 'bottom' || side === 'top';
  const acrossSize = alongX ? pos.depth : pos.width;
  const edgeLen = alongX ? pos.width : pos.depth;
  // Signed direction toward the board's outer edge on the across axis:
  // bottom tiles (and BR/BL corners) face +z, top tiles (TL/TR) face -z.
  const outerSign: 1 | -1 =
    side === 'bottom' ? 1 : side === 'top' ? -1 : side === 'left' ? -1 : 1;
  return { alongX, edgeLen, acrossSize, laneT: acrossSize * TOKEN_LANE_FRACTION, outerSign };
}

/**
 * The token lane as offsets from the tile centre: the outer strip of the
 * tile (full edge length × TOKEN_LANE_FRACTION of the across size).
 * Corners use the strip along their outer z edge (the "lower/upper half"
 * strip on the side the corner sits on).
 */
export function tokenLaneRect(tileId: number): TileRect {
  const { alongX, edgeLen, acrossSize, laneT, outerSign } = laneGeometry(tileId);
  const half = edgeLen / 2;
  const inner = acrossSize / 2 - laneT;
  const outer = acrossSize / 2;
  const [acrossMin, acrossMax] =
    outerSign > 0 ? [inner, outer] : [-outer, -inner];
  return alongX
    ? { minDx: -half, maxDx: half, minDz: acrossMin, maxDz: acrossMax }
    : { minDx: acrossMin, maxDx: acrossMax, minDz: -half, maxDz: half };
}

/**
 * Text area as offsets from the tile centre: the tile minus the lane and
 * TOKEN_LANE_GAP on the outer side (the texture additionally excludes the
 * colour band/building strips, which are on the opposite side). Always
 * disjoint from tokenLaneRect, separated by TOKEN_LANE_GAP.
 */
export function tileTextZoneRect(tileId: number): TileRect {
  const { alongX, edgeLen, acrossSize, laneT, outerSign } = laneGeometry(tileId);
  const half = edgeLen / 2;
  const boundary = acrossSize / 2 - laneT - TOKEN_LANE_GAP;
  const [acrossMin, acrossMax] =
    outerSign > 0 ? [-acrossSize / 2, boundary] : [-boundary, acrossSize / 2];
  return alongX
    ? { minDx: -half, maxDx: half, minDz: acrossMin, maxDz: acrossMax }
    : { minDx: acrossMin, maxDx: acrossMax, minDz: -half, maxDz: half };
}

const CORNER_IDS = new Set([0, 10, 20, 30]);

/**
 * Text zone in tile-local units after also clipping the inner colour band
 * (18% of the across size, where buildings stand) and, for property tiles,
 * the lock-badge strip beside it (16%), plus the texture's edge padding.
 * This is the exact rect the board texture draws text into, so it stays
 * disjoint from the token lane by construction.
 */
export function tileTextZoneRectWithStrips(tileId: number, hasBuildings: boolean): TileRect {
  const pos = tileIndexToPosition(tileId);
  const side = sideFor(tileId);
  const rect = { ...tileTextZoneRect(tileId) };
  if (!CORNER_IDS.has(tileId)) {
    const acrossSize = side === 'bottom' || side === 'top' ? pos.depth : pos.width;
    const inner = (0.18 + (hasBuildings ? 0.16 : 0)) * acrossSize;
    if (side === 'bottom') rect.minDz = Math.max(rect.minDz, -pos.depth / 2 + inner);
    else if (side === 'top') rect.maxDz = Math.min(rect.maxDz, pos.depth / 2 - inner);
    else if (side === 'left') rect.maxDx = Math.min(rect.maxDx, pos.width / 2 - inner);
    else rect.minDx = Math.max(rect.minDx, -pos.width / 2 + inner);
  }
  rect.minDx += pos.width * 0.03;
  rect.maxDx -= pos.width * 0.03;
  rect.minDz += pos.depth * 0.04;
  rect.maxDz -= pos.depth * 0.04;
  return rect;
}

export interface RotatedSideTextLayout {
  /** Canvas rotation: left tiles -π/2 (read bottom-to-top), right +π/2. */
  angle: number;
  /** Text zone in tile-local units (same rect the texture draws into). */
  zone: TileRect;
  /** Zone span across the tile (authoritative for font-height allocation). */
  across: number;
  /** Zone span along the tile edge (text reads along this axis). */
  along: number;
  /** Maximum price font size (units) reserved in the across budget. */
  priceFont: number;
  /** Maximum icon size (units) reserved in the across budget. */
  iconSize: number;
  gapAfterName: number;
  gapAfterIcon: number;
  /** Units left for the name block height within the across budget. */
  maxNameBlock: number;
}

/**
 * Layout budget for the rotated name/icon/price block on left/right tiles.
 * Side tiles are 1.5 units wide, but the lane (30% of the width) plus the
 * band/building strips leave an upright text zone whose width is narrower
 * than its depth span, squeezing upright names. Rotating the block 90° lets
 * the text run along the zone's longer (z) span while its height (name,
 * icon, price stacked toward the band) fits the across span. Letter tops
 * point toward the outer edge (the lane side), so left tiles read
 * bottom-to-top and right tiles top-to-bottom. Returns null for bottom/top
 * tiles and all corners.
 */
export function rotatedSideTextLayout(
  tileId: number,
  hasBuildings: boolean,
  hasIcon: boolean,
  hasPrice: boolean,
): RotatedSideTextLayout | null {
  const side = sideFor(tileId);
  if ((side !== 'left' && side !== 'right') || CORNER_IDS.has(tileId)) return null;
  const pos = tileIndexToPosition(tileId);
  const zone = tileTextZoneRectWithStrips(tileId, hasBuildings);
  const across = zone.maxDx - zone.minDx;
  const along = zone.maxDz - zone.minDz;
  const minDim = Math.min(pos.width, pos.depth);
  const priceFont = hasPrice ? Math.min(minDim * 0.195, across * 0.24) : 0;
  const iconSize = hasIcon ? Math.min(minDim * 0.3, across * 0.22, along * 0.2) : 0;
  const gapAfterName = hasIcon || hasPrice ? across * 0.055 : 0;
  const gapAfterIcon = hasIcon && hasPrice ? across * 0.055 : 0;
  const maxNameBlock = Math.max(
    0,
    across * 0.96 - priceFont * 1.18 - iconSize * 1.1 - gapAfterName - gapAfterIcon,
  );
  return {
    angle: side === 'left' ? -Math.PI / 2 : Math.PI / 2,
    zone,
    across,
    along,
    priceFont,
    iconSize,
    gapAfterName,
    gapAfterIcon,
    maxNameBlock,
  };
}

/**
 * Pawn footprint radius for `count` tokens sharing a tile: full size for
 * 1–2, ~92% for 3 in a row (three full pawns don't fit a 1-unit edge),
 * ~62% for 4–6 in two rows inside the 30% lane (two 75% rows would be
 * thicker than the lane). Board3D scales the pawn mesh by the same ratio.
 */
export function tokenRadiusForCount(count: number): number {
  if (count >= 4) return TOKEN_FOOTPRINT_RADIUS * 0.62;
  if (count === 3) return TOKEN_FOOTPRINT_RADIUS * 0.92;
  return TOKEN_FOOTPRINT_RADIUS;
}

/**
 * Offset of token `slot` (0-based, assigned per tile by occupancy order)
 * among `count` tokens sharing `tileId`. Pure placement only — animation
 * (hop path, durations) lives in tokenAnimation.ts and is untouched.
 *
 * All slots lie inside the token lane (tokenLaneRect): up to 3 pawns in
 * one row along the lane, 4–6 pawns over two rows (outer row first),
 * pawn radius scaled by tokenRadiusForCount. A single token centres in
 * the lane. Since the lane never intersects the text zone
 * (tileTextZoneRect), a pawn footprint can never cover name/price text.
 */
export function tokenSlotOffset(tileId: number, slot: number, count: number): TokenSlotOffset {
  const { edgeLen, acrossSize, laneT } = laneGeometry(tileId);
  const n = Math.max(1, Math.floor(count));
  const r = tokenRadiusForCount(n);
  const rows = n <= 3 ? 1 : 2;
  const perRow = Math.ceil(n / rows);
  const i = clamp(Math.floor(slot), 0, n - 1);
  const row = Math.min(rows - 1, Math.floor(i / perRow));
  const rowCount = Math.min(perRow, n - row * perRow);
  const col = Math.min(perRow - 1, i - row * perRow);

  const EDGE_MARGIN = 0.03;
  const span = Math.max(0, edgeLen - 2 * r - 2 * EDGE_MARGIN);
  const spacingAlong =
    rowCount > 1 ? Math.max(0, Math.min(2 * r + 0.03, span / (rowCount - 1))) : 0;
  const along = (col - (rowCount - 1) / 2) * spacingAlong;

  const laneCentre = acrossSize / 2 - laneT / 2;
  const rowSpacing = 2 * r + 0.02;
  const across =
    rows === 1 ? laneCentre : laneCentre + (row === 0 ? rowSpacing / 2 : -rowSpacing / 2);

  const clampedAlong = clamp(along, -(edgeLen / 2 - r), edgeLen / 2 - r);
  // Keep the footprint inside the lane on the across axis.
  const a = clamp(across, acrossSize / 2 - laneT + r, acrossSize / 2 - r);
  switch (sideFor(tileId)) {
    case 'bottom':
      return { dx: clampedAlong, dz: a };
    case 'top':
      return { dx: clampedAlong, dz: -a };
    case 'left':
      return { dx: -a, dz: clampedAlong };
    case 'right':
      return { dx: a, dz: clampedAlong };
  }
}

/** World XZ position of token `slot` on `tileId` (tile centre + slot offset). */
export function tokenSlotPosition(tileId: number, slot: number, count: number): { x: number; z: number } {
  const pos = tileIndexToPosition(tileId);
  const o = tokenSlotOffset(tileId, slot, count);
  return { x: pos.x + o.dx, z: pos.z + o.dz };
}
