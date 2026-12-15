import {
  BOARD_TILES,
  CHAOS_AMOUNTS,
  COLOR_GROUP_ORDER,
  COLOR_GROUPS,
  GO_SALARY,
  GO_TILE_ID,
  JAIL_BAIL,
  JAIL_TILE_ID,
  RAILWAY_TILE_IDS,
  UTILITY_TILE_IDS,
  getTile,
} from '../data/boardData.ts';
import type { BoardTile, ColorGroup } from '../data/boardData.ts';
import { OWNABLE_TILE_IDS, countOwned, netWorth, ownsFullGroup } from './rent.ts';
import type {
  ActiveChaosEvent,
  ChaosEventId,
  ChaosInstantResult,
  ChaosLevel,
  ChaosState,
  GameState,
  Player,
  PlayerId,
} from './types.ts';

export type ChaosRentScope =
  | 'ALL'
  | 'COASTAL'
  | 'RAILWAY'
  | 'UTILITY'
  | 'PREMIUM_GROUPS'
  | 'FESTIVAL_GROUP'
  | 'BUILT'
  | 'TOURIST_GROUPS'
  | 'PREMIERE_GROUPS';

export interface ChaosEventDef {
  id: ChaosEventId;
  name: string;
  emoji: string;
  description: string;
  kind: 'timed' | 'instant';
  /** Rounds the event stays active; 0 for instant events. */
  durationRounds: number;
  effect: string;
  rent?: { multiplier: number; scope: ChaosRentScope };
  goSalaryMultiplier?: number;
  jailFeeMultiplier?: number;
  /**
   * Tiles this event affects for the highlight UI, computed from live state
   * (e.g. Festival Rush uses groupId; round-scoped events ignore ownership).
   * Every event must define this — return [] when the event touches no tile.
   */
  affectedTiles: (state: GameState, groupId: ColorGroup | null) => number[];
}

export const CHAOS_EVENTS: Record<ChaosEventId, ChaosEventDef> = {
  monsoon: { id: 'monsoon', name: 'Monsoon', emoji: '🌧️', description: 'Coastal city rents are halved.', kind: 'timed', durationRounds: 2, effect: 'rent:coastal', rent: { multiplier: 0.5, scope: 'COASTAL' }, affectedTiles: (s, g) => rentScopeTiles(s, 'COASTAL', g) },
  'ipl-season': { id: 'ipl-season', name: 'IPL Season', emoji: '🏏', description: 'Railway rent is up 50%.', kind: 'timed', durationRounds: 2, effect: 'rent:railway', rent: { multiplier: 1.5, scope: 'RAILWAY' }, affectedTiles: (s, g) => rentScopeTiles(s, 'RAILWAY', g) },
  heatwave: { id: 'heatwave', name: 'Heatwave', emoji: '🌞', description: 'Utility rent is doubled.', kind: 'timed', durationRounds: 2, effect: 'rent:utility', rent: { multiplier: 2, scope: 'UTILITY' }, affectedTiles: (s, g) => rentScopeTiles(s, 'UTILITY', g) },
  'railway-strike': { id: 'railway-strike', name: 'Railway Strike', emoji: '🚧', description: 'Railways earn no rent.', kind: 'timed', durationRounds: 1, effect: 'rent:railway', rent: { multiplier: 0, scope: 'RAILWAY' }, affectedTiles: (s, g) => rentScopeTiles(s, 'RAILWAY', g) },
  'power-cut': { id: 'power-cut', name: 'Power Cut', emoji: '🔦', description: 'Utilities earn no rent.', kind: 'timed', durationRounds: 1, effect: 'rent:utility', rent: { multiplier: 0, scope: 'UTILITY' }, affectedTiles: (s, g) => rentScopeTiles(s, 'UTILITY', g) },
  'startup-boom': { id: 'startup-boom', name: 'Startup Boom', emoji: '🚀', description: 'Green and Dark Blue rents are up 50%.', kind: 'timed', durationRounds: 2, effect: 'rent:premium-groups', rent: { multiplier: 1.5, scope: 'PREMIUM_GROUPS' }, affectedTiles: (s, g) => rentScopeTiles(s, 'PREMIUM_GROUPS', g) },
  'festival-rush': { id: 'festival-rush', name: 'Festival Rush', emoji: '🎉', description: 'One colour group’s rent is doubled.', kind: 'timed', durationRounds: 2, effect: 'rent:festival-group', rent: { multiplier: 2, scope: 'FESTIVAL_GROUP' }, affectedTiles: (s, g) => rentScopeTiles(s, 'FESTIVAL_GROUP', g) },
  recession: { id: 'recession', name: 'Recession', emoji: '📉', description: 'All rent is down 25%.', kind: 'timed', durationRounds: 2, effect: 'rent:all', rent: { multiplier: 0.75, scope: 'ALL' }, affectedTiles: (s, g) => rentScopeTiles(s, 'ALL', g) },
  'construction-boom': { id: 'construction-boom', name: 'Construction Boom', emoji: '🏗️', description: 'Rent on built tiles is up 25%.', kind: 'timed', durationRounds: 2, effect: 'rent:built', rent: { multiplier: 1.25, scope: 'BUILT' }, affectedTiles: (s, g) => rentScopeTiles(s, 'BUILT', g) },
  'bonus-salary': { id: 'bonus-salary', name: 'Bonus Salary', emoji: '💸', description: 'Passing GO pays double.', kind: 'timed', durationRounds: 2, effect: 'go-salary', goSalaryMultiplier: 2, affectedTiles: () => [GO_TILE_ID] },
  'diwali-bonus': { id: 'diwali-bonus', name: 'Diwali Bonus', emoji: '🪔', description: 'Everyone receives a festive bonus.', kind: 'instant', durationRounds: 0, effect: 'cash:diwali-bonus', affectedTiles: () => [] },
  'tax-season': { id: 'tax-season', name: 'Tax Season', emoji: '🧾', description: 'Everyone pays per owned property.', kind: 'instant', durationRounds: 0, effect: 'cash:tax-season', affectedTiles: (s) => ownedTileIdsWhere(s, () => true) },
  'lucky-draw': { id: 'lucky-draw', name: 'Lucky Draw', emoji: '🎟️', description: 'One lucky player wins a prize.', kind: 'instant', durationRounds: 0, effect: 'cash:lucky-draw', affectedTiles: () => [] },
  'tax-refund': { id: 'tax-refund', name: 'Tax Refund', emoji: '📩', description: 'Everyone gets a refund on their cash.', kind: 'instant', durationRounds: 0, effect: 'cash:tax-refund', affectedTiles: () => [] },
  'wealth-tax': { id: 'wealth-tax', name: 'Wealth Tax', emoji: '🏛️', description: 'The richest player(s) pay up.', kind: 'instant', durationRounds: 0, effect: 'cash:wealth-tax', affectedTiles: () => [] },
  'chai-break': { id: 'chai-break', name: 'Chai Break', emoji: '☕', description: 'The poorest player(s) get chai money.', kind: 'instant', durationRounds: 0, effect: 'cash:chai-break', affectedTiles: () => [] },
  'rail-dividend': { id: 'rail-dividend', name: 'Rail Dividend', emoji: '🚂', description: 'Railway owners earn a dividend.', kind: 'instant', durationRounds: 0, effect: 'cash:rail-dividend', affectedTiles: (s) => ownedTileIdsWhere(s, (t) => t.type === 'RAILWAY') },
  'real-estate-boom': { id: 'real-estate-boom', name: 'Real Estate Boom', emoji: '🏙️', description: 'Complete colour sets pay out.', kind: 'instant', durationRounds: 0, effect: 'cash:real-estate-boom', affectedTiles: (s) => completeSetTileIds(s) },
  pickpocket: { id: 'pickpocket', name: 'Pickpocket!', emoji: '🕶️', description: 'Someone’s pocket gets lighter.', kind: 'instant', durationRounds: 0, effect: 'cash:pickpocket', affectedTiles: () => [] },
  jailbreak: { id: 'jailbreak', name: 'Thana Break', emoji: '🔓', description: 'Everyone in Thana walks free.', kind: 'instant', durationRounds: 0, effect: 'position:jailbreak', affectedTiles: (s) => (s.players.some((p) => !p.bankrupt && p.inJail) ? [JAIL_TILE_ID] : []) },
  raid: { id: 'raid', name: 'Raid!', emoji: '🚔', description: 'The richest player is raided to Thana.', kind: 'instant', durationRounds: 0, effect: 'position:raid', affectedTiles: (s) => richestAndJailTileIds(s) },
  'tourist-boom': { id: 'tourist-boom', name: 'Tourist Boom', emoji: '🧳', description: 'Light Blue and Orange rents are up 50%.', kind: 'timed', durationRounds: 2, effect: 'rent:tourist-groups', rent: { multiplier: 1.5, scope: 'TOURIST_GROUPS' }, affectedTiles: (s, g) => rentScopeTiles(s, 'TOURIST_GROUPS', g) },
  'bollywood-premiere': { id: 'bollywood-premiere', name: 'Bollywood Premiere', emoji: '🎬', description: 'Yellow and Red rents are up 50%.', kind: 'timed', durationRounds: 2, effect: 'rent:premiere-groups', rent: { multiplier: 1.5, scope: 'PREMIERE_GROUPS' }, affectedTiles: (s, g) => rentScopeTiles(s, 'PREMIERE_GROUPS', g) },
  'double-dhamaka': { id: 'double-dhamaka', name: 'Double Dhamaka', emoji: '💥', description: 'All rent is doubled.', kind: 'timed', durationRounds: 1, effect: 'rent:all', rent: { multiplier: 2, scope: 'ALL' }, affectedTiles: (s, g) => rentScopeTiles(s, 'ALL', g) },
  'rent-freeze': { id: 'rent-freeze', name: 'Rent Freeze', emoji: '🧊', description: 'All rent is frozen at zero.', kind: 'timed', durationRounds: 1, effect: 'rent:all', rent: { multiplier: 0, scope: 'ALL' }, affectedTiles: (s, g) => rentScopeTiles(s, 'ALL', g) },
  'salary-strike': { id: 'salary-strike', name: 'Salary Strike', emoji: '🪧', description: 'Passing GO pays half.', kind: 'timed', durationRounds: 2, effect: 'go-salary', goSalaryMultiplier: 0.5, affectedTiles: () => [GO_TILE_ID] },
  'amnesty-week': { id: 'amnesty-week', name: 'Amnesty Week', emoji: '🕊️', description: 'Leaving Thana is free.', kind: 'timed', durationRounds: 2, effect: 'jail-fee', jailFeeMultiplier: 0, affectedTiles: () => [JAIL_TILE_ID] },
  'cricket-win-bonus': { id: 'cricket-win-bonus', name: 'Cricket Win Bonus', emoji: '🏆', description: 'The biggest property holder(s) celebrate.', kind: 'instant', durationRounds: 0, effect: 'cash:cricket-win-bonus', affectedTiles: (s) => leaderPropertyTileIds(s) },
  'shopping-spree': { id: 'shopping-spree', name: 'Shopping Spree', emoji: '🛍️', description: 'Everyone splurges a share of their cash.', kind: 'instant', durationRounds: 0, effect: 'cash:shopping-spree', affectedTiles: () => [] },
  'kitty-party': { id: 'kitty-party', name: 'Kitty Party', emoji: '🫖', description: 'Everyone chips in; one lucky guest takes the pot.', kind: 'instant', durationRounds: 0, effect: 'cash:kitty-party', affectedTiles: () => [] },
  'jugaad-fix': { id: 'jugaad-fix', name: 'Jugaad Fix', emoji: '🔧', description: 'A mortgaged property is freed, free of charge.', kind: 'instant', durationRounds: 0, effect: 'property:jugaad-fix', affectedTiles: (s) => mortgagedActiveTileIds(s) },
  'building-inspection': { id: 'building-inspection', name: 'Building Inspection', emoji: '🔍', description: 'A building owner pays inspection fees.', kind: 'instant', durationRounds: 0, effect: 'cash:building-inspection', affectedTiles: (s) => builtTileIds(s) },
  'wrong-platform': { id: 'wrong-platform', name: 'Wrong Platform', emoji: '🚉', description: 'Two travellers swap places on the board.', kind: 'instant', durationRounds: 0, effect: 'position:wrong-platform', affectedTiles: (s) => swapPositionTileIds(s) },
};

export const CHAOS_EVENT_LIST: readonly ChaosEventDef[] = Object.values(CHAOS_EVENTS);

export interface ChaosGuideEntry {
  id: ChaosEventId;
  name: string;
  emoji: string;
  description: string;
  durationTag: string;
}

/** Short duration label for the guide: "Instant" or "N round(s)". */
export function chaosDurationTag(def: ChaosEventDef): string {
  return def.kind === 'instant' ? 'Instant' : `${def.durationRounds} round${def.durationRounds === 1 ? '' : 's'}`;
}

/** Guide entries generated from the live event definitions (cannot drift). */
export function chaosGuideEntries(): ChaosGuideEntry[] {
  return CHAOS_EVENT_LIST.map((def) => ({
    id: def.id,
    name: def.name,
    emoji: def.emoji,
    description: def.description,
    durationTag: chaosDurationTag(def),
  }));
}

export function chaosEventById(id: ChaosEventId): ChaosEventDef {
  return CHAOS_EVENTS[id];
}

const COASTAL_NAMES: readonly string[] = ['Kochi', 'Panaji (Goa)', 'Mumbai', 'Chennai', 'Kolkata'];

export const COASTAL_TILE_IDS: readonly number[] = BOARD_TILES.filter((tile) => COASTAL_NAMES.includes(tile.name)).map((tile) => tile.id);

/** Tiles in a rent scope — the tile half of `chaosRentMultiplier`'s scope switch. */
function rentScopeTiles(state: GameState, scope: ChaosRentScope, groupId: ColorGroup | null): number[] {
  switch (scope) {
    case 'ALL':
      return [...OWNABLE_TILE_IDS];
    case 'COASTAL':
      return [...COASTAL_TILE_IDS];
    case 'RAILWAY':
      return [...RAILWAY_TILE_IDS];
    case 'UTILITY':
      return [...UTILITY_TILE_IDS];
    case 'PREMIUM_GROUPS':
      return BOARD_TILES.filter((t) => t.type === 'PROPERTY' && (t.colorGroup === 'GREEN' || t.colorGroup === 'DARK_BLUE')).map((t) => t.id);
    case 'FESTIVAL_GROUP':
      return groupId ? [...COLOR_GROUPS[groupId].tileIds] : [];
    case 'BUILT':
      return builtTileIds(state);
    case 'TOURIST_GROUPS':
      return BOARD_TILES.filter((t) => t.type === 'PROPERTY' && (t.colorGroup === 'LIGHT_BLUE' || t.colorGroup === 'ORANGE')).map((t) => t.id);
    case 'PREMIERE_GROUPS':
      return BOARD_TILES.filter((t) => t.type === 'PROPERTY' && (t.colorGroup === 'YELLOW' || t.colorGroup === 'RED')).map((t) => t.id);
  }
}

function builtTileIds(state: GameState): number[] {
  return OWNABLE_TILE_IDS.filter((id) => state.props[id].buildings > 0);
}

function ownedTileIdsWhere(state: GameState, pred: (tile: BoardTile) => boolean): number[] {
  const active = new Set(state.players.filter((p) => !p.bankrupt).map((p) => p.id));
  return OWNABLE_TILE_IDS.filter((id) => {
    const ownerId = state.props[id].ownerId;
    return ownerId !== null && active.has(ownerId) && pred(getTile(id));
  });
}

function mortgagedActiveTileIds(state: GameState): number[] {
  const active = new Set(state.players.filter((p) => !p.bankrupt).map((p) => p.id));
  return OWNABLE_TILE_IDS.filter((id) => {
    const ps = state.props[id];
    return ps.mortgaged && ps.ownerId !== null && active.has(ps.ownerId);
  });
}

function completeSetTileIds(state: GameState): number[] {
  const ids: number[] = [];
  for (const player of state.players) {
    if (player.bankrupt) continue;
    for (const group of COLOR_GROUP_ORDER) {
      if (ownsFullGroup(state, player.id, group, false)) ids.push(...COLOR_GROUPS[group].tileIds);
    }
  }
  return ids;
}

function leaderPropertyTileIds(state: GameState): number[] {
  const players = state.players.filter((p) => !p.bankrupt);
  if (players.length === 0) return [];
  const counts = players.map((p) => propertyCount(state, p.id));
  const best = Math.max(...counts);
  if (best <= 0) return [];
  const leaders = new Set(players.filter((_, i) => counts[i] === best).map((p) => p.id));
  return OWNABLE_TILE_IDS.filter((id) => {
    const ownerId = state.props[id].ownerId;
    return ownerId !== null && leaders.has(ownerId);
  });
}

function swapPositionTileIds(state: GameState): number[] {
  return swapEligiblePlayers(state).map((p) => p.position);
}

function richestAndJailTileIds(state: GameState): number[] {
  const richestId = uniqueRichestPlayerId(state);
  const richest = richestId ? state.players.find((p) => p.id === richestId) : undefined;
  return richest ? [richest.position, JAIL_TILE_ID] : [JAIL_TILE_ID];
}

function dedupeSorted(ids: number[]): number[] {
  return [...new Set(ids)].sort((a, b) => a - b);
}

/**
 * Tile ids the given chaos event affects in this state (defaults to the
 * active event). Pure and state-derived — the UI highlights exactly these.
 */
export function getChaosAffectedTiles(
  state: GameState,
  eventId?: ChaosEventId,
  groupId?: ColorGroup | null,
): number[] {
  const active = chaosOf(state).active;
  const id = eventId ?? active?.eventId;
  if (!id) return [];
  const def = CHAOS_EVENTS[id];
  if (!def) return [];
  return dedupeSorted(def.affectedTiles(state, groupId ?? active?.groupId ?? null));
}

/**
 * Affected tiles for an instant event that has just been planned: specific
 * result tiles/positions (Jugaad Fix, Wrong Platform) win; otherwise the
 * pre-effect state definition applies.
 */
export function chaosAffectedTilesForInstant(
  state: GameState,
  eventId: ChaosEventId,
  results: ChaosInstantResult[],
): number[] {
  const specific: number[] = [];
  for (const result of results) {
    if (result.tileId !== undefined) specific.push(result.tileId);
    else if (result.toPosition !== undefined) specific.push(result.toPosition);
  }
  return specific.length > 0 ? dedupeSorted(specific) : getChaosAffectedTiles(state, eventId, null);
}

const EMPTY_CHAOS: ChaosState = { rngState: 0, recent: [], active: null };

export function createChaosState(rngState: number): ChaosState {
  return { rngState: rngState >>> 0, recent: [], active: null };
}

export function chaosOf(state: GameState): ChaosState {
  return state.chaos ?? EMPTY_CHAOS;
}

const VALID_EVENT_IDS = new Set<string>(CHAOS_EVENT_LIST.map((def) => def.id));

export function migrateChaosState(raw: unknown): { state: ChaosState; changed: boolean } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { state: createChaosState(0x9e3779b9), changed: true };
  const record = raw as Record<string, unknown>;
  let changed = false;

  const rngState = typeof record.rngState === 'number' && Number.isFinite(record.rngState) ? record.rngState >>> 0 : 0x9e3779b9;
  if (rngState !== record.rngState) changed = true;

  let recent: ChaosEventId[] = [];
  if (Array.isArray(record.recent)) {
    recent = record.recent.filter((id): id is ChaosEventId => typeof id === 'string' && VALID_EVENT_IDS.has(id)).slice(-3);
    if (recent.length !== record.recent.length) changed = true;
  } else {
    changed = true;
  }

  let active: ActiveChaosEvent | null = null;
  if (record.active === null || record.active === undefined) {
    if (record.active === undefined) changed = true;
  } else if (typeof record.active === 'object') {
    const candidate = record.active as Record<string, unknown>;
    if (typeof candidate.eventId === 'string' && VALID_EVENT_IDS.has(candidate.eventId)) {
      const groupId =
        typeof candidate.groupId === 'string' && (COLOR_GROUP_ORDER as readonly string[]).includes(candidate.groupId)
          ? (candidate.groupId as ColorGroup)
          : null;
      const roundsRemaining =
        typeof candidate.roundsRemaining === 'number' && Number.isInteger(candidate.roundsRemaining) && candidate.roundsRemaining >= 1
          ? candidate.roundsRemaining
          : 1;
      if (roundsRemaining !== candidate.roundsRemaining) changed = true;
      active = { eventId: candidate.eventId as ChaosEventId, groupId, roundsRemaining };
    } else {
      changed = true;
    }
  } else {
    changed = true;
  }

  return { state: { rngState, recent, active }, changed };
}

export function isChaosRound(level: ChaosLevel, round: number): boolean {
  switch (level) {
    case 'off':
      return false;
    case 'mild':
      return round >= 3 && (round - 3) % 4 === 0;
    case 'medium':
      return round >= 2 && (round - 2) % 3 === 0;
    case 'wild':
      return round >= 2 && round % 2 === 0;
  }
}

export function nextChaosInt(rngState: number, maxExclusive: number): { value: number; rngState: number } {
  const next = (Math.imul(rngState >>> 0, 1664525) + 1013904223) >>> 0;
  return { value: maxExclusive <= 1 ? 0 : next % maxExclusive, rngState: next };
}

export function activeChaosEvent(state: GameState): ActiveChaosEvent | null {
  return chaosOf(state).active;
}

export function chaosRentMultiplier(state: GameState, tileId: number, buildingsOverride?: number): number {
  const active = chaosOf(state).active;
  if (!active) return 1;
  const def = CHAOS_EVENTS[active.eventId];
  if (!def?.rent) return 1;
  const { multiplier, scope } = def.rent;
  const tile = getTile(tileId);
  switch (scope) {
    case 'ALL':
      return multiplier;
    case 'COASTAL':
      return COASTAL_TILE_IDS.includes(tileId) ? multiplier : 1;
    case 'RAILWAY':
      return tile.type === 'RAILWAY' ? multiplier : 1;
    case 'UTILITY':
      return tile.type === 'UTILITY' ? multiplier : 1;
    case 'PREMIUM_GROUPS':
      return tile.type === 'PROPERTY' && (tile.colorGroup === 'GREEN' || tile.colorGroup === 'DARK_BLUE') ? multiplier : 1;
    case 'FESTIVAL_GROUP':
      return tile.type === 'PROPERTY' && active.groupId !== null && tile.colorGroup === active.groupId ? multiplier : 1;
    case 'BUILT':
      return (buildingsOverride ?? state.props[tileId]?.buildings ?? 0) > 0 ? multiplier : 1;
    case 'TOURIST_GROUPS':
      return tile.type === 'PROPERTY' && (tile.colorGroup === 'LIGHT_BLUE' || tile.colorGroup === 'ORANGE') ? multiplier : 1;
    case 'PREMIERE_GROUPS':
      return tile.type === 'PROPERTY' && (tile.colorGroup === 'YELLOW' || tile.colorGroup === 'RED') ? multiplier : 1;
  }
}

/** Chaos rent adjustment: applied after the normal rent calculation, rounded up. */
export function applyChaosRent(state: GameState, tileId: number, baseRent: number, buildingsOverride?: number): number {
  if (baseRent <= 0) return 0;
  const multiplier = chaosRentMultiplier(state, tileId, buildingsOverride);
  return multiplier === 1 ? baseRent : Math.ceil(baseRent * multiplier);
}

export function goSalaryFor(state: GameState): number {
  const active = chaosOf(state).active;
  const multiplier = active ? CHAOS_EVENTS[active.eventId]?.goSalaryMultiplier ?? 1 : 1;
  return Math.ceil(GO_SALARY * multiplier);
}

/** Fee to leave jail by paying bail; 0 during Amnesty Week. */
export function jailBailFor(state: GameState): number {
  const active = chaosOf(state).active;
  const multiplier = active ? CHAOS_EVENTS[active.eventId]?.jailFeeMultiplier ?? 1 : 1;
  return Math.ceil(JAIL_BAIL * multiplier);
}

export function chaosRentNote(state: GameState, tileId: number, buildingsOverride?: number): string | null {
  if (chaosRentMultiplier(state, tileId, buildingsOverride) === 1) return null;
  const active = chaosOf(state).active;
  if (!active) return null;
  const def = CHAOS_EVENTS[active.eventId];
  return `${def.emoji} ${def.name}: ${def.description}`;
}

const activePlayers = (state: GameState): Player[] => state.players.filter((player) => !player.bankrupt);

export function completeSetsOwned(state: GameState, playerId: PlayerId): number {
  return COLOR_GROUP_ORDER.filter((group) => ownsFullGroup(state, playerId, group, false)).length;
}

export function uniqueRichestPlayerId(state: GameState): PlayerId | null {
  let best: PlayerId | null = null;
  let bestValue = -Infinity;
  let tied = false;
  for (const player of activePlayers(state)) {
    const value = netWorth(state, player.id);
    if (value > bestValue) {
      best = player.id;
      bestValue = value;
      tied = false;
    } else if (value === bestValue) {
      tied = true;
    }
  }
  return tied ? null : best;
}

function groupsWithOwnedProperty(state: GameState): ColorGroup[] {
  const activeIds = new Set(activePlayers(state).map((player) => player.id));
  return COLOR_GROUP_ORDER.filter((group) =>
    COLOR_GROUPS[group].tileIds.some((id) => {
      const ownerId = state.props[id]?.ownerId;
      return ownerId !== null && ownerId !== undefined && activeIds.has(ownerId);
    }),
  );
}

function propertyCount(state: GameState, playerId: PlayerId): number {
  return OWNABLE_TILE_IDS.filter((id) => state.props[id].ownerId === playerId).length;
}

function mortgagedTileIds(state: GameState, playerId: PlayerId): number[] {
  return OWNABLE_TILE_IDS.filter((id) => state.props[id].ownerId === playerId && state.props[id].mortgaged);
}

/** Houses (levels 1-4) and hotels (level 5) owned by a player, for Building Inspection. */
function buildingCounts(state: GameState, playerId: PlayerId): { houses: number; hotels: number } {
  let houses = 0;
  let hotels = 0;
  for (const id of OWNABLE_TILE_IDS) {
    const ps = state.props[id];
    if (ps.ownerId !== playerId) continue;
    if (ps.buildings >= 5) hotels += 1;
    else houses += ps.buildings;
  }
  return { houses, hotels };
}

/** Players who could take part in a Wrong Platform swap: active and not in jail. */
function swapEligiblePlayers(state: GameState): Player[] {
  return activePlayers(state).filter((player) => !player.inJail);
}

export function isChaosEventEligible(state: GameState, eventId: ChaosEventId): boolean {
  const players = activePlayers(state);
  switch (eventId) {
    case 'festival-rush':
      return groupsWithOwnedProperty(state).length > 0;
    case 'rail-dividend':
      return players.some((player) => countOwned(state, player.id, RAILWAY_TILE_IDS) > 0);
    case 'real-estate-boom':
      return players.some((player) => completeSetsOwned(state, player.id) > 0);
    case 'wealth-tax':
    case 'chai-break':
    case 'pickpocket':
    case 'lucky-draw':
    case 'kitty-party':
      return players.length >= 2;
    case 'cricket-win-bonus': {
      if (players.length === 0) return false;
      const counts = players.map((player) => propertyCount(state, player.id));
      const best = Math.max(...counts);
      return best > 0 && counts.some((count) => count !== best);
    }
    case 'jugaad-fix':
      return players.some((player) => mortgagedTileIds(state, player.id).length > 0);
    case 'building-inspection':
      return players.some((player) => {
        const { houses, hotels } = buildingCounts(state, player.id);
        return houses + hotels > 0;
      });
    case 'wrong-platform': {
      const eligible = swapEligiblePlayers(state);
      // Needs two eligible travellers standing on different tiles to swap.
      return eligible.some((player, i) => eligible.slice(i + 1).some((other) => other.position !== player.position));
    }
    case 'raid': {
      const richestId = uniqueRichestPlayerId(state);
      if (!richestId) return false;
      const richest = players.find((player) => player.id === richestId);
      return Boolean(richest && !richest.inJail);
    }
    case 'jailbreak':
      return players.some((player) => player.inJail);
    default:
      return true;
  }
}

export function eligibleChaosEvents(state: GameState): ChaosEventDef[] {
  return CHAOS_EVENT_LIST.filter((def) => isChaosEventEligible(state, def.id));
}

export function pickChaosEvent(state: GameState): { def: ChaosEventDef; groupId: ColorGroup | null; rngState: number } | null {
  const chaos = chaosOf(state);
  const recent = new Set(chaos.recent.slice(-3));
  const pool = eligibleChaosEvents(state).filter((def) => !recent.has(def.id));
  if (pool.length === 0) return null;
  let rngState = chaos.rngState;
  const draw = nextChaosInt(rngState, pool.length);
  rngState = draw.rngState;
  const def = pool[draw.value];
  let groupId: ColorGroup | null = null;
  if (def.id === 'festival-rush') {
    const groups = groupsWithOwnedProperty(state);
    if (groups.length === 0) return null;
    const groupDraw = nextChaosInt(rngState, groups.length);
    rngState = groupDraw.rngState;
    groupId = groups[groupDraw.value];
  }
  return { def, groupId, rngState };
}

export function planChaosInstant(
  state: GameState,
  eventId: ChaosEventId,
  rngState: number,
): { results: ChaosInstantResult[]; rngState: number } {
  const players = activePlayers(state);
  const results: ChaosInstantResult[] = [];
  const amounts = CHAOS_AMOUNTS;
  const push = (playerId: PlayerId, amount: number, keepZero = false) => {
    if (amount !== 0 || keepZero) results.push({ playerId, amount: amount === 0 ? 0 : amount });
  };
  let nextRngState = rngState;

  switch (eventId) {
    case 'diwali-bonus':
      for (const player of players) push(player.id, amounts.diwaliBonus);
      break;
    case 'tax-season':
      for (const player of players) {
        const owned = OWNABLE_TILE_IDS.filter((id) => state.props[id].ownerId === player.id).length;
        push(player.id, -Math.min(player.cash, owned * amounts.taxSeasonPerProperty));
      }
      break;
    case 'lucky-draw': {
      if (players.length === 0) break;
      const draw = nextChaosInt(nextRngState, players.length);
      nextRngState = draw.rngState;
      push(players[draw.value].id, amounts.luckyDraw);
      break;
    }
    case 'tax-refund':
      for (const player of players) {
        const raw = Math.round((player.cash * amounts.taxRefundPct) / 100);
        push(player.id, Math.min(amounts.taxRefundMax, Math.max(amounts.taxRefundMin, raw)));
      }
      break;
    case 'wealth-tax': {
      if (players.length === 0) break;
      const best = Math.max(...players.map((player) => netWorth(state, player.id)));
      for (const player of players) {
        if (netWorth(state, player.id) === best) push(player.id, -Math.min(player.cash, amounts.wealthTax));
      }
      break;
    }
    case 'chai-break': {
      if (players.length === 0) break;
      const lowest = Math.min(...players.map((player) => player.cash));
      for (const player of players) {
        if (player.cash === lowest) push(player.id, amounts.chaiBreak);
      }
      break;
    }
    case 'rail-dividend':
      for (const player of players) push(player.id, countOwned(state, player.id, RAILWAY_TILE_IDS) * amounts.railDividendPerRailway);
      break;
    case 'real-estate-boom':
      for (const player of players) push(player.id, completeSetsOwned(state, player.id) * amounts.realEstateBoomPerSet);
      break;
    case 'pickpocket': {
      if (players.length === 0) break;
      const draw = nextChaosInt(nextRngState, players.length);
      nextRngState = draw.rngState;
      const target = players[draw.value];
      push(target.id, -Math.min(target.cash, amounts.pickpocket), true);
      break;
    }
    case 'jailbreak':
      for (const player of players) {
        if (player.inJail) push(player.id, 0, true);
      }
      break;
    case 'raid': {
      const richestId = uniqueRichestPlayerId(state);
      if (richestId) push(richestId, 0, true);
      break;
    }
    case 'cricket-win-bonus': {
      if (players.length === 0) break;
      const best = Math.max(...players.map((player) => propertyCount(state, player.id)));
      for (const player of players) {
        if (propertyCount(state, player.id) === best) push(player.id, amounts.cricketWinBonus);
      }
      break;
    }
    case 'shopping-spree':
      for (const player of players) {
        const raw = Math.ceil((player.cash * amounts.shoppingSpreePct) / 100);
        const fee = Math.min(player.cash, Math.max(amounts.shoppingSpreeMin, Math.min(amounts.shoppingSpreeMax, raw)));
        push(player.id, -fee);
      }
      break;
    case 'kitty-party': {
      if (players.length === 0) break;
      let pot = 0;
      for (const player of players) {
        const contribution = Math.min(amounts.kittyPartyPerPlayer, player.cash);
        pot += contribution;
        push(player.id, -contribution);
      }
      const draw = nextChaosInt(nextRngState, players.length);
      nextRngState = draw.rngState;
      push(players[draw.value].id, pot);
      break;
    }
    case 'jugaad-fix': {
      const candidates = players.filter((player) => mortgagedTileIds(state, player.id).length > 0);
      if (candidates.length === 0) break;
      const playerDraw = nextChaosInt(nextRngState, candidates.length);
      nextRngState = playerDraw.rngState;
      const target = candidates[playerDraw.value];
      const tiles = mortgagedTileIds(state, target.id);
      const tileDraw = nextChaosInt(nextRngState, tiles.length);
      nextRngState = tileDraw.rngState;
      results.push({ playerId: target.id, amount: 0, tileId: tiles[tileDraw.value] });
      break;
    }
    case 'building-inspection': {
      const candidates = players.filter((player) => {
        const { houses, hotels } = buildingCounts(state, player.id);
        return houses + hotels > 0;
      });
      if (candidates.length === 0) break;
      const draw = nextChaosInt(nextRngState, candidates.length);
      nextRngState = draw.rngState;
      const target = candidates[draw.value];
      const { houses, hotels } = buildingCounts(state, target.id);
      const fee = houses * amounts.inspectionPerHouse + hotels * amounts.inspectionPerHotel;
      push(target.id, -Math.min(target.cash, fee), true);
      break;
    }
    case 'wrong-platform': {
      const eligible = swapEligiblePlayers(state);
      if (eligible.length < 2) break;
      const firstDraw = nextChaosInt(nextRngState, eligible.length);
      nextRngState = firstDraw.rngState;
      const first = eligible[firstDraw.value];
      const partners = eligible.filter((player) => player.id !== first.id && player.position !== first.position);
      if (partners.length === 0) break;
      const partnerDraw = nextChaosInt(nextRngState, partners.length);
      nextRngState = partnerDraw.rngState;
      const partner = partners[partnerDraw.value];
      results.push({ playerId: first.id, amount: 0, toPosition: partner.position });
      results.push({ playerId: partner.id, amount: 0, toPosition: first.position });
      break;
    }
    default:
      break;
  }

  return { results, rngState: nextRngState };
}
