import {
  COLOR_GROUP_ORDER,
  COLOR_GROUPS,
  RAILWAY_RENT,
  RAILWAY_TILE_IDS,
  UTILITY_MULTIPLIERS,
  UTILITY_TILE_IDS,
  getTile,
  mortgageInterest,
  unmortgageCost,
} from '../../data/boardData.ts';
import type { OwnableTile, PropertyTile } from '../../data/boardData.ts';
import { OWNABLE_TILE_IDS, calcRent, countOwned, netWorth } from '../rent.ts';
import type { Action, GameEvent, GameState, PlayerId, Rng, TradeOffer, TradeProposal } from '../types.ts';
import type { BotLevel } from './chooseAction.ts';

export type BotTradeGroupKind = 'COLOUR' | 'RAILWAY' | 'UTILITY';

export interface BotTradeCandidate {
  groupKey: string;
  kind: BotTradeGroupKind;
  label: string;
  targetId: PlayerId;
  requestedTileIds: number[];
  botOwnedTileIds: number[];
  completesWithOneSwap: boolean;
  benefit: number;
}

export interface BotTradeMemory {
  lastProposalTurn: Record<PlayerId, number>;
  cooldownUntilRound: Record<string, number>;
  backoffUntilRound: Record<PlayerId, number>;
  rejectionStreak: Record<PlayerId, number>;
  /** Last effective offer ratio per bot|target|group (fair+premium basis), for stingy re-proposal escalation. */
  proposalRatios: Record<string, number>;
}

export function createBotTradeMemory(): BotTradeMemory {
  return { lastProposalTurn: {}, cooldownUntilRound: {}, backoffUntilRound: {}, rejectionStreak: {}, proposalRatios: {} };
}

export function botTradeMemoryKey(botId: PlayerId, targetId: PlayerId, groupKey: string): string {
  return `${botId}|${targetId}|${groupKey}`;
}

interface GroupDef {
  key: string;
  kind: BotTradeGroupKind;
  label: string;
  tileIds: readonly number[];
  rank: number;
  benefit: number;
}

const GROUP_DEFS: GroupDef[] = [
  ...COLOR_GROUP_ORDER.map((group) => ({
    key: group as string,
    kind: 'COLOUR' as BotTradeGroupKind,
    label: COLOR_GROUPS[group].label,
    tileIds: COLOR_GROUPS[group].tileIds,
    rank: 0,
    benefit: COLOR_GROUPS[group].tileIds.reduce<number>(
      (sum, id) => sum + (getTile(id) as PropertyTile).rent[5],
      0,
    ),
  })),
  {
    key: 'RAILWAY',
    kind: 'RAILWAY',
    label: 'Railways',
    tileIds: RAILWAY_TILE_IDS,
    rank: 1,
    benefit: RAILWAY_RENT[RAILWAY_RENT.length - 1],
  },
  {
    key: 'UTILITY',
    kind: 'UTILITY',
    label: 'Utilities',
    tileIds: UTILITY_TILE_IDS,
    rank: 2,
    benefit: UTILITY_MULTIPLIERS[UTILITY_MULTIPLIERS.length - 1] * 12,
  },
];

function groupDefForTile(tileId: number): GroupDef {
  const tile = getTile(tileId);
  if (tile.type === 'PROPERTY') return GROUP_DEFS.find((def) => def.key === tile.colorGroup)!;
  if (tile.type === 'RAILWAY') return GROUP_DEFS.find((def) => def.key === 'RAILWAY')!;
  return GROUP_DEFS.find((def) => def.key === 'UTILITY')!;
}

function groupDefByKey(key: string): GroupDef | null {
  return GROUP_DEFS.find((def) => def.key === key) ?? null;
}

function ownsFullGroupDef(s: GameState, playerId: PlayerId, def: GroupDef): boolean {
  return def.tileIds.every((id) => s.props[id]?.ownerId === playerId);
}

export interface CompletedGroupInfo {
  key: string;
  kind: BotTradeGroupKind;
  label: string;
}

/** Groups `playerId` would newly own in full after the trade (didn't own any fully before). */
export function completedGroupsFor(
  s: GameState,
  fromId: PlayerId,
  toId: PlayerId,
  giveTileIds: readonly number[],
  getTileIds: readonly number[],
  playerId: PlayerId,
): CompletedGroupInfo[] {
  const afterOwner = (tileId: number): PlayerId | null => {
    if (giveTileIds.includes(tileId)) return toId;
    if (getTileIds.includes(tileId)) return fromId;
    return s.props[tileId]?.ownerId ?? null;
  };
  return GROUP_DEFS.filter((def) => {
    if (ownsFullGroupDef(s, playerId, def)) return false;
    return def.tileIds.every((id) => afterOwner(id) === playerId);
  }).map((def) => ({ key: def.key, kind: def.kind, label: def.label }));
}

export function tradeCompletesGroupFor(
  s: GameState,
  fromId: PlayerId,
  toId: PlayerId,
  giveTileIds: readonly number[],
  getTileIds: readonly number[],
  playerId: PlayerId,
): boolean {
  return completedGroupsFor(s, fromId, toId, giveTileIds, getTileIds, playerId).length > 0;
}

/**
 * Monopoly premium for the RECEIVER of `tileIds` (existing numbers only):
 * per newly-completed group, max(3 × sum of received prices in the group,
 * the group's rent potential — colour: Σ hotel rents, railways: 4-line rent,
 * utilities: top multiplier × 12, i.e. def.benefit).
 */
export function monopolyPremiumFor(
  s: GameState,
  receiverId: PlayerId,
  tileIds: readonly number[],
): number {
  let premium = 0;
  for (const def of GROUP_DEFS) {
    const received = tileIds.filter((id) => def.tileIds.includes(id));
    if (!received.length || ownsFullGroupDef(s, receiverId, def)) continue;
    const completes = def.tileIds.every(
      (id) => received.includes(id) || s.props[id]?.ownerId === receiverId,
    );
    if (!completes) continue;
    const receivedPrices = received.reduce<number>(
      (sum, id) => sum + (getTile(id) as OwnableTile).price,
      0,
    );
    premium += Math.max(3 * receivedPrices, def.benefit);
  }
  return premium;
}

function settlementCost(s: GameState, tileIds: readonly number[], clearMortgages: boolean): number {
  return tileIds.reduce<number>((sum, id) => {
    if (!s.props[id]?.mortgaged) return sum;
    const mortgageValue = (getTile(id) as OwnableTile).mortgageValue;
    return sum + (clearMortgages ? unmortgageCost(mortgageValue) : mortgageInterest(mortgageValue));
  }, 0);
}

/** True when the receiving side (offer.fromId) could afford 3 houses on a newly-completed colour set right after the trade. */
export function receiverCanBuildImmediately(s: GameState, offer: TradeOffer): boolean {
  const completed = completedGroupsFor(s, offer.fromId, offer.toId, offer.giveTileIds, offer.getTileIds, offer.fromId);
  const colourDefs = completed
    .map((info) => GROUP_DEFS.find((def) => def.key === info.key && def.kind === 'COLOUR'))
    .filter((def): def is GroupDef => !!def);
  if (colourDefs.length === 0) return false;
  const from = s.players.find((p) => p.id === offer.fromId);
  if (!from) return false;
  const cashAfter =
    from.cash - offer.giveCash + offer.getCash - settlementCost(s, offer.getTileIds, offer.clearMortgages);
  return colourDefs.some((def) => {
    const houseCost = (getTile(def.tileIds[0]) as PropertyTile).houseCost;
    return cashAfter >= 3 * houseCost;
  });
}

/** True when the player leads the table on net worth or is within 20% of the leader. */
export function isLeaderOrNearLeader(s: GameState, playerId: PlayerId): boolean {
  const leader = Math.max(0, ...s.players.map((p) => netWorth(s, p.id)));
  if (leader <= 0) return false;
  return netWorth(s, playerId) >= leader * 0.8;
}

export function botTradeValue(
  s: GameState,
  receiverId: PlayerId,
  tileIds: readonly number[],
  cash: number,
  jailCards: number,
): number {
  let value = cash + jailCards * 50;
  for (const id of tileIds) {
    const tile = getTile(id) as OwnableTile;
    const ps = s.props[id];
    let v = tile.price;
    if (ps?.mortgaged) v -= tile.mortgageValue;
    const ownedByReceiver = ps?.ownerId === receiverId ? 1 : 0;
    if (tile.type === 'PROPERTY') {
      const ownedBefore = countOwned(s, receiverId, COLOR_GROUPS[tile.colorGroup].tileIds) - ownedByReceiver;
      if (ownedBefore > 0) v += tile.rent[0];
    } else if (tile.type === 'RAILWAY') {
      const ownedBefore = countOwned(s, receiverId, RAILWAY_TILE_IDS) - ownedByReceiver;
      if (ownedBefore > 0) v += RAILWAY_RENT[Math.min(ownedBefore, RAILWAY_TILE_IDS.length) - 1];
    } else if (tile.type === 'UTILITY') {
      const ownedBefore = countOwned(s, receiverId, UTILITY_TILE_IDS) - ownedByReceiver;
      if (ownedBefore > 0) v += UTILITY_MULTIPLIERS[0] * 7;
    }
    value += v;
  }
  for (const def of GROUP_DEFS) {
    const received = tileIds.filter((id) => def.tileIds.includes(id));
    if (!received.length || ownsFullGroupDef(s, receiverId, def)) continue;
    const completes = def.tileIds.every(
      (id) => received.includes(id) || s.props[id]?.ownerId === receiverId,
    );
    if (completes) {
      value += received.reduce<number>(
        (sum, id) => sum + (getTile(id) as OwnableTile).price,
        0,
      );
    }
  }
  return value;
}

export function botTradeCashReserve(s: GameState, playerId: PlayerId): number {
  let maxRent = 0;
  for (const id of OWNABLE_TILE_IDS) {
    const ps = s.props[id];
    if (!ps?.ownerId || ps.ownerId === playerId || ps.mortgaged) continue;
    const rent = calcRent(s, id, 12);
    if (rent > maxRent) maxRent = rent;
  }
  return Math.max(150, maxRent);
}

export interface BotTradeResponseDecision {
  accept: boolean;
  receiveValue: number;
  giveValue: number;
  /** Monopoly premium added to giveValue when the bot would hand over a completed group. */
  premium: number;
  effectiveGiveValue: number;
  ratio: number;
  requiredRatio: number;
  givesMonopoly: boolean;
  receivesMonopoly: boolean;
  /** Label of the first completed group the bot would give away (null when none). */
  monopolyGroupLabel: string | null;
  cashAfter: number;
  reserve: number;
  rejectReason: 'value' | 'reserve' | 'monopoly' | null;
}

/** Stingy monopoly-give thresholds (× effective value = fair + premium). */
const MONOPOLY_GIVE_RATIO: Record<BotLevel, number> = { CASUAL: 1.75, BALANCED: 2.25, SHARK: 3.0 };
/** Lower thresholds when the same trade also completes a set for the bot. */
const MONOPOLY_OWN_SET_RATIO: Record<BotLevel, number> = { CASUAL: 1.0, BALANCED: 1.25, SHARK: 1.5 };

export function evaluateBotTradeResponse(
  s: GameState,
  offer: TradeOffer,
  level: BotLevel,
): BotTradeResponseDecision {
  const botId = offer.toId;
  const bot = s.players.find((p) => p.id === botId);
  const receiveValue = botTradeValue(
    s,
    botId,
    offer.giveTileIds,
    offer.giveCash,
    offer.giveJailCardIds.length,
  );
  const giveValue = botTradeValue(
    s,
    botId,
    offer.getTileIds,
    offer.getCash,
    offer.getJailCardIds.length,
  );
  const settlement = settlementCost(s, offer.giveTileIds, offer.clearMortgages);
  const cashAfter = (bot?.cash ?? 0) + offer.giveCash - offer.getCash - settlement;
  const reserve = botTradeCashReserve(s, botId);
  const completedForProposer = completedGroupsFor(
    s,
    offer.fromId,
    offer.toId,
    offer.giveTileIds,
    offer.getTileIds,
    offer.fromId,
  );
  const givesMonopoly = completedForProposer.length > 0;
  const receivesMonopoly = tradeCompletesGroupFor(
    s,
    offer.fromId,
    offer.toId,
    offer.giveTileIds,
    offer.getTileIds,
    botId,
  );
  const premium = givesMonopoly ? monopolyPremiumFor(s, offer.fromId, offer.getTileIds) : 0;
  const effectiveGiveValue = giveValue + premium;
  const baseRequired = level === 'CASUAL' ? 0.9 : level === 'BALANCED' ? 1.0 : 1.1;
  let requiredRatio = baseRequired;
  if (givesMonopoly) {
    if (level === 'SHARK' && isLeaderOrNearLeader(s, offer.fromId)) {
      // A Shark never feeds a leader (or anyone within 20% of the leader) a monopoly.
      requiredRatio = Number.POSITIVE_INFINITY;
    } else {
      requiredRatio = receivesMonopoly ? MONOPOLY_OWN_SET_RATIO[level] : MONOPOLY_GIVE_RATIO[level];
      // Receiver could build on the set immediately at the base stingy price: demand 300%.
      // Evaluated at that hypothetical price (not the offered cash) so paying more can
      // never switch the floor off and paradoxically lower the required ratio.
      const nonCashReceive = receiveValue - offer.giveCash;
      const hypotheticalGiveCash = Math.max(0, Math.ceil(effectiveGiveValue * requiredRatio) - nonCashReceive);
      if (receiverCanBuildImmediately(s, { ...offer, giveCash: hypotheticalGiveCash })) {
        requiredRatio = Math.max(requiredRatio, 3.0);
      }
    }
  }
  const ratio =
    effectiveGiveValue === 0 ? (receiveValue > 0 ? Infinity : 0) : receiveValue / effectiveGiveValue;
  const reserveOk = cashAfter >= reserve;
  const accept = reserveOk && ratio >= requiredRatio;
  const rejectReason = accept ? null : !reserveOk ? 'reserve' : givesMonopoly ? 'monopoly' : 'value';
  return {
    accept,
    receiveValue,
    giveValue,
    premium,
    effectiveGiveValue,
    ratio,
    requiredRatio,
    givesMonopoly,
    receivesMonopoly,
    monopolyGroupLabel: completedForProposer[0]?.label ?? null,
    cashAfter,
    reserve,
    rejectReason,
  };
}

export function findBotTradeCandidates(s: GameState, botId: PlayerId): BotTradeCandidate[] {
  const bot = s.players.find((p) => p.id === botId);
  if (!bot || bot.bankrupt) return [];
  const out: BotTradeCandidate[] = [];

  for (const def of GROUP_DEFS) {
    const botOwnedTileIds = def.tileIds.filter((id) => s.props[id]?.ownerId === botId);
    if (botOwnedTileIds.length === 0 || botOwnedTileIds.length === def.tileIds.length) continue;
    if (def.tileIds.some((id) => s.props[id]?.mortgaged || s.props[id]?.buildings > 0)) continue;

    const requestedTileIds = def.tileIds.filter((id) => s.props[id]?.ownerId !== botId);
    const targetId = s.props[requestedTileIds[0]]?.ownerId;
    if (!targetId || targetId === botId) continue;
    if (!requestedTileIds.every((id) => s.props[id]?.ownerId === targetId)) continue;
    const target = s.players.find((p) => p.id === targetId);
    if (!target || target.bankrupt) continue;

    out.push({
      groupKey: def.key,
      kind: def.kind,
      label: def.label,
      targetId,
      requestedTileIds,
      botOwnedTileIds,
      completesWithOneSwap: requestedTileIds.length === 1,
      benefit: def.benefit,
    });
  }

  const rankOf = (candidate: BotTradeCandidate): number =>
    GROUP_DEFS.find((def) => def.key === candidate.groupKey)?.rank ?? 99;
  return out.sort(
    (a, b) =>
      Number(b.completesWithOneSwap) - Number(a.completesWithOneSwap) ||
      b.benefit - a.benefit ||
      rankOf(a) - rankOf(b) ||
      a.groupKey.localeCompare(b.groupKey),
  );
}

/** Opening offer ranges for monopoly-seeking proposals (× fair value including premium). */
const MONOPOLY_OPEN_RANGES: Record<BotLevel, readonly [number, number]> = {
  CASUAL: [1.0, 1.15],
  BALANCED: [0.9, 1.05],
  SHARK: [0.7, 0.9],
};

/** Never offer above these ratios (× fair value including premium), even after rejections. */
const PROPOSAL_CAPS: Record<BotLevel, number> = { CASUAL: 1.3, BALANCED: 1.2, SHARK: 1.05 };

/** Effective-ratio cap for a difficulty (exported for tests/UI copy). */
export function botTradeProposalCap(level: BotLevel): number {
  return PROPOSAL_CAPS[level];
}

const PROPOSAL_CHANCE: Record<BotLevel, number> = {
  CASUAL: 25,
  BALANCED: 40,
  SHARK: 60,
};

function spareTilesFor(
  s: GameState,
  botId: PlayerId,
  targetId: PlayerId,
  candidateGroupKey: string,
): number[] {
  return OWNABLE_TILE_IDS.filter((id) => {
    const ps = s.props[id];
    if (ps?.ownerId !== botId || ps.mortgaged || ps.buildings > 0) return false;
    const def = groupDefForTile(id);
    if (def.key === candidateGroupKey) return false;
    if (def.kind === 'COLOUR' && def.tileIds.some((tileId) => s.props[tileId]?.buildings > 0)) return false;
    if (def.tileIds.some((tileId) => tileId !== id && s.props[tileId]?.ownerId === targetId)) return false;
    return true;
  }).sort(
    (a, b) => botTradeValue(s, botId, [a], 0, 0) - botTradeValue(s, botId, [b], 0, 0) || a - b,
  );
}

export function buildBotTradeProposal(
  s: GameState,
  botId: PlayerId,
  level: BotLevel,
  candidate: BotTradeCandidate,
  rng: Rng,
  memory?: BotTradeMemory,
): TradeProposal | null {
  const bot = s.players.find((p) => p.id === botId);
  const target = s.players.find((p) => p.id === candidate.targetId);
  if (!bot || bot.bankrupt || bot.inJail) return null;
  if (!target || target.bankrupt || target.id === botId) return null;

  const def = groupDefByKey(candidate.groupKey);
  if (!def) return null;
  if (candidate.requestedTileIds.some((id) => s.props[id]?.ownerId !== target.id)) return null;
  if (def.tileIds.some((id) => s.props[id]?.mortgaged || s.props[id]?.buildings > 0)) return null;

  // Asked value includes the monopoly premium: the bot is buying a completed set.
  const askedFair = botTradeValue(s, botId, candidate.requestedTileIds, 0, 0);
  const asked = askedFair + monopolyPremiumFor(s, botId, candidate.requestedTileIds);
  if (asked <= 0) return null;

  const [low, high] = MONOPOLY_OPEN_RANGES[level];
  const cap = PROPOSAL_CAPS[level];
  const key = botTradeMemoryKey(botId, target.id, candidate.groupKey);
  const previousRatio = memory?.proposalRatios[key];
  let ratio: number;
  if (previousRatio !== undefined) {
    // Re-proposal after a rejection: raise 10-20% (rng-drawn), never above the cap.
    // A previous offer already at the cap means the bot stops asking for this set.
    if (previousRatio >= cap - 1e-9) return null;
    ratio = Math.min(cap, previousRatio * (1 + (10 + rng.int(11)) / 100));
  } else {
    ratio = low + (rng.int(101) / 100) * (high - low);
  }
  const desired = asked * ratio;

  const reserve = botTradeCashReserve(s, botId);
  const giveCash = Math.min(Math.max(0, bot.cash - reserve), Math.floor(desired));
  const giveTileIds: number[] = [];
  let giveValue = giveCash;
  for (const tileId of spareTilesFor(s, botId, target.id, candidate.groupKey)) {
    if (giveValue >= desired) break;
    giveTileIds.push(tileId);
    giveValue += botTradeValue(s, botId, [tileId], 0, 0);
  }
  if (giveValue < asked * low) return null;
  if (
    tradeCompletesGroupFor(
      s,
      botId,
      target.id,
      giveTileIds,
      candidate.requestedTileIds,
      target.id,
    )
  ) {
    return null;
  }

  return {
    toId: target.id,
    giveTileIds,
    getTileIds: [...candidate.requestedTileIds],
    giveCash,
    getCash: 0,
    giveJailCardIds: [],
    getJailCardIds: [],
    clearMortgages: false,
  };
}

export function canBotProposeTrade(s: GameState, botId: PlayerId, memory: BotTradeMemory): boolean {
  const bot = s.players.find((p) => p.id === botId);
  if (!bot || bot.bankrupt || bot.inJail) return false;
  if (s.round < 4) return false;
  if (s.players.filter((p) => !p.bankrupt).length < 2) return false;
  if (s.tradeOffer || s.auction || s.debtQueue.length > 0) return false;
  if (s.phase.kind !== 'AWAIT_ROLL' && s.phase.kind !== 'AWAIT_END') return false;
  if (s.players[s.currentIdx]?.id !== botId) return false;
  if (bot.cash < botTradeCashReserve(s, botId)) return false;
  if (memory.lastProposalTurn[botId] === s.turnNumber) return false;
  if (s.round <= (memory.backoffUntilRound[botId] ?? 0)) return false;
  return true;
}

export function findNextBotTradeProposal(
  s: GameState,
  botIds: ReadonlySet<PlayerId>,
  levelOf: (id: PlayerId) => BotLevel,
  rng: Rng,
  memory: BotTradeMemory,
): Action | null {
  const current = s.players[s.currentIdx];
  if (!current || !botIds.has(current.id)) return null;
  if (!canBotProposeTrade(s, current.id, memory)) return null;

  const level = levelOf(current.id);
  if (rng.int(100) >= PROPOSAL_CHANCE[level]) return null;

  for (const candidate of findBotTradeCandidates(s, current.id)) {
    const key = botTradeMemoryKey(current.id, candidate.targetId, candidate.groupKey);
    if (s.round <= (memory.cooldownUntilRound[key] ?? 0)) continue;
    const offer = buildBotTradeProposal(s, current.id, level, candidate, rng, memory);
    if (!offer) continue;
    // Remember the actual effective ratio so a rejection re-proposes 10-20% higher.
    const asked =
      botTradeValue(s, current.id, candidate.requestedTileIds, 0, 0) +
      monopolyPremiumFor(s, current.id, candidate.requestedTileIds);
    const given = botTradeValue(s, current.id, offer.giveTileIds, offer.giveCash, offer.giveJailCardIds.length);
    if (asked > 0) memory.proposalRatios[key] = given / asked;
    return { type: 'PROPOSE_TRADE', playerId: current.id, offer };
  }
  return null;
}

export function botTradeGroupKey(offer: TradeOffer | TradeProposal): string {
  const first = offer.getTileIds[0] ?? offer.giveTileIds[0];
  return first === undefined ? 'UNKNOWN' : groupDefForTile(first).key;
}

export function recordBotTradeProposal(memory: BotTradeMemory, s: GameState, fromId: PlayerId): void {
  memory.lastProposalTurn[fromId] = s.turnNumber;
}

export function recordBotTradeRejection(
  memory: BotTradeMemory,
  s: GameState,
  fromId: PlayerId,
  toId: PlayerId,
  groupKey: string,
): void {
  const key = botTradeMemoryKey(fromId, toId, groupKey);
  memory.cooldownUntilRound[key] = s.round + 5;
  const streak = (memory.rejectionStreak[fromId] ?? 0) + 1;
  if (streak >= 2) {
    memory.backoffUntilRound[fromId] = s.round + 8;
    memory.rejectionStreak[fromId] = 0;
  } else {
    memory.rejectionStreak[fromId] = streak;
  }
}

export function noteBotTradeResolution(
  memory: BotTradeMemory,
  previousState: GameState,
  events: readonly GameEvent[],
): void {
  const offer = previousState.tradeOffer;
  if (!offer) return;
  for (const event of events) {
    if (event.type === 'TRADE_DECLINED' && event.by === 'RECIPIENT' && event.fromId === offer.fromId && event.reason !== 'COUNTERED') {
      recordBotTradeRejection(memory, previousState, offer.fromId, offer.toId, botTradeGroupKey(offer));
    } else if (event.type === 'TRADE_EXECUTED' && event.fromId === offer.fromId) {
      const key = botTradeMemoryKey(offer.fromId, offer.toId, botTradeGroupKey(offer));
      delete memory.cooldownUntilRound[key];
      delete memory.proposalRatios[key];
      memory.rejectionStreak[offer.fromId] = 0;
    }
  }
}
