import {
  BOARD_TILES,
  COLOR_GROUPS,
  FULL_SET_RENT_MULTIPLIER,
  RAILWAY_RENT,
  RAILWAY_TILE_IDS,
  UTILITY_MULTIPLIERS,
  UTILITY_TILE_IDS,
  getTile,
  isOwnable,
} from '../data/boardData.ts';
import type { ColorGroup } from '../data/boardData.ts';
import { chaosRentMultiplier } from './chaos.ts';
import { mutatorRentMultiplier } from './mutators.ts';
import type { GameState, PlayerId } from './types.ts';

export const OWNABLE_TILE_IDS: readonly number[] = BOARD_TILES.filter(isOwnable).map((t) => t.id);

export function ownsFullGroup(state: GameState, playerId: PlayerId, group: ColorGroup, requireUnmortgaged = true): boolean {
  return COLOR_GROUPS[group].tileIds.every((id) => {
    const ps = state.props[id];
    return ps.ownerId === playerId && (!requireUnmortgaged || !ps.mortgaged);
  });
}

export function countOwned(state: GameState, playerId: PlayerId, ids: readonly number[]): number {
  return ids.filter((id) => state.props[id].ownerId === playerId).length;
}

/**
 * Net worth: cash + property equity + buildings at houseCost
 * (a hotel, level 5, counts as 5 × houseCost). An unmortgaged property is
 * worth mortgageValue × 2 (list price); a mortgaged one still has
 * mortgageValue of equity. Single definition shared by the HUD and standings.
 */
export function netWorth(state: GameState, playerId: PlayerId): number {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return 0;
  let total = player.cash;
  for (const id of OWNABLE_TILE_IDS) {
    const ps = state.props[id];
    if (ps.ownerId !== playerId) continue;
    const tile = getTile(id);
    if (!isOwnable(tile)) continue;
    total +=
      (ps.mortgaged ? tile.mortgageValue : tile.mortgageValue * 2) +
      ps.buildings * (tile.type === 'PROPERTY' ? tile.houseCost : 0);
  }
  return total;
}

/** Rent owed for landing on tileId before any chaos modifier. Mortgaged / unowned tiles owe nothing. */
export function calcBaseRent(state: GameState, tileId: number, diceTotal: number): number {
  const tile = getTile(tileId);
  const ps = state.props[tileId];
  if (!ps || !ps.ownerId || ps.mortgaged) return 0;
  switch (tile.type) {
    case 'PROPERTY': {
      if (ps.buildings > 0) return tile.rent[ps.buildings];
      const full = ownsFullGroup(state, ps.ownerId, tile.colorGroup);
      return full ? tile.rent[0] * FULL_SET_RENT_MULTIPLIER : tile.rent[0];
    }
    case 'RAILWAY':
      return RAILWAY_RENT[countOwned(state, ps.ownerId, RAILWAY_TILE_IDS) - 1];
    case 'UTILITY':
      return UTILITY_MULTIPLIERS[countOwned(state, ps.ownerId, UTILITY_TILE_IDS) - 1] * diceTotal;
    default:
      return 0;
  }
}

/** Rent owed including any active chaos modifier (the single rent function for payments and UI). */
export function calcRent(state: GameState, tileId: number, diceTotal: number): number {
  return applyAllRentMultipliers(state, tileId, calcBaseRent(state, tileId, diceTotal));
}

/** Chaos × mutator rent multiplier for a tile (1 when nothing applies). */
export function totalRentMultiplier(state: GameState, tileId: number, buildingsOverride?: number): number {
  return chaosRentMultiplier(state, tileId, buildingsOverride) * mutatorRentMultiplier(state, tileId);
}

/**
 * Applies every rent multiplier (Chaos events, Rent Rush, Hot Property) to a
 * base amount with a single Math.ceil at the end — the one path shared by
 * rent payments and every deed-card number, so they can never drift apart.
 */
export function applyAllRentMultipliers(
  state: GameState,
  tileId: number,
  amount: number,
  buildingsOverride?: number,
): number {
  if (amount <= 0) return 0;
  const multiplier = totalRentMultiplier(state, tileId, buildingsOverride);
  return multiplier === 1 ? amount : Math.ceil(amount * multiplier);
}
