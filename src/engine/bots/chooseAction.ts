import {
  COLOR_GROUPS,
  RAILWAY_RENT,
  UTILITY_MULTIPLIERS,
  formatMoney,
  getTile,
} from '../../data/boardData.ts';
import type { ColorGroup, OwnableTile, PropertyTile } from '../../data/boardData.ts';
import { jailBailFor } from '../chaos.ts';
import { getLegalActions } from '../legal.ts';
import { createBotTradeMemory, evaluateBotTradeResponse, findNextBotTradeProposal } from './tradeBot.ts';
import type { BotTradeMemory } from './tradeBot.ts';
import type { Action, GameState, PlayerId, Rng } from '../types.ts';

export type BotLevel = 'CASUAL' | 'BALANCED' | 'SHARK';

export const BOT_LEVELS: BotLevel[] = ['CASUAL', 'BALANCED', 'SHARK'];

interface Profile {
  buyReserve: number;
  buyChance: number;
  bidFactor: number;
  buildBuffer: number;
  buildWhenFlush: number;
}

const PROFILES: Record<BotLevel, Profile> = {
  CASUAL: { buyReserve: 0, buyChance: 60, bidFactor: 0.8, buildBuffer: 500, buildWhenFlush: 1000 },
  BALANCED: { buyReserve: 200, buyChance: 85, bidFactor: 1, buildBuffer: 300, buildWhenFlush: 700 },
  SHARK: { buyReserve: 0, buyChance: 100, bidFactor: 1.35, buildBuffer: 150, buildWhenFlush: 400 },
};

function tilePrice(tileId: number): number {
  return (getTile(tileId) as OwnableTile).price;
}

function groupProgress(s: GameState, playerId: PlayerId, group: ColorGroup): number {
  return COLOR_GROUPS[group].tileIds.filter((id) => s.props[id].ownerId === playerId).length;
}

function wouldCompleteSet(s: GameState, playerId: PlayerId, tileId: number): boolean {
  const tile = getTile(tileId);
  if (tile.type !== 'PROPERTY') return false;
  const info = COLOR_GROUPS[tile.colorGroup];
  return info.tileIds.every((id) => id === tileId || s.props[id].ownerId === playerId);
}

function blocksOpponent(s: GameState, playerId: PlayerId, tileId: number): boolean {
  const tile = getTile(tileId);
  if (tile.type !== 'PROPERTY') return false;
  const info = COLOR_GROUPS[tile.colorGroup];
  return info.tileIds.some((id) => {
    const owner = s.props[id].ownerId;
    return owner !== null && owner !== playerId && groupProgress(s, owner, tile.colorGroup) === info.size - 1;
  });
}

/** How much a bot is willing to pay in an auction for a tile. */
export function maxBid(s: GameState, playerId: PlayerId, tileId: number, level: BotLevel): number {
  const profile = PROFILES[level];
  const player = s.players.find((p) => p.id === playerId);
  if (!player) return 0;
  const price = tilePrice(tileId);
  let value = price * profile.bidFactor;
  if (level === 'SHARK') {
    if (wouldCompleteSet(s, playerId, tileId)) value = price * 1.9;
    else if (blocksOpponent(s, playerId, tileId)) value = price * 1.5;
  } else if (level === 'BALANCED' && wouldCompleteSet(s, playerId, tileId)) {
    value = price * 1.2;
  }
  return Math.min(player.cash, Math.floor(value));
}

function shouldBuy(s: GameState, playerId: PlayerId, tileId: number, level: BotLevel, rng: Rng): boolean {
  const profile = PROFILES[level];
  const player = s.players.find((p) => p.id === playerId);
  if (!player) return false;
  const price = tilePrice(tileId);
  if (player.cash < price) return false;
  if (level === 'SHARK') {
    if (wouldCompleteSet(s, playerId, tileId)) return true;
    if (blocksOpponent(s, playerId, tileId)) return true;
  }
  if (level === 'BALANCED') {
    if (wouldCompleteSet(s, playerId, tileId)) return player.cash - price >= 50;
    return player.cash - price >= profile.buyReserve;
  }
  if (player.cash - price < profile.buyReserve) return false;
  return rng.int(100) < profile.buyChance;
}

function buildPreference(s: GameState, tileId: number): number {
  const tile = getTile(tileId) as PropertyTile;
  const ps = s.props[tileId];
  let score = 0;
  if (ps.buildings === 4) score += 1000; // finish a hotel
  const others = COLOR_GROUPS[tile.colorGroup].tileIds.filter((id) => id !== tileId);
  const min = Math.min(...others.map((id) => s.props[id].buildings));
  if (ps.buildings <= min) score += 50; // keeps the set even
  score += tile.rent[Math.min(ps.buildings + 1, 5)] / 10;
  return score;
}

function chooseManageAction(s: GameState, playerId: PlayerId, level: BotLevel): Action | null {
  const legal = getLegalActions(s, playerId);
  const player = s.players.find((p) => p.id === playerId);
  if (!player) return null;
  const profile = PROFILES[level];

  const builds = legal.filter((a): a is Extract<Action, { type: 'BUILD' }> => a.type === 'BUILD');
  if (builds.length > 0) {
    const worth = builds.filter((a) => player.cash >= (getTile(a.tileId) as PropertyTile).houseCost + profile.buildBuffer);
    const threshold = level === 'CASUAL' ? profile.buildWhenFlush : 0;
    if (worth.length > 0 && (level !== 'CASUAL' || player.cash > profile.buildWhenFlush)) {
      if (level === 'SHARK' || player.cash > threshold) {
        return worth.sort((a, b) => buildPreference(s, b.tileId) - buildPreference(s, a.tileId))[0];
      }
    }
  }

  const unmortgages = legal.filter((a) => a.type === 'UNMORTGAGE');
  if (unmortgages.length > 0 && player.cash > 500) return unmortgages[0];
  return null;
}

/** Picks a legal action for a bot, or null if the bot has nothing to do right now. */
export function chooseBotAction(
  s: GameState,
  playerId: PlayerId,
  level: BotLevel,
  rng: Rng,
): Action | null {
  const player = s.players.find((p) => p.id === playerId);
  if (!player || player.bankrupt || s.phase.kind === 'GAME_OVER') return null;
  const ph = s.phase;
  const legal = getLegalActions(s, playerId);
  const of = (t: Action['type']) => legal.filter((a) => a.type === t);
  const isCur = s.players[s.currentIdx].id === playerId;

  if (ph.kind === 'AUCTION') {
    const au = s.auction;
    if (!au || au.passed.includes(playerId) || au.highBidderId === playerId) return null;
    const bid = of('BID')[0] as Extract<Action, { type: 'BID' }> | undefined;
    const pass = of('AUCTION_PASS')[0];
    if (!bid) return pass ?? null;
    if (bid.amount <= maxBid(s, playerId, au.tileId, level)) return bid;
    return pass ?? null;
  }

  if (ph.kind === 'DEBT') {
    if (s.debtQueue[0]?.debtorId !== playerId) return null;
    const sells = of('SELL_BUILDING');
    if (sells.length > 0) return sells[0];
    const mortgages = of('MORTGAGE');
    if (mortgages.length > 0) return mortgages[0];
    return of('DECLARE_BANKRUPTCY')[0] ?? null;
  }

  if (ph.kind === 'AWAIT_BUY') {
    if (!isCur) return null;
    if (shouldBuy(s, playerId, ph.tileId, level, rng)) return of('BUY')[0] ?? null;
    return of('PASS_BUY')[0] ?? null;
  }

  if (ph.kind === 'AWAIT_ROLL') {
    if (!isCur) return null;
    if (player.inJail) {
      if (player.jailCards.length > 0) return of('USE_JAIL_CARD')[0] ?? null;
      if (level !== 'CASUAL' && player.cash >= jailBailFor(s) + 100) return of('PAY_BAIL')[0] ?? null;
    }
    const manage = level === 'SHARK' ? chooseManageAction(s, playerId, level) : null;
    if (manage) return manage;
    return of('ROLL_DICE')[0] ?? null;
  }

  if (ph.kind === 'AWAIT_END') {
    if (!isCur) return null;
    const manage = chooseManageAction(s, playerId, level);
    if (manage) return manage;
    return of('END_TURN')[0] ?? null;
  }

  return null;
}

/** Finds the next bot that needs to act, in a deterministic order. */
export function nextBotAction(
  s: GameState,
  botIds: ReadonlySet<PlayerId>,
  levelOf: (id: PlayerId) => BotLevel,
  rng: Rng,
  memory: BotTradeMemory = createBotTradeMemory(),
): Action | null {
  if (s.phase.kind === 'GAME_OVER') return null;

  if (s.tradeOffer && botIds.has(s.tradeOffer.toId)) {
    const toId = s.tradeOffer.toId;
    const offer = s.tradeOffer;
    const decision = evaluateBotTradeResponse(s, offer, levelOf(toId));
    if (decision.accept) return { type: 'ACCEPT_TRADE', playerId: toId };
    // Bots only accept or decline — they never counter (humans counter from the panel).
    const proposerName = s.players.find((p) => p.id === offer.fromId)?.name ?? 'the proposer';
    const reasonText =
      decision.rejectReason === 'monopoly'
        ? decision.monopolyGroupLabel
          ? `that would give ${proposerName} ${decision.monopolyGroupLabel}`
          : 'Not enough for a full set'
        : decision.rejectReason === 'reserve'
          ? 'Needs to keep a cash reserve'
          : 'Not worth it';
    return { type: 'DECLINE_TRADE', playerId: toId, reasonCode: 'BOT_DECLINED', reasonText };
  }

  if (s.phase.kind === 'AUCTION') {
    for (const p of s.players) {
      if (!botIds.has(p.id)) continue;
      const action = chooseBotAction(s, p.id, levelOf(p.id), rng);
      if (action) return action;
    }
    return null;
  }

  if (s.phase.kind === 'DEBT') {
    const debtor = s.debtQueue[0]?.debtorId;
    if (debtor && botIds.has(debtor)) return chooseBotAction(s, debtor, levelOf(debtor), rng);
    return null;
  }

  const cur = s.players[s.currentIdx];
  if (!botIds.has(cur.id)) return null;

  if (
    s.tradeOffer &&
    botIds.has(s.tradeOffer.fromId) &&
    !botIds.has(s.tradeOffer.toId) &&
    (s.phase.kind === 'AWAIT_ROLL' || s.phase.kind === 'AWAIT_BUY' || s.phase.kind === 'AWAIT_END')
  ) {
    return null;
  }

  const proposal = findNextBotTradeProposal(s, botIds, levelOf, rng, memory);
  if (proposal) return proposal;

  return chooseBotAction(s, cur.id, levelOf(cur.id), rng);
}

/** Describes a tile's value for the UI/bot debug. */
export function tileValueLabel(tileId: number): string {
  const tile = getTile(tileId);
  if (tile.type === 'RAILWAY') return `Rent ${formatMoney(RAILWAY_RENT[0])}–${formatMoney(RAILWAY_RENT[3])}`;
  if (tile.type === 'UTILITY') return `Rent ${UTILITY_MULTIPLIERS[0]}×/10× dice`;
  if (tile.type === 'PROPERTY') return `Base rent ${formatMoney(tile.rent[0])}`;
  return '';
}
