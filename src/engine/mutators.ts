import { MUTATOR_AMOUNTS, getTile } from '../data/boardData.ts';
import { chaosOf, nextChaosInt } from './chaos.ts';
import { OWNABLE_TILE_IDS } from './rent.ts';
import type { GameState, HouseRules, MutatorId } from './types.ts';

export interface MutatorDef {
  id: MutatorId;
  name: string;
  emoji: string;
  /** One-line lobby/HUD-sheet description. */
  description: string;
}

export const MUTATORS: Record<MutatorId, MutatorDef> = {
  'free-parking-jackpot': {
    id: 'free-parking-jackpot',
    name: 'Free Parking Jackpot',
    emoji: '🅿️',
    description: 'Taxes, card fines and jail fees fill a pot instead of the Bank. Land on Free Parking to collect it all.',
  },
  'random-starting-deals': {
    id: 'random-starting-deals',
    name: 'Random Starting Deals',
    emoji: '🎁',
    description: 'Everyone starts with 2 random streets for free, from different colour groups — nobody starts with a full set.',
  },
  'rent-rush': {
    id: 'rent-rush',
    name: 'Rent Rush',
    emoji: '📈',
    description: 'All rent is multiplied by 1.5 for the whole game. Stacks with Chaos events.',
  },
  'hot-property': {
    id: 'hot-property',
    name: 'Hot Property',
    emoji: '🔥',
    description: 'One random owned property has double rent each round. It changes every round.',
  },
  'underdog-boost': {
    id: 'underdog-boost',
    name: 'Underdog Boost',
    emoji: '🐢',
    description: 'From round 2, the player(s) with the lowest net worth get ₹50 from the Bank each round.',
  },
};

export const MUTATOR_LIST: readonly MutatorDef[] = Object.values(MUTATORS);

export function mutatorById(id: MutatorId): MutatorDef {
  return MUTATORS[id];
}

export function hasMutator(rules: HouseRules | undefined, id: MutatorId): boolean {
  return Array.isArray(rules?.mutators) && rules.mutators.includes(id);
}

/** The legacy reserved boolean also turns the jackpot on (old configs/saves). */
export function jackpotActive(rules: HouseRules | undefined): boolean {
  return hasMutator(rules, 'free-parking-jackpot') || rules?.freeParkingJackpot === true;
}

/** Pot balance; tolerant of old states serialized before the field existed. */
export function freeParkingPotOf(state: GameState): number {
  return typeof state.freeParkingPot === 'number' && Number.isFinite(state.freeParkingPot) && state.freeParkingPot > 0
    ? state.freeParkingPot
    : 0;
}

/** Current hot tile; tolerant of old states serialized before the field existed. */
export function hotPropertyTileIdOf(state: GameState): number | null {
  return typeof state.hotPropertyTileId === 'number' ? state.hotPropertyTileId : null;
}

export function eligibleHotTiles(state: GameState): number[] {
  return OWNABLE_TILE_IDS.filter((id) => {
    const ps = state.props[id];
    return ps?.ownerId !== null && ps?.ownerId !== undefined && !ps.mortgaged;
  });
}

/** True when tileId is this round's hot property and can actually charge rent. */
export function isHotProperty(state: GameState, tileId: number): boolean {
  if (!hasMutator(state.houseRules, 'hot-property')) return false;
  if (hotPropertyTileIdOf(state) !== tileId) return false;
  const ps = state.props[tileId];
  return Boolean(ps?.ownerId) && !ps.mortgaged;
}

/** Combined mutator rent multiplier for a tile (Rent Rush × Hot Property). */
export function mutatorRentMultiplier(state: GameState, tileId: number): number {
  let multiplier = 1;
  if (hasMutator(state.houseRules, 'rent-rush')) multiplier *= MUTATOR_AMOUNTS.rentRushMultiplier;
  if (isHotProperty(state, tileId)) multiplier *= MUTATOR_AMOUNTS.hotPropertyMultiplier;
  return multiplier;
}

/** Short deed-card notes for the mutators affecting this tile's rent. */
export function mutatorRentNotes(state: GameState, tileId: number): string[] {
  const notes: string[] = [];
  if (hasMutator(state.houseRules, 'rent-rush')) {
    notes.push(`📈 Rent Rush: all rent ×${MUTATOR_AMOUNTS.rentRushMultiplier}.`);
  }
  if (isHotProperty(state, tileId)) {
    notes.push(`🔥 Hot Property: ${getTile(tileId).name} rent ×${MUTATOR_AMOUNTS.hotPropertyMultiplier} this round.`);
  }
  return notes;
}

/**
 * Picks this round's hot property from the persisted chaos RNG stream
 * (seeded at game creation even when chaos is off, so it works standalone).
 */
export function pickHotPropertyTile(
  state: GameState,
  rngState: number,
): { tileId: number | null; rngState: number } {
  const candidates = eligibleHotTiles(state);
  if (candidates.length === 0) return { tileId: null, rngState };
  const draw = nextChaosInt(rngState, candidates.length);
  return { tileId: candidates[draw.value], rngState: draw.rngState };
}

/** Advances the chaos-stream RNG used for hot-property picks (setup/round-start helper). */
export function rollHotProperty(state: GameState): number {
  if (!hasMutator(state.houseRules, 'hot-property')) return state.chaos?.rngState ?? 0;
  const picked = pickHotPropertyTile(state, chaosOf(state).rngState);
  state.hotPropertyTileId = picked.tileId;
  return picked.rngState;
}
