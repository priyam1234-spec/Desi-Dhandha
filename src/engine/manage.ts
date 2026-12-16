import { COLOR_GROUPS, MAX_HOUSES_PER_PROPERTY, getTile, isOwnable, unmortgageCost } from '../data/boardData.ts';
import type { PropertyTile } from '../data/boardData.ts';
import { ownsFullGroup } from './rent.ts';
import type { GameState, PlayerId } from './types.ts';

type ManageKind = 'BUILD' | 'SELL' | 'MORTGAGE' | 'UNMORTGAGE';

/** Who may manage properties right now. null = allowed. */
/** Who may manage properties right now. null = allowed. */
export function checkManagePhase(s: GameState, playerId: PlayerId, kind: ManageKind): string | null {
  const player = s.players.find((p) => p.id === playerId);
  if (!player || player.bankrupt) return 'Not an active player';
  const k = s.phase.kind;
  if (k === 'AWAIT_ROLL' || k === 'AWAIT_END') {
    // Only the player whose turn it is may manage their properties.
    return s.players[s.currentIdx]?.id === playerId ? null : 'Not your turn';
  }
  if (k === 'DEBT' && (kind === 'SELL' || kind === 'MORTGAGE') && s.debtQueue[0]?.debtorId === playerId) return null;
  if (
    k === 'AWAIT_BUY' &&
    (kind === 'SELL' || kind === 'MORTGAGE') &&
    s.players[s.currentIdx]?.id === playerId
  ) {
    // Landing on an unowned tile: the buyer may still liquidate before Buy/Pass.
    return null;
  }
  return 'Not allowed right now';
}

export function sellUnit(s: GameState, houseCost: number): number {
  return Math.round((houseCost * s.houseRules.sellRefundPct) / 100);
}

function groupLevels(s: GameState, tile: PropertyTile, playerId: PlayerId): number[] {
  return COLOR_GROUPS[tile.colorGroup].tileIds
    .filter((id) => s.props[id].ownerId === playerId)
    .map((id) => s.props[id].buildings);
}

export function checkBuild(s: GameState, playerId: PlayerId, tileId: number): string | null {
  const phaseErr = checkManagePhase(s, playerId, 'BUILD');
  if (phaseErr) return phaseErr;
  const tile = getTile(tileId);
  if (tile.type !== 'PROPERTY') return 'Only colour properties can be built on';
  const ps = s.props[tileId];
  if (ps.ownerId !== playerId) return 'You do not own this property';
  if (ps.mortgaged) return 'Unmortgage this property first';
  const groupHasMortgaged = COLOR_GROUPS[tile.colorGroup].tileIds.some(
    (id) => s.props[id].ownerId === playerId && s.props[id].mortgaged,
  );
  if (groupHasMortgaged) return 'A property in this colour set is mortgaged - unmortgage it before building';
  const maxBuilds = s.houseRules.maxBuildsPerTurn;
  if (maxBuilds !== null && (s.turn.buildsThisTurn[playerId] ?? 0) >= maxBuilds) {
    return `You've reached the build limit for this turn (${maxBuilds})`;
  }
  if (s.houseRules.requireFullSetForBuilding && !ownsFullGroup(s, playerId, tile.colorGroup)) {
    return 'You need the full unmortgaged colour set';
  }
  if (ps.buildings >= MAX_HOUSES_PER_PROPERTY + 1) return 'Already has a hotel';
  if (s.houseRules.evenBuilding && ps.buildings > Math.min(...groupLevels(s, tile, playerId))) return 'Build evenly across the set';
  if (ps.buildings === MAX_HOUSES_PER_PROPERTY) {
    if (s.hotelSupply < 1) return 'No hotels left in the bank';
  } else if (s.houseSupply < 1) {
    return 'No houses left in the bank';
  }
  if (s.players.find((p) => p.id === playerId)!.cash < tile.houseCost) return 'Not enough cash';
  return null;
}

export interface SellPlan {
  newBuildings: number;
  houseDelta: number;
  hotelDelta: number;
  refund: number;
}

/** What selling one step of buildings on this tile would do (assumes the sale is legal). */
export function planSell(s: GameState, tileId: number): SellPlan {
  const tile = getTile(tileId) as PropertyTile;
  const b = s.props[tileId].buildings;
  const unit = sellUnit(s, tile.houseCost);
  if (b === MAX_HOUSES_PER_PROPERTY + 1) {
    if (s.houseSupply >= MAX_HOUSES_PER_PROPERTY) {
      return { newBuildings: 4, houseDelta: -MAX_HOUSES_PER_PROPERTY, hotelDelta: 1, refund: unit };
    }
    return { newBuildings: 0, houseDelta: 0, hotelDelta: 1, refund: unit * 5 }; // not enough houses: sell the whole hotel
  }
  return { newBuildings: b - 1, houseDelta: 1, hotelDelta: 0, refund: unit };
}

export function checkSell(s: GameState, playerId: PlayerId, tileId: number): string | null {
  const phaseErr = checkManagePhase(s, playerId, 'SELL');
  if (phaseErr) return phaseErr;
  const tile = getTile(tileId);
  if (tile.type !== 'PROPERTY') return 'No buildings here';
  const ps = s.props[tileId];
  if (ps.ownerId !== playerId || ps.buildings === 0) return 'Nothing to sell here';
  if (s.houseRules.evenBuilding && ps.buildings < Math.max(...groupLevels(s, tile, playerId))) return 'Sell evenly across the set';
  return null;
}

export function checkMortgage(s: GameState, playerId: PlayerId, tileId: number): string | null {
  const phaseErr = checkManagePhase(s, playerId, 'MORTGAGE');
  if (phaseErr) return phaseErr;
  const tile = getTile(tileId);
  if (!isOwnable(tile)) return 'Not a property';
  const ps = s.props[tileId];
  if (ps.ownerId !== playerId) return 'You do not own this';
  if (ps.mortgaged) return 'Already mortgaged';
  if (ps.buildings > 0) return 'Sell the buildings on this property first';
  if (tile.type === 'PROPERTY') {
    const groupHasBuildings = COLOR_GROUPS[tile.colorGroup].tileIds.some(
      (id) => s.props[id].ownerId === playerId && s.props[id].buildings > 0,
    );
    if (groupHasBuildings) return 'Sell the buildings in this colour set first';
  }
  return null;
}

export function checkUnmortgage(s: GameState, playerId: PlayerId, tileId: number): string | null {
  const phaseErr = checkManagePhase(s, playerId, 'UNMORTGAGE');
  if (phaseErr) return phaseErr;
  const tile = getTile(tileId);
  if (!isOwnable(tile)) return 'Not a property';
  const ps = s.props[tileId];
  if (ps.ownerId !== playerId || !ps.mortgaged) return 'Not mortgaged by you';
  if (s.players.find((p) => p.id === playerId)!.cash < unmortgageCost(tile.mortgageValue)) return 'Not enough cash';
  return null;
}

/** Human-readable reason a BUILD/MORTGAGE action is currently blocked (null = allowed). For UI disabled-button text. */
export function manageBlockReason(s: GameState, playerId: PlayerId, tileId: number, kind: 'BUILD' | 'MORTGAGE'): string | null {
  return kind === 'BUILD' ? checkBuild(s, playerId, tileId) : checkMortgage(s, playerId, tileId);
}
