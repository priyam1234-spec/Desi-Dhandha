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
import { OWNABLE_TILE_IDS, calcRent, countOwned } from '../rent.ts';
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
}

export function createBotTradeMemory(): BotTradeMemory {
  return { lastProposalTurn: {}, cooldownUntilRound: {}, backoffUntilRound: {}, rejectionStreak: {} };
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

export function tradeCompletesGroupFor(
  s: GameState,
  fromId: PlayerId,
  toId: PlayerId,
  giveTileIds: readonly number[],
  getTileIds: readonly number[],
  playerId: PlayerId,
): boolean {
  const afterOwner = (tileId: number): PlayerId | null => {
    if (giveTileIds.includes(tileId)) return toId;
    if (getTileIds.includes(tileId)) return fromId;
    return s.props[tileId]?.ownerId ?? null;
  };
  return GROUP_DEFS.some((def) => {
    if (ownsFullGroupDef(s, playerId, def)) return false;
    return def.tileIds.every((id) => afterOwner(id) === playerId);
  });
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
  ratio: number;
  requiredRatio: number;
  givesMonopoly: boolean;
  receivesMonopoly: boolean;
  cashAfter: number;
  reserve: number;
  rejectReason: 'value' | 'reserve' | 'monopoly' | null;
}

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
  const settlement = offer.giveTileIds.reduce<number>((sum, id) => {
    if (!s.props[id]?.mortgaged) return sum;
    const mortgageValue = (getTile(id) as OwnableTile).mortgageValue;
    return sum + (offer.clearMortgages ? unmortgageCost(mortgageValue) : mortgageInterest(mortgageValue));
  }, 0);
  const cashAfter = (bot?.cash ?? 0) + offer.giveCash - offer.getCash - settlement;
  const reserve = botTradeCashReserve(s, botId);
  const givesMonopoly = tradeCompletesGroupFor(
    s,
    offer.fromId,
    offer.toId,
    offer.giveTileIds,
    offer.getTileIds,
    offer.fromId,
  );
  const receivesMonopoly = tradeCompletesGroupFor(
    s,
    offer.fromId,
    offer.toId,
    offer.giveTileIds,
    offer.getTileIds,
    botId,
  );
  const baseRequired = level === 'CASUAL' ? 0.9 : level === 'BALANCED' ? 1.0 : 1.1;
  const requiredRatio = givesMonopoly && !receivesMonopoly ? Math.max(baseRequired, 1.5) : baseRequired;
  const ratio = giveValue === 0 ? (receiveValue > 0 ? Infinity : 0) : receiveValue / giveValue;
  const reserveOk = cashAfter >= reserve;
  const accept = reserveOk && ratio >= requiredRatio;
  const rejectReason = accept
    ? null
    : !reserveOk
      ? 'reserve'
      : givesMonopoly && !receivesMonopoly && ratio < 1.5
        ? 'monopoly'
        : 'value';
  return {
    accept,
    receiveValue,
    giveValue,
    ratio,
    requiredRatio,
    givesMonopoly,
    receivesMonopoly,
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

const FAIRNESS_RANGES: Record<BotLevel, readonly [number, number]> = {
  CASUAL: [1.1, 1.3],
  BALANCED: [0.95, 1.1],
  SHARK: [0.75, 0.95],
};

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
): TradeProposal | null {
  const bot = s.players.find((p) => p.id === botId);
  const target = s.players.find((p) => p.id === candidate.targetId);
  if (!bot || bot.bankrupt || bot.inJail) return null;
  if (!target || target.bankrupt || target.id === botId) return null;

  const def = groupDefByKey(candidate.groupKey);
  if (!def) return null;
  if (candidate.requestedTileIds.some((id) => s.props[id]?.ownerId !== target.id)) return null;
  if (def.tileIds.some((id) => s.props[id]?.mortgaged || s.props[id]?.buildings > 0)) return null;

  const [low, high] = FAIRNESS_RANGES[level];
  const ratio = low + (rng.int(101) / 100) * (high - low);
  const askedValue = botTradeValue(s, botId, candidate.requestedTileIds, 0, 0);
  if (askedValue <= 0) return null;
  const desired = askedValue * ratio;

  const reserve = botTradeCashReserve(s, botId);
  const giveCash = Math.min(Math.max(0, bot.cash - reserve), Math.floor(desired));
  const giveTileIds: number[] = [];
  let giveValue = giveCash;
  for (const tileId of spareTilesFor(s, botId, target.id, candidate.groupKey)) {
    if (giveValue >= desired) break;
    giveTileIds.push(tileId);
    giveValue += botTradeValue(s, botId, [tileId], 0, 0);
  }
  if (giveValue < askedValue * low) return null;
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
    const offer = buildBotTradeProposal(s, current.id, level, candidate, rng);
    if (!offer) continue;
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
    if (event.type === 'TRADE_DECLINED' && event.by === 'RECIPIENT' && event.fromId === offer.fromId) {
      recordBotTradeRejection(memory, previousState, offer.fromId, offer.toId, botTradeGroupKey(offer));
    } else if (event.type === 'TRADE_EXECUTED' && event.fromId === offer.fromId) {
      const key = botTradeMemoryKey(offer.fromId, offer.toId, botTradeGroupKey(offer));
      delete memory.cooldownUntilRound[key];
      memory.rejectionStreak[offer.fromId] = 0;
    }
  }
}
