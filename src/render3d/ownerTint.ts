import { BOARD_TILES, isOwnable } from '../data/boardData.ts';
import type { GameState } from '../engine/types.ts';
import { tileIndexToPosition } from './layout.ts';

/**
 * Pure owner-tint plate selection for the 3D board ("Owner colours" toggle).
 *
 * Mirrors the 2D tint (`Tile.tsx`: owner colour at ~33% alpha, `${color}55`)
 * as translucent plates laid over the tile texture: one plate per owned
 * ownable tile, tinted in the owner's colour. Mortgaged tiles get the same
 * colour dimmed (the texture already draws the dim + lock badge beneath).
 * The plate covers the whole tile at low opacity so text stays readable;
 * the stronger edge line is the owner frame already drawn in the texture.
 *
 * DOM-free and three-free: Board3D turns these plates into one
 * `InstancedMesh` and re-applies them only when `ownerTintChanged` says the
 * signature moved (ownership / mortgage / toggle change).
 */

/** Matches the 2D `55` alpha (~0.33) within the 0.25–0.35 readable band. */
export const OWNER_TINT_OPACITY = 0.3;
/** Mortgaged plates are tinted in the owner colour scaled by this factor. */
export const MORTGAGED_DIM_FACTOR = 0.55;
/** Plate height above the tile surface (the texture plane), in board units. */
export const OWNER_PLATE_Y_OFFSET = 0.002;
/** Total inset per dimension (0.05 per side, matching the tile-box gap). */
export const OWNER_PLATE_INSET = 0.1;

export interface OwnerTintPlate {
  tileId: number;
  ownerId: string;
  /** Effective tint colour (owner colour, dimmed when mortgaged). */
  color: string;
  mortgaged: boolean;
  opacity: number;
  dimFactor: number;
  /** World-space plate rect (centre + size on the XZ plane). */
  x: number;
  z: number;
  width: number;
  depth: number;
}

/** Scale a `#rrggbb` colour by `factor` (clamped 0–1); invalid hex passes through. */
export function dimColor(hex: string, factor: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const f = Math.min(1, Math.max(0, factor));
  const n = parseInt(m[1], 16);
  const scale = (v: number) => Math.round(v * f).toString(16).padStart(2, '0');
  return `#${scale((n >> 16) & 0xff)}${scale((n >> 8) & 0xff)}${scale(n & 0xff)}`;
}

/**
 * Plates to draw: every ownable tile with an owner, when the toggle is on.
 * Unowned tiles, non-ownable tiles, and a missing owner never get a plate.
 */
export function ownerTintPlates(
  state: Pick<GameState, 'props' | 'players'>,
  enabled: boolean,
): OwnerTintPlate[] {
  if (!enabled) return [];
  const plates: OwnerTintPlate[] = [];
  for (const tile of BOARD_TILES) {
    if (!isOwnable(tile)) continue;
    const ps = state.props[tile.id];
    if (!ps?.ownerId) continue;
    const owner = state.players.find((p) => p.id === ps.ownerId);
    if (!owner) continue;
    const dimFactor = ps.mortgaged ? MORTGAGED_DIM_FACTOR : 1;
    const laid = tileIndexToPosition(tile.id);
    plates.push({
      tileId: tile.id,
      ownerId: owner.id,
      color: dimColor(owner.color, dimFactor),
      mortgaged: ps.mortgaged,
      opacity: OWNER_TINT_OPACITY,
      dimFactor,
      x: laid.x,
      z: laid.z,
      width: laid.width - OWNER_PLATE_INSET,
      depth: laid.depth - OWNER_PLATE_INSET,
    });
  }
  return plates;
}

/** Stable key for a plate set; changes iff ownership/mortgage/tint colour does. */
export function ownerTintSignature(plates: readonly OwnerTintPlate[]): string {
  return plates.map((p) => `${p.tileId}:${p.ownerId}:${p.mortgaged ? 1 : 0}:${p.color}`).join('|');
}

/** True when the plate set changed enough to require a colour/matrix update. */
export function ownerTintChanged(previous: string, next: string): boolean {
  return previous !== next;
}
