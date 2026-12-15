import { DESI_CARDS, HOUSE_SUPPLY, HOTEL_SUPPLY } from '../data/boardData.ts';
import type { GameCard } from '../data/boardData.ts';
import { createChaosState } from './chaos.ts';
import { startingCashFor } from './gameModes.ts';
import { OWNABLE_TILE_IDS } from './rent.ts';
import { shuffle } from './rng.ts';
import { createGameStats, recordTurn } from './stats.ts';
import { migrateHouseRules } from './types.ts';
import type { DeckName, GameEvent, GameState, HouseRules, Player, PlayerId, PropertyState, Rng } from './types.ts';

export interface PlayerSetup {
  id: PlayerId;
  name: string;
  tokenId: string;
  color: string;
  isBot?: boolean;
}

export interface GameConfig {
  players: PlayerSetup[];
  houseRules?: Partial<HouseRules>;
  /** Lobby-created cards (already validated). */
  customCards?: GameCard[];
  /** Keep the given seating instead of rolling for turn order (tests, hot-seat). */
  keepOrder?: boolean;
}

/** Everyone rolls; highest first. Players tied on a total re-roll among themselves. */
function orderByRolls(ids: PlayerId[], rng: Rng, events: GameEvent[]): PlayerId[] {
  if (ids.length <= 1) return ids;
  const rolls = ids.map((playerId) => ({ playerId, total: rng.int(6) + 1 + rng.int(6) + 1 }));
  events.push({ type: 'OPENING_ROLLS', rolls });
  const totals = [...new Set(rolls.map((r) => r.total))].sort((a, b) => b - a);
  return totals.flatMap((t) => orderByRolls(rolls.filter((r) => r.total === t).map((r) => r.playerId), rng, events));
}

export function createGame(config: GameConfig, rng: Rng): { state: GameState; events: GameEvent[] } {
  if (config.players.length < 2 || config.players.length > 6) throw new Error('Need 2–6 players');
  const events: GameEvent[] = [];
  const houseRules: HouseRules = migrateHouseRules(config.houseRules ?? {});
  const startingCash = startingCashFor(houseRules.gameMode);

  const order = config.keepOrder
    ? config.players.map((p) => p.id)
    : orderByRolls(config.players.map((p) => p.id), rng, events);
  const players: Player[] = order.map((id) => {
    const p = config.players.find((x) => x.id === id)!;
    return {
      id,
      name: p.name,
      tokenId: p.tokenId,
      color: p.color,
      isBot: p.isBot ?? false,
      cash: startingCash,
      position: 0,
      inJail: false,
      jailTurns: 0,
      jailCards: [],
      bankrupt: false,
      interestDebt: 0,
    };
  });

  const allCards = [...DESI_CARDS, ...(config.customCards ?? [])];
  const cards: Record<string, GameCard> = {};
  for (const c of allCards) cards[c.id] = c;
  const deckOf = (deck: DeckName) => ({
    draw: shuffle(allCards.filter((c) => c.deck === deck).map((c) => c.id), rng),
    discard: [] as string[],
  });

  const props: Record<number, PropertyState> = {};
  for (const id of OWNABLE_TILE_IDS) props[id] = { ownerId: null, mortgaged: false, buildings: 0 };

  const state: GameState = {
    houseRules,
    players,
    currentIdx: 0,
    turnNumber: 1,
    round: 1,
    phase: { kind: 'AWAIT_ROLL' },
    after: 'SETTLE',
    turn: { doubles: 0, extraRoll: false, lastDice: null, pendingMove: 0, buildsThisTurn: {} },
    props,
    houseSupply: HOUSE_SUPPLY,
    hotelSupply: HOTEL_SUPPLY,
    decks: { CHANCE: deckOf('CHANCE'), COMMUNITY_CHEST: deckOf('COMMUNITY_CHEST') },
    cards,
    auction: null,
    auctionQueue: [],
    debtQueue: [],
    tradeOffer: null,
    tradeSeq: 0,
    bankruptcyOrder: [],
    bankFlow: 0,
    stats: createGameStats(players.map((p) => p.id)),
    chaos: createChaosState(rng.int(0x7fffffff)),
  };
  recordTurn(state, players[0].id);
  events.push({ type: 'TURN_STARTED', playerId: players[0].id });
  return { state, events };
}
