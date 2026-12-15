import {
  COLOR_GROUP_ORDER,
  COLOR_GROUPS,
  RAILWAY_TILE_IDS,
  UTILITY_TILE_IDS,
} from '../data/boardData.ts';
import type { GameState, PlayerId, TradeOffer, TradeProposal } from './types.ts';

export type TradeSetKind = 'COLOUR' | 'RAILWAY' | 'UTILITY';

/** A hypothetical trade: a proposal plus who is proposing it. */
export type HypotheticalTrade = TradeProposal & { fromId: PlayerId };

export interface CompletedSetInfo {
  /** Colour-group key ('RED', …), 'RAILWAY' or 'UTILITY'. */
  key: string;
  kind: TradeSetKind;
  label: string;
  tileIds: readonly number[];
}

export interface TradeSetImpact {
  /** Sets `playerId` would newly own in full after the trade (mortgages aside). */
  completes: CompletedSetInfo[];
  /** Colour sets `playerId` could build on after the trade but not before (full + unmortgaged both sides checked). */
  unblocksBuilding: CompletedSetInfo[];
}

interface SetDef {
  key: string;
  kind: TradeSetKind;
  label: string;
  tileIds: readonly number[];
}

const SET_DEFS: SetDef[] = [
  ...COLOR_GROUP_ORDER.map((group) => ({
    key: group as string,
    kind: 'COLOUR' as TradeSetKind,
    label: COLOR_GROUPS[group].label,
    tileIds: COLOR_GROUPS[group].tileIds,
  })),
  { key: 'RAILWAY', kind: 'RAILWAY', label: 'Railways', tileIds: RAILWAY_TILE_IDS },
  { key: 'UTILITY', kind: 'UTILITY', label: 'Utilities', tileIds: UTILITY_TILE_IDS },
];

/**
 * Pure "what would this trade do to the sets?" helper shared by the trade UI.
 * `offer.fromId` gives `giveTileIds` to `offer.toId` and receives `getTileIds`.
 * A set is completed when `playerId` would own every tile afterwards but does
 * not own them all now. Building is unblocked when a colour set would be fully
 * owned AND unmortgaged after settlement (a received mortgaged tile counts as
 * unmortgaged only when `clearMortgages` is set) but was not buildable before.
 */
export function tradeCompletesSet(
  state: GameState,
  offer: TradeOffer | HypotheticalTrade,
  playerId: PlayerId,
): TradeSetImpact {
  const afterOwner = (tileId: number): PlayerId | null => {
    if (offer.giveTileIds.includes(tileId)) return offer.toId;
    if (offer.getTileIds.includes(tileId)) return offer.fromId;
    return state.props[tileId]?.ownerId ?? null;
  };
  const afterMortgaged = (tileId: number): boolean => {
    const ps = state.props[tileId];
    if (!ps?.mortgaged) return false;
    const received =
      (playerId === offer.fromId && offer.getTileIds.includes(tileId)) ||
      (playerId === offer.toId && offer.giveTileIds.includes(tileId));
    return received ? !offer.clearMortgages : true;
  };

  const completes: CompletedSetInfo[] = [];
  const unblocksBuilding: CompletedSetInfo[] = [];
  for (const def of SET_DEFS) {
    const beforeFull = def.tileIds.every((id) => state.props[id]?.ownerId === playerId);
    const afterFull = def.tileIds.every((id) => afterOwner(id) === playerId);
    if (!afterFull) continue;
    const info: CompletedSetInfo = { key: def.key, kind: def.kind, label: def.label, tileIds: def.tileIds };
    if (!beforeFull) completes.push(info);
    if (def.kind === 'COLOUR') {
      const beforeBuildable = beforeFull && def.tileIds.every((id) => !state.props[id]?.mortgaged);
      const afterBuildable = def.tileIds.every((id) => !afterMortgaged(id));
      if (afterBuildable && !beforeBuildable) unblocksBuilding.push(info);
    }
  }
  return { completes, unblocksBuilding };
}

/** Both sides' set impact for one offer (proposer keyed by `fromId`, recipient by `toId`). */
export function tradeSetImpacts(
  state: GameState,
  offer: TradeOffer | HypotheticalTrade,
): { proposer: TradeSetImpact; recipient: TradeSetImpact } {
  return {
    proposer: tradeCompletesSet(state, offer, offer.fromId),
    recipient: tradeCompletesSet(state, offer, offer.toId),
  };
}
