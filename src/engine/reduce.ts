import {
  BOARD_SIZE,
  COLOR_GROUPS,
  DOUBLES_TO_JAIL,
  JAIL_TILE_ID,
  MAX_JAIL_TURNS,
  MUTATOR_AMOUNTS,
  RAILWAY_TILE_IDS,
  UTILITY_MULTIPLIERS,
  UTILITY_TILE_IDS,
  formatMoney,
  getTile,
  minimumNextBid,
  mortgageInterest,
  unmortgageCost,
} from '../data/boardData.ts';
import type { GameCard, NearestRentRule, OwnableTile, PropertyTile } from '../data/boardData.ts';
import { chaosAffectedTilesForInstant, chaosOf, getChaosAffectedTiles, goSalaryFor, isChaosRound, jailBailFor, pickChaosEvent, planChaosInstant } from './chaos.ts';
import { checkBuild, checkMortgage, checkSell, checkUnmortgage, planSell, sellUnit } from './manage.ts';
import { freeParkingPotOf, hasMutator, jackpotActive, pickHotPropertyTile } from './mutators.ts';
import { OWNABLE_TILE_IDS, applyAllRentMultipliers, calcBaseRent, calcRent, netWorth } from './rent.ts';
import { shuffle } from './rng.ts';
import { computeGameOverResult, migrateGameState } from './standings.ts';
import { recordNetWorthRound, recordRent, recordTurn } from './stats.ts';
import type {
  Action,
  DeckName,
  Debt,
  GameEvent,
  GameState,
  Payee,
  PaymentReason,
  Player,
  PlayerId,
  ReduceResult,
  Rng,
  TradeEndReason,
  TradeOffer,
  TradeProposal,
} from './types.ts';

/**
 * The only way state changes. Pure from the caller's view: the input state is never mutated;
 * illegal actions return { error } with the state unchanged. Internal bugs throw.
 */
export function reduce(
  state: GameState,
  action: Action,
  rng: Rng,
  opts?: { trackStats?: boolean },
): ReduceResult {
  const c: Ctx = { s: structuredClone(migrateGameState(state)), ev: [], rng, trackStats: opts?.trackStats ?? true };
  const error = apply(c, action);
  if (error) return { state, events: [], error };
  return { state: c.s, events: c.ev };
}

interface Ctx {
  s: GameState;
  ev: GameEvent[];
  rng: Rng;
  trackStats: boolean;
}

const cur = (c: Ctx): Player => c.s.players[c.s.currentIdx];
const pl = (c: Ctx, id: PlayerId): Player => c.s.players.find((p) => p.id === id)!;
const active = (c: Ctx): Player[] => c.s.players.filter((p) => !p.bankrupt);
const debtTotal = (d: Debt): number => d.payments.reduce((n, p) => n + p.amount, 0);

// ───────────────────────────── trades ─────────────────────────────

function tileTradeError(s: GameState, tileId: number, ownerId: PlayerId): string | null {
  const ps = s.props[tileId];
  if (!ps) return `Invalid tile ${tileId}`;
  if (ps.ownerId !== ownerId) return 'You can only trade properties you own';
  const tile = getTile(tileId);
  if (tile.type === 'PROPERTY' && COLOR_GROUPS[tile.colorGroup].tileIds.some((id) => s.props[id].buildings > 0)) {
    return `${tile.name} has buildings in its colour set`;
  }
  return null;
}

function mortgageSettlementCost(s: GameState, tileIds: number[], clear: boolean): number {
  return tileIds.reduce((n, id) => {
    if (!s.props[id]?.mortgaged) return n;
    const mv = (getTile(id) as OwnableTile).mortgageValue;
    return n + (clear ? unmortgageCost(mv) : mortgageInterest(mv));
  }, 0);
}

function validateTrade(
  s: GameState,
  fromId: PlayerId,
  offer: TradeProposal,
  checkOpenOffer: boolean,
  skipTurnCheck = false,
): string | null {
  const from = s.players.find((p) => p.id === fromId);
  const to = s.players.find((p) => p.id === offer.toId);
  if (!from || from.bankrupt) return 'Not an active player';
  if (!to || to.bankrupt) return 'Invalid trade partner';
  if (from.id === to.id) return 'You cannot trade with yourself';

  const k = s.phase.kind;
  if (k === 'AUCTION' || k === 'DEBT' || k === 'GAME_OVER' || k === 'RESOLVING') return 'Trades are not allowed right now';
  if (!skipTurnCheck && !s.houseRules.tradingAnytime && s.players[s.currentIdx].id !== fromId) return 'Trades can only be proposed on your own turn';
  if (checkOpenOffer && s.tradeOffer) return 'There is already an open trade offer';

  for (const v of [offer.giveCash, offer.getCash]) {
    if (!Number.isInteger(v) || v < 0) return 'Cash amounts must be whole, non-negative numbers';
  }
  if (from.cash < offer.giveCash) return `${from.name} cannot cover the cash offered`;
  if (to.cash < offer.getCash) return `${to.name} cannot cover the cash requested`;

  const give = offer.giveTileIds;
  const get = offer.getTileIds;
  if (new Set(give).size !== give.length || new Set(get).size !== get.length) return 'Duplicate properties in the trade';
  if (give.some((id) => get.includes(id))) return 'A property cannot move both ways';
  for (const id of give) {
    const err = tileTradeError(s, id, from.id);
    if (err) return err;
  }
  for (const id of get) {
    const err = tileTradeError(s, id, to.id);
    if (err) return err;
  }

  const giveCards = offer.giveJailCardIds;
  const getCards = offer.getJailCardIds;
  if (new Set(giveCards).size !== giveCards.length || new Set(getCards).size !== getCards.length) return 'Duplicate Thana cards in the trade';
  if (giveCards.some((id) => getCards.includes(id))) return 'A Thana card cannot move both ways';
  if (giveCards.some((id) => !from.jailCards.includes(id))) return `${from.name} does not hold that Thana card`;
  if (getCards.some((id) => !to.jailCards.includes(id))) return `${to.name} does not hold that Thana card`;

  const empty =
    give.length === 0 &&
    get.length === 0 &&
    giveCards.length === 0 &&
    getCards.length === 0 &&
    offer.giveCash === 0 &&
    offer.getCash === 0;
  if (empty) return 'The trade is empty';

  const fromNet = from.cash + offer.getCash - offer.giveCash;
  const toNet = to.cash + offer.giveCash - offer.getCash;
  if (fromNet < mortgageSettlementCost(s, get, offer.clearMortgages)) return `${from.name} cannot afford the mortgage costs`;
  if (toNet < mortgageSettlementCost(s, give, offer.clearMortgages)) return `${to.name} cannot afford the mortgage costs`;

  return null;
}

function proposeTrade(c: Ctx, player: Player, offer: TradeProposal): string | null {
  const err = validateTrade(c.s, player.id, offer, true);
  if (err) return err;
  c.s.tradeSeq += 1;
  c.s.tradeOffer = { ...offer, id: c.s.tradeSeq, fromId: player.id };
  c.ev.push({ type: 'TRADE_PROPOSED', fromId: player.id, toId: offer.toId });
  return null;
}

/** Ends the open offer with a reason code (single path for decline/cancel/expire/turn-end/bankruptcy/counter). */
function endTradeOffer(c: Ctx, by: 'RECIPIENT' | 'PROPOSER', reason: TradeEndReason, reasonText?: string): void {
  const offer = c.s.tradeOffer;
  if (!offer) return;
  c.ev.push({ type: 'TRADE_DECLINED', fromId: offer.fromId, toId: offer.toId, by, reason, ...(reasonText ? { reasonText } : {}) });
  c.s.tradeOffer = null;
}

/** Asset/cash/card side of trade validation only (no turn/phase/open-offer rules) — used at accept time. */
function tradeAssetsValid(s: GameState, offer: TradeOffer): boolean {
  const from = s.players.find((p) => p.id === offer.fromId);
  const to = s.players.find((p) => p.id === offer.toId);
  if (!from || from.bankrupt || !to || to.bankrupt || from.id === to.id) return false;
  if (!Number.isInteger(offer.giveCash) || offer.giveCash < 0 || !Number.isInteger(offer.getCash) || offer.getCash < 0) return false;
  if (from.cash < offer.giveCash || to.cash < offer.getCash) return false;
  const give = offer.giveTileIds;
  const get = offer.getTileIds;
  if (new Set(give).size !== give.length || new Set(get).size !== get.length) return false;
  if (give.some((id) => get.includes(id))) return false;
  if (give.some((id) => tileTradeError(s, id, from.id))) return false;
  if (get.some((id) => tileTradeError(s, id, to.id))) return false;
  const giveCards = offer.giveJailCardIds;
  const getCards = offer.getJailCardIds;
  if (new Set(giveCards).size !== giveCards.length || new Set(getCards).size !== getCards.length) return false;
  if (giveCards.some((id) => getCards.includes(id))) return false;
  if (giveCards.some((id) => !from.jailCards.includes(id))) return false;
  if (getCards.some((id) => !to.jailCards.includes(id))) return false;
  const empty =
    give.length === 0 && get.length === 0 && giveCards.length === 0 && getCards.length === 0 && offer.giveCash === 0 && offer.getCash === 0;
  if (empty) return false;
  const fromNet = from.cash + offer.getCash - offer.giveCash;
  const toNet = to.cash + offer.giveCash - offer.getCash;
  if (fromNet < mortgageSettlementCost(s, get, offer.clearMortgages)) return false;
  if (toNet < mortgageSettlementCost(s, give, offer.clearMortgages)) return false;
  return true;
}

function counterTrade(c: Ctx, player: Player, offer: TradeProposal): string | null {
  const s = c.s;
  const prev = s.tradeOffer;
  if (!prev || prev.toId !== player.id) return 'There is no trade offer for you to counter';
  if ((prev.counterCount ?? 0) >= 1) return 'This offer has already been countered once';
  if (offer.toId !== prev.fromId) return 'A counter-offer must go to the original proposer';
  const k = s.phase.kind;
  if (k !== 'AWAIT_ROLL' && k !== 'AWAIT_BUY' && k !== 'AWAIT_END') return 'Trades are not allowed right now';
  const err = validateTrade(s, player.id, offer, false, true);
  if (err) return err;
  endTradeOffer(c, 'RECIPIENT', 'COUNTERED');
  s.tradeSeq += 1;
  s.tradeOffer = { ...offer, id: s.tradeSeq, fromId: player.id, counterCount: (prev.counterCount ?? 0) + 1 };
  c.ev.push({ type: 'TRADE_COUNTERED', fromId: player.id, toId: prev.fromId });
  return null;
}

function executeTrade(c: Ctx, offer: TradeOffer): string | null {
  const s = c.s;
  const err = validateTrade(s, offer.fromId, offer, false, true);
  if (err) return err;
  const from = pl(c, offer.fromId);
  const to = pl(c, offer.toId);

  if (offer.giveCash > 0) transfer(c, from.id, to.id, offer.giveCash, 'TRADE');
  if (offer.getCash > 0) transfer(c, to.id, from.id, offer.getCash, 'TRADE');

  for (const id of offer.giveTileIds) s.props[id].ownerId = to.id;
  for (const id of offer.getTileIds) s.props[id].ownerId = from.id;

  const settleMortgages = (receiver: Player, ids: number[]) => {
    for (const id of ids) {
      const ps = s.props[id];
      if (!ps.mortgaged) continue;
      const mv = (getTile(id) as OwnableTile).mortgageValue;
      if (offer.clearMortgages) {
        transfer(c, receiver.id, 'BANK', unmortgageCost(mv), 'UNMORTGAGE');
        ps.mortgaged = false;
      } else {
        transfer(c, receiver.id, 'BANK', mortgageInterest(mv), 'INTEREST');
      }
    }
  };
  settleMortgages(to, offer.giveTileIds);
  settleMortgages(from, offer.getTileIds);

  if (offer.giveJailCardIds.length > 0) {
    from.jailCards = from.jailCards.filter((id) => !offer.giveJailCardIds.includes(id));
    to.jailCards.push(...offer.giveJailCardIds);
  }
  if (offer.getJailCardIds.length > 0) {
    to.jailCards = to.jailCards.filter((id) => !offer.getJailCardIds.includes(id));
    from.jailCards.push(...offer.getJailCardIds);
  }

  s.tradeOffer = null;
  c.ev.push({ type: 'TRADE_EXECUTED', fromId: from.id, toId: to.id });
  return null;
}

// ───────────────────────────── money ─────────────────────────────

function transfer(c: Ctx, from: Payee, to: Payee, amount: number, reason: PaymentReason): void {
  if (amount <= 0) return;
  if (from === 'BANK') c.s.bankFlow += amount;
  else {
    const p = pl(c, from);
    if (p.cash < amount) throw new Error(`${p.name} cannot afford ${amount} (${reason})`);
    p.cash -= amount;
  }
  if (to === 'BANK') c.s.bankFlow -= amount;
  else pl(c, to).cash += amount;
  // Free Parking Jackpot: taxes, bank-bound card fines and bail fill the pot
  // (still inside bankFlow accounting) instead of vanishing. Chaos event
  // payments (reason CHAOS) and every other bank payment are excluded.
  if (
    to === 'BANK' &&
    jackpotActive(c.s.houseRules) &&
    (reason === 'TAX' || reason === 'CARD' || reason === 'BAIL')
  ) {
    c.s.freeParkingPot = freeParkingPotOf(c.s) + amount;
  }
  if (c.trackStats && reason === 'RENT' && from !== 'BANK' && to !== 'BANK') recordRent(c.s, from, to, amount);
  c.ev.push({ type: 'PAYMENT', from, to, amount, reason });
}

// ───────────────────────────── action dispatch ─────────────────────────────

function apply(c: Ctx, a: Action): string | null {
  const s = c.s;
  if (s.phase.kind === 'GAME_OVER') return 'The game is over';
  if (a.type === 'END_AUCTION') {
    if (s.phase.kind !== 'AUCTION') return 'No auction running';
    endAuction(c);
    return null;
  }
  if (a.type === 'EXPIRE_TRADE') {
    if (!s.tradeOffer) return 'No trade offer to expire';
    if (a.offerId !== undefined && a.offerId !== s.tradeOffer.id) return 'This trade offer has changed';
    endTradeOffer(c, 'RECIPIENT', 'EXPIRED');
    return null;
  }
  const player = s.players.find((p) => p.id === a.playerId);
  if (!player || player.bankrupt) return 'Not an active player';
  const isCur = cur(c).id === player.id;
  const ph = s.phase;

  switch (a.type) {
    case 'ROLL_DICE':
      if (ph.kind !== 'AWAIT_ROLL' || !isCur) return 'You cannot roll right now';
      handleRoll(c);
      return null;

    case 'PAY_BAIL': {
      if (ph.kind !== 'AWAIT_ROLL' || !isCur || !player.inJail) return 'You cannot pay bail right now';
      const bail = jailBailFor(c.s);
      if (player.cash < bail) return 'Not enough cash for bail';
      transfer(c, player.id, 'BANK', bail, 'BAIL');
      leaveJail(c, player, 'BAIL');
      return null;
    }

    case 'USE_JAIL_CARD':
      if (ph.kind !== 'AWAIT_ROLL' || !isCur || !player.inJail) return 'You cannot use a card right now';
      if (player.jailCards.length === 0) return 'You have no Get Out of Thana Free card';
      returnJailCard(c, player);
      leaveJail(c, player, 'CARD');
      return null;

    case 'BUY': {
      if (ph.kind !== 'AWAIT_BUY' || !isCur) return 'Nothing to buy';
      const tile = getTile(ph.tileId) as OwnableTile;
      if (player.cash < tile.price) return 'Not enough cash';
      transfer(c, player.id, 'BANK', tile.price, 'BUY');
      s.props[tile.id].ownerId = player.id;
      c.ev.push({ type: 'BOUGHT', playerId: player.id, tileId: tile.id, price: tile.price });
      s.phase = { kind: 'RESOLVING' };
      continueFlow(c);
      return null;
    }

    case 'PASS_BUY':
      if (ph.kind !== 'AWAIT_BUY' || !isCur) return 'Nothing to pass on';
      startAuction(c, ph.tileId);
      return null;

    case 'BID': {
      if (ph.kind !== 'AUCTION' || !s.auction) return 'No auction running';
      const au = s.auction;
      if (au.passed.includes(player.id)) return 'You already passed on this auction';
      if (au.highBidderId === player.id) return 'You are already the highest bidder';
      if (!Number.isInteger(a.amount) || a.amount < nextMinBid(c)) return `Minimum bid is ${formatMoney(nextMinBid(c))}`;
      if (a.amount > player.cash) return 'You cannot bid more than your cash';
      au.highBid = a.amount;
      au.highBidderId = player.id;
      c.ev.push({ type: 'AUCTION_BID', playerId: player.id, amount: a.amount });
      maybeEndAuction(c);
      return null;
    }

    case 'AUCTION_PASS':
      if (ph.kind !== 'AUCTION' || !s.auction) return 'No auction running';
      if (!s.auction.passed.includes(player.id)) s.auction.passed.push(player.id);
      maybeEndAuction(c);
      return null;

    case 'BUILD': {
      const err = checkBuild(s, player.id, a.tileId);
      if (err) return err;
      const tile = getTile(a.tileId) as PropertyTile;
      const ps = s.props[a.tileId];
      transfer(c, player.id, 'BANK', tile.houseCost, 'BUILD');
      if (ps.buildings === 4) {
        s.houseSupply += 4;
        s.hotelSupply -= 1;
      } else {
        s.houseSupply -= 1;
      }
      ps.buildings += 1;
      s.turn.buildsThisTurn[player.id] = (s.turn.buildsThisTurn[player.id] ?? 0) + 1;
      c.ev.push({ type: 'BUILT', playerId: player.id, tileId: a.tileId, level: ps.buildings });
      return null;
    }

    case 'SELL_BUILDING': {
      const err = checkSell(s, player.id, a.tileId);
      if (err) return err;
      const plan = planSell(s, a.tileId);
      const ps = s.props[a.tileId];
      ps.buildings = plan.newBuildings;
      s.houseSupply += plan.houseDelta;
      s.hotelSupply += plan.hotelDelta;
      transfer(c, 'BANK', player.id, plan.refund, 'SELL');
      c.ev.push({ type: 'SOLD_BUILDING', playerId: player.id, tileId: a.tileId, level: ps.buildings });
      autoResolveDebt(c);
      return null;
    }

    case 'MORTGAGE': {
      const err = checkMortgage(s, player.id, a.tileId);
      if (err) return err;
      const tile = getTile(a.tileId) as OwnableTile;
      s.props[a.tileId].mortgaged = true;
      transfer(c, 'BANK', player.id, tile.mortgageValue, 'MORTGAGE');
      c.ev.push({ type: 'MORTGAGED', playerId: player.id, tileId: a.tileId });
      autoResolveDebt(c);
      return null;
    }

    case 'UNMORTGAGE': {
      const err = checkUnmortgage(s, player.id, a.tileId);
      if (err) return err;
      const tile = getTile(a.tileId) as OwnableTile;
      transfer(c, player.id, 'BANK', unmortgageCost(tile.mortgageValue), 'UNMORTGAGE');
      s.props[a.tileId].mortgaged = false;
      c.ev.push({ type: 'UNMORTGAGED', playerId: player.id, tileId: a.tileId });
      return null;
    }

    case 'DECLARE_BANKRUPTCY':
      if (ph.kind !== 'DEBT' || s.debtQueue[0]?.debtorId !== player.id) return 'You are not in debt';
      declareBankruptcy(c, player.id);
      return null;

    case 'END_TURN':
      if (ph.kind !== 'AWAIT_END' || !isCur) return 'You cannot end the turn now';
      advanceTurn(c);
      return null;

    case 'PROPOSE_TRADE':
      return proposeTrade(c, player, a.offer);

    case 'COUNTER_TRADE':
      return counterTrade(c, player, a.offer);

    case 'ACCEPT_TRADE': {
      if (!s.tradeOffer || s.tradeOffer.toId !== player.id) return 'There is no trade offer for you';
      // Assets/cash may have moved since the offer was made: end it loudly instead of erroring forever.
      if (!tradeAssetsValid(s, s.tradeOffer)) {
        endTradeOffer(c, 'RECIPIENT', 'ASSET_NO_LONGER_VALID');
        return null;
      }
      return executeTrade(c, s.tradeOffer);
    }

    case 'DECLINE_TRADE': {
      if (!s.tradeOffer || s.tradeOffer.toId !== player.id) return 'There is no trade offer for you';
      const botDecline = player.isBot && a.reasonCode === 'BOT_DECLINED';
      const reasonText = a.reasonText ? a.reasonText.slice(0, 120) : undefined;
      endTradeOffer(
        c,
        'RECIPIENT',
        botDecline
          ? 'BOT_DECLINED'
          : a.reasonCode && a.reasonCode !== 'BOT_DECLINED'
            ? a.reasonCode
            : 'RECIPIENT_DECLINED',
        reasonText,
      );
      return null;
    }

    case 'CANCEL_TRADE':
      if (!s.tradeOffer || s.tradeOffer.fromId !== player.id) return 'There is no trade offer to cancel';
      endTradeOffer(c, 'PROPOSER', 'PROPOSER_CANCELLED');
      return null;
  }
}

// ───────────────────────────── turn flow ─────────────────────────────

function rollDice(c: Ctx, playerId: PlayerId, purpose: 'MOVE' | 'JAIL' | 'UTILITY_RENT'): [number, number] {
  const dice: [number, number] = [c.rng.int(6) + 1, c.rng.int(6) + 1];
  c.ev.push({ type: 'DICE', playerId, dice, doubles: dice[0] === dice[1], purpose });
  return dice;
}

function handleRoll(c: Ctx): void {
  const p = cur(c);
  const dice = rollDice(c, p.id, p.inJail ? 'JAIL' : 'MOVE');
  const total = dice[0] + dice[1];
  const doubles = dice[0] === dice[1];
  c.s.turn.lastDice = dice;
  c.s.phase = { kind: 'RESOLVING' };
  c.s.after = 'SETTLE';

  if (p.inJail) {
    if (doubles) {
      // The doubles roll is the move out of jail; no extra roll for it.
      leaveJail(c, p, 'DOUBLES');
      c.s.turn.extraRoll = false;
      moveAndResolve(c, total);
    } else {
      p.jailTurns += 1;
      if (p.jailTurns >= MAX_JAIL_TURNS) {
        // Third failed turn: bail is mandatory (a held card is used first), then move by this roll.
        // During Amnesty Week the forced bail is free, so no debt is queued.
        if (p.jailCards.length > 0) returnJailCard(c, p);
        else {
          const bail = jailBailFor(c.s);
          if (bail > 0) c.s.debtQueue.push({ debtorId: p.id, payments: [{ to: 'BANK', amount: bail }], reason: 'BAIL' });
        }
        leaveJail(c, p, 'FORCED');
        c.s.turn.pendingMove = total;
        c.s.after = 'MOVE_AFTER_DEBT';
      }
    }
    continueFlow(c);
    return;
  }

  if (doubles) {
    c.s.turn.doubles += 1;
    if (c.s.turn.doubles >= DOUBLES_TO_JAIL) {
      sendToJail(c, p); // straight to jail, tile not resolved, no GO
      continueFlow(c);
      return;
    }
    c.s.turn.extraRoll = true;
  } else {
    c.s.turn.extraRoll = false;
  }
  moveAndResolve(c, total);
  continueFlow(c);
}

function moveAndResolve(c: Ctx, steps: number): void {
  const p = cur(c);
  moveForward(c, p, steps, true);
  resolveLanding(c, p);
}

function moveForward(c: Ctx, p: Player, steps: number, collectGo: boolean): void {
  const from = p.position;
  const raw = from + steps;
  const to = raw % BOARD_SIZE;
  const passedGo = raw >= BOARD_SIZE;
  p.position = to;
  c.ev.push({ type: 'MOVED', playerId: p.id, from, to, passedGo });
  if (passedGo && collectGo) transfer(c, 'BANK', p.id, goSalaryFor(c.s), 'GO');
}

function sendToJail(c: Ctx, p: Player): void {
  p.position = JAIL_TILE_ID;
  p.inJail = true;
  p.jailTurns = 0;
  c.s.turn.extraRoll = false;
  c.ev.push({ type: 'SENT_TO_JAIL', playerId: p.id });
}

function leaveJail(c: Ctx, p: Player, how: 'DOUBLES' | 'BAIL' | 'CARD' | 'FORCED' | 'CHAOS'): void {
  p.inJail = false;
  p.jailTurns = 0;
  c.ev.push({ type: 'LEFT_JAIL', playerId: p.id, how });
}

/** A played Get Out of Jail Free card goes to the bottom of its own deck. */
function returnJailCard(c: Ctx, p: Player): void {
  const id = p.jailCards.shift()!;
  c.s.decks[c.s.cards[id].deck].draw.push(id);
}

/** After a turn's resolution finishes with nothing pending: roll again (doubles) or wait to end the turn. */
function settle(c: Ctx): void {
  const p = cur(c);
  if (p.bankrupt) {
    advanceTurn(c);
    return;
  }
  if (!p.inJail && c.s.turn.extraRoll) {
    c.s.turn.extraRoll = false;
    c.s.phase = { kind: 'AWAIT_ROLL' };
  } else {
    c.s.phase = { kind: 'AWAIT_END' };
  }
}

function advanceTurn(c: Ctx): void {
  const s = c.s;
  if (s.tradeOffer && s.tradeOffer.fromId === s.players[s.currentIdx].id) {
    endTradeOffer(c, 'PROPOSER', 'PROPOSER_TURN_ENDED');
  }
  if (active(c).length <= 1) {
    gameOver(c, 'LAST_PLAYER');
    return;
  }
  let i = s.currentIdx;
  do i = (i + 1) % s.players.length;
  while (s.players[i].bankrupt);
  const finishedRound = s.round;
  const wrapped = i <= s.currentIdx;
  if (wrapped && c.trackStats) recordNetWorthRound(s);
  if (wrapped && s.houseRules.roundLimit !== null && finishedRound >= s.houseRules.roundLimit) {
    gameOver(c, 'ROUND_LIMIT');
    return;
  }
  if (wrapped) s.round = finishedRound + 1;
  if (wrapped) applyMutatorsAtRoundStart(c);
  if (wrapped) applyChaosAtRoundStart(c);
  s.currentIdx = i;
  s.turnNumber += 1;
  s.turn = { doubles: 0, extraRoll: false, lastDice: null, pendingMove: 0, buildsThisTurn: {} };
  s.after = 'SETTLE';
  s.phase = { kind: 'AWAIT_ROLL' };
  if (c.trackStats) recordTurn(s, s.players[i].id);
  c.ev.push({ type: 'TURN_STARTED', playerId: s.players[i].id });
  const p = s.players[i];
  if (p.interestDebt > 0) {
    s.debtQueue.push({ debtorId: p.id, payments: [{ to: 'BANK', amount: p.interestDebt }], reason: 'INTEREST' });
    p.interestDebt = 0;
    s.after = 'ROLL';
    continueFlow(c);
  }
}

/**
 * Round-start mutators, before chaos expiry/start/instant:
 * Underdog Boost (from round 2: lowest net-worth active player(s) get paid),
 * then Hot Property re-roll for the new round.
 */
function applyMutatorsAtRoundStart(c: Ctx): void {
  const s = c.s;
  if (hasMutator(s.houseRules, 'underdog-boost') && s.round >= 2) {
    const actives = s.players.filter((player) => !player.bankrupt);
    if (actives.length > 0) {
      const lowest = Math.min(...actives.map((player) => netWorth(s, player.id)));
      for (const player of actives) {
        if (netWorth(s, player.id) === lowest) {
          transfer(c, 'BANK', player.id, MUTATOR_AMOUNTS.underdogBoost, 'UNDERDOG');
        }
      }
    }
  }
  if (hasMutator(s.houseRules, 'hot-property')) {
    const picked = pickHotPropertyTile(s, chaosOf(s).rngState);
    s.hotPropertyTileId = picked.tileId;
    s.chaos = { ...chaosOf(s), rngState: picked.rngState };
  }
}

/** Expire then maybe start a chaos event at the round increment, before the next turn begins. */
function applyChaosAtRoundStart(c: Ctx): void {
  const s = c.s;
  let chaos = chaosOf(s);

  if (chaos.active) {
    const remaining = chaos.active.roundsRemaining - 1;
    if (remaining <= 0) {
      const ended = chaos.active.eventId;
      chaos = { ...chaos, active: null };
      s.chaos = chaos;
      c.ev.push({ type: 'CHAOS_ENDED', eventId: ended });
    } else {
      chaos = { ...chaos, active: { ...chaos.active, roundsRemaining: remaining } };
      s.chaos = chaos;
    }
  }

  const level = s.houseRules.chaosLevel;
  if (level === 'off' || chaos.active) return;
  if (!isChaosRound(level, s.round)) return;
  if (s.houseRules.roundLimit !== null && s.round === s.houseRules.roundLimit) return;
  if (s.phase.kind === 'GAME_OVER') return;

  const picked = pickChaosEvent(s);
  if (!picked) return;
  const recent = [...chaos.recent, picked.def.id].slice(-3);

  if (picked.def.kind === 'timed') {
    s.chaos = {
      rngState: picked.rngState,
      recent,
      active: { eventId: picked.def.id, groupId: picked.groupId, roundsRemaining: picked.def.durationRounds },
    };
    c.ev.push({
      type: 'CHAOS_STARTED',
      eventId: picked.def.id,
      groupId: picked.groupId,
      durationRounds: picked.def.durationRounds,
      affectedTileIds: getChaosAffectedTiles(s),
    });
    return;
  }

  const plan = planChaosInstant(s, picked.def.id, picked.rngState);
  const affectedTileIds = chaosAffectedTilesForInstant(s, picked.def.id, plan.results);
  s.chaos = { rngState: plan.rngState, recent, active: null };
  c.ev.push({ type: 'CHAOS_INSTANT', eventId: picked.def.id, results: plan.results, affectedTileIds });
  for (const result of plan.results) {
    const player = pl(c, result.playerId);
    if (picked.def.id === 'jailbreak') {
      if (player.inJail) leaveJail(c, player, 'CHAOS');
    } else if (picked.def.id === 'raid') {
      sendToJail(c, player);
    } else if (picked.def.id === 'jugaad-fix') {
      // Free unmortgage: clears the mortgaged flag only; ownership untouched.
      if (result.tileId !== undefined && c.s.props[result.tileId]?.ownerId === player.id) {
        c.s.props[result.tileId].mortgaged = false;
      }
    } else if (picked.def.id === 'wrong-platform') {
      // Pure position swap: no landing resolution, no GO salary, jail flags intact.
      if (result.toPosition !== undefined) player.position = result.toPosition;
    } else if (result.amount > 0) {
      transfer(c, 'BANK', player.id, result.amount, 'CHAOS');
    } else if (result.amount < 0) {
      transfer(c, player.id, 'BANK', -result.amount, 'CHAOS');
    }
  }
}

function gameOver(c: Ctx, reason: 'LAST_PLAYER' | 'ROUND_LIMIT'): void {
  const result = computeGameOverResult(c.s, reason);
  c.s.phase = { kind: 'GAME_OVER', ...result };
  c.ev.push({ type: 'GAME_OVER', ...result });
}

/**
 * Called whenever a sub-flow (buy decision, debt, auction) finishes. Runs pending debts, then queued
 * auctions, then whatever `after` says. Stops as soon as something needs a player's input.
 */
function continueFlow(c: Ctx): void {
  for (;;) {
    const k = c.s.phase.kind;
    if (k === 'GAME_OVER' || k === 'AWAIT_BUY' || k === 'AUCTION') return;
    if (processDebts(c)) return;
    if (c.s.auctionQueue.length > 0) {
      startAuction(c, c.s.auctionQueue.shift()!);
      return;
    }
    switch (c.s.after) {
      case 'SETTLE':
        settle(c);
        return;
      case 'ADVANCE':
        advanceTurn(c);
        return;
      case 'ROLL':
        c.s.after = 'SETTLE';
        c.s.phase = { kind: 'AWAIT_ROLL' };
        return;
      case 'MOVE_AFTER_DEBT': {
        const steps = c.s.turn.pendingMove;
        c.s.turn.pendingMove = 0;
        c.s.after = 'SETTLE';
        c.s.phase = { kind: 'RESOLVING' };
        moveAndResolve(c, steps);
        break; // loop again: the move may have created debts, a purchase or an auction
      }
    }
  }
}

// ───────────────────────────── landing ─────────────────────────────

function resolveLanding(c: Ctx, p: Player, rule?: NearestRentRule): void {
  const tile = getTile(p.position);
  switch (tile.type) {
    case 'PROPERTY':
    case 'RAILWAY':
    case 'UTILITY': {
      const ps = c.s.props[tile.id];
      if (!ps.ownerId) {
        c.s.phase = { kind: 'AWAIT_BUY', tileId: tile.id };
        return;
      }
      if (ps.ownerId === p.id || ps.mortgaged) return;
      const dice = c.s.turn.lastDice;
      const diceTotal = dice ? dice[0] + dice[1] : 0;
      let rent: number;
      if (tile.type === 'RAILWAY' && rule === 'DOUBLE_RAILWAY_RENT') {
        rent = applyAllRentMultipliers(c.s, tile.id, calcBaseRent(c.s, tile.id, diceTotal) * 2);
      } else if (tile.type === 'UTILITY' && rule === 'TEN_TIMES_DICE') {
        const d = rollDice(c, p.id, 'UTILITY_RENT');
        rent = applyAllRentMultipliers(c.s, tile.id, UTILITY_MULTIPLIERS[1] * (d[0] + d[1]));
      } else {
        rent = calcRent(c.s, tile.id, diceTotal);
      }
      c.s.debtQueue.push({ debtorId: p.id, payments: [{ to: ps.ownerId, amount: rent }], reason: 'RENT' });
      return;
    }
    case 'TAX':
      c.s.debtQueue.push({ debtorId: p.id, payments: [{ to: 'BANK', amount: tile.amount }], reason: 'TAX' });
      return;
    case 'CHANCE':
      drawAndApply(c, p, 'CHANCE');
      return;
    case 'COMMUNITY_CHEST':
      drawAndApply(c, p, 'COMMUNITY_CHEST');
      return;
    case 'GO_TO_JAIL':
      sendToJail(c, p);
      return;
    case 'FREE_PARKING': {
      if (jackpotActive(c.s.houseRules)) {
        const pot = freeParkingPotOf(c.s);
        if (pot > 0) {
          c.s.freeParkingPot = 0;
          transfer(c, 'BANK', p.id, pot, 'JACKPOT');
        }
      }
      return;
    }
    default:
      return; // GO, JAIL (just visiting)
  }
}

// ───────────────────────────── cards ─────────────────────────────

export function renderCardText(card: GameCard, playerName: string, targetName: string): string {
  return card.text
    .replaceAll('{player}', playerName)
    .replaceAll('{target}', targetName)
    .replaceAll('{amount}', formatMoney(card.amount ?? 0))
    .replaceAll('{houseRepairCost}', formatMoney(card.houseRepairCost ?? 0))
    .replaceAll('{hotelRepairCost}', formatMoney(card.hotelRepairCost ?? 0));
}

function drawAndApply(c: Ctx, p: Player, deckName: DeckName): void {
  const deck = c.s.decks[deckName];
  if (deck.draw.length === 0) {
    deck.draw = shuffle(deck.discard, c.rng);
    deck.discard = [];
  }
  const id = deck.draw.shift()!;
  const card = c.s.cards[id];
  const needsTarget = card.action === 'PAY_RANDOM_PLAYER' || card.action === 'COLLECT_RANDOM_PLAYER';
  const others = active(c).filter((x) => x.id !== p.id);
  const target = needsTarget && others.length > 0 ? others[c.rng.int(others.length)] : null;

  c.ev.push({
    type: 'CARD_DRAWN',
    playerId: p.id,
    cardId: id,
    deck: deckName,
    title: card.title,
    text: renderCardText(card, p.name, target?.name ?? ''),
    soundCue: card.soundCue,
  });

  // File the card before applying it, so chained draws see a consistent deck.
  if (card.action === 'GET_OUT_OF_JAIL') p.jailCards.push(id);
  else deck.discard.push(id);

  applyCard(c, p, card, target);
}

function applyCard(c: Ctx, p: Player, card: GameCard, target: Player | null): void {
  const amount = card.amount ?? 0;
  const others = active(c).filter((x) => x.id !== p.id);
  switch (card.action) {
    case 'COLLECT':
      transfer(c, 'BANK', p.id, amount, 'CARD_COLLECT');
      return;
    case 'PAY':
      c.s.debtQueue.push({ debtorId: p.id, payments: [{ to: 'BANK', amount }], reason: 'CARD' });
      return;
    case 'COLLECT_FROM_ALL':
      for (const o of others) c.s.debtQueue.push({ debtorId: o.id, payments: [{ to: p.id, amount }], reason: 'CARD' });
      return;
    case 'PAY_TO_ALL':
      c.s.debtQueue.push({ debtorId: p.id, payments: others.map((o) => ({ to: o.id, amount })), reason: 'CARD' });
      return;
    case 'PAY_RANDOM_PLAYER':
      if (target) c.s.debtQueue.push({ debtorId: p.id, payments: [{ to: target.id, amount }], reason: 'CARD' });
      return;
    case 'COLLECT_RANDOM_PLAYER':
      if (target) c.s.debtQueue.push({ debtorId: target.id, payments: [{ to: p.id, amount }], reason: 'CARD' });
      return;
    case 'MOVE_TO': {
      const steps = (card.targetTileId! - p.position + BOARD_SIZE) % BOARD_SIZE;
      if (steps > 0) moveForward(c, p, steps, card.collectGo ?? true);
      resolveLanding(c, p);
      return;
    }
    case 'MOVE_TO_NEAREST': {
      const ids = card.nearest === 'RAILWAY' ? RAILWAY_TILE_IDS : UTILITY_TILE_IDS;
      let steps = BOARD_SIZE;
      for (const id of ids) {
        const d = (id - p.position + BOARD_SIZE) % BOARD_SIZE;
        if (d > 0 && d < steps) steps = d;
      }
      moveForward(c, p, steps, true);
      resolveLanding(c, p, card.rentRule);
      return;
    }
    case 'MOVE_BACK': {
      const from = p.position;
      p.position = (from - amount + BOARD_SIZE) % BOARD_SIZE; // never collects GO
      c.ev.push({ type: 'MOVED', playerId: p.id, from, to: p.position, passedGo: false });
      resolveLanding(c, p); // may chain into another card draw
      return;
    }
    case 'GO_TO_JAIL':
      sendToJail(c, p);
      return;
    case 'GET_OUT_OF_JAIL':
      return; // already held, see drawAndApply
    case 'REPAIRS': {
      let houses = 0;
      let hotels = 0;
      for (const id of OWNABLE_TILE_IDS) {
        const ps = c.s.props[id];
        if (ps.ownerId !== p.id) continue;
        if (ps.buildings === 5) hotels += 1;
        else houses += ps.buildings;
      }
      const total = houses * (card.houseRepairCost ?? 0) + hotels * (card.hotelRepairCost ?? 0);
      if (total > 0) c.s.debtQueue.push({ debtorId: p.id, payments: [{ to: 'BANK', amount: total }], reason: 'CARD' });
      return;
    }
  }
}

// ───────────────────────────── auctions ─────────────────────────────

function nextMinBid(c: Ctx): number {
  const au = c.s.auction!;
  return minimumNextBid(au.highBid, au.highBidderId);
}

function startAuction(c: Ctx, tileId: number): void {
  c.s.auction = { tileId, highBid: 0, highBidderId: null, passed: [] };
  c.s.phase = { kind: 'AUCTION' };
  c.ev.push({ type: 'AUCTION_STARTED', tileId });
  maybeEndAuction(c);
}

/** Ends when nobody other than the high bidder can still raise (passed, or can't afford the minimum). */
function maybeEndAuction(c: Ctx): void {
  const au = c.s.auction;
  if (!au || c.s.phase.kind !== 'AUCTION') return;
  const min = nextMinBid(c);
  const canRaise = active(c).some((p) => !au.passed.includes(p.id) && p.id !== au.highBidderId && p.cash >= min);
  if (!canRaise) endAuction(c);
}

function endAuction(c: Ctx): void {
  const au = c.s.auction!;
  if (au.highBidderId) {
    transfer(c, au.highBidderId, 'BANK', au.highBid, 'AUCTION');
    c.s.props[au.tileId].ownerId = au.highBidderId;
    c.ev.push({ type: 'AUCTION_WON', playerId: au.highBidderId, tileId: au.tileId, amount: au.highBid });
  } else {
    c.ev.push({ type: 'AUCTION_NO_SALE', tileId: au.tileId });
  }
  c.s.auction = null;
  c.s.phase = { kind: 'RESOLVING' };
  continueFlow(c);
}

// ───────────────────────────── debt & bankruptcy ─────────────────────────────

/** Pays queued debts that can be afforded. Returns true if blocked on a debtor who must raise cash. */
function processDebts(c: Ctx): boolean {
  const q = c.s.debtQueue;
  while (q.length > 0) {
    const d = q[0];
    const debtor = pl(c, d.debtorId);
    if (debtor.bankrupt) {
      q.shift();
      continue;
    }
    d.payments = d.payments.map((x) => (x.to !== 'BANK' && pl(c, x.to).bankrupt ? { ...x, to: 'BANK' as Payee } : x));
    const total = debtTotal(d);
    if (debtor.cash >= total) {
      for (const x of d.payments) transfer(c, debtor.id, x.to, x.amount, d.reason);
      q.shift();
      continue;
    }
    c.s.phase = { kind: 'DEBT' };
    c.ev.push({ type: 'DEBT_STARTED', debtorId: debtor.id, total });
    return true;
  }
  return false;
}

/** After selling/mortgaging while in debt: if the debtor can now pay, carry on automatically. */
function autoResolveDebt(c: Ctx): void {
  if (c.s.phase.kind !== 'DEBT') return;
  const d = c.s.debtQueue[0];
  if (pl(c, d.debtorId).cash >= debtTotal(d)) {
    c.s.phase = { kind: 'RESOLVING' };
    continueFlow(c);
  }
}

function declareBankruptcy(c: Ctx, debtorId: PlayerId): void {
  const s = c.s;
  const debt = s.debtQueue[0];
  const debtor = pl(c, debtorId);

  // 1. Buildings are sold back to the Bank at the refund rate.
  for (const id of OWNABLE_TILE_IDS) {
    const ps = s.props[id];
    if (ps.ownerId !== debtorId || ps.buildings === 0) continue;
    const tile = getTile(id) as PropertyTile;
    if (ps.buildings === 5) s.hotelSupply += 1;
    else s.houseSupply += ps.buildings;
    transfer(c, 'BANK', debtorId, sellUnit(s, tile.houseCost) * ps.buildings, 'SELL');
    ps.buildings = 0;
  }

  const creditors = [...new Set(debt.payments.map((x) => x.to).filter((t): t is PlayerId => t !== 'BANK'))].filter(
    (id) => !pl(c, id).bankrupt,
  );
  const owned = OWNABLE_TILE_IDS.filter((id) => s.props[id].ownerId === debtorId);
  const cash = debtor.cash;

  if (creditors.length === 1) {
    // Single creditor: gets cash, properties (still mortgaged) and Jail cards; pays only the 10% on mortgaged ones.
    const cr = pl(c, creditors[0]);
    transfer(c, debtorId, cr.id, cash, 'BANKRUPTCY');
    for (const id of owned) {
      const ps = s.props[id];
      ps.ownerId = cr.id;
      if (ps.mortgaged) {
        const interest = mortgageInterest((getTile(id) as OwnableTile).mortgageValue);
        const payNow = Math.min(cr.cash, interest);
        transfer(c, cr.id, 'BANK', payNow, 'INTEREST');
        cr.interestDebt += interest - payNow;
      }
    }
    cr.jailCards.push(...debtor.jailCards);
  } else {
    // Owed to the Bank, or to several players: cash split equally among creditors, assets back to the Bank.
    if (creditors.length > 1) {
      const share = Math.floor(cash / creditors.length);
      const remainder = cash - share * creditors.length;
      creditors.forEach((id, i) => transfer(c, debtorId, id, share + (i === 0 ? remainder : 0), 'BANKRUPTCY'));
    } else {
      transfer(c, debtorId, 'BANK', cash, 'BANKRUPTCY');
    }
    for (const id of owned) {
      const ps = s.props[id];
      ps.ownerId = null;
      ps.mortgaged = false;
      s.auctionQueue.push(id);
    }
    for (const cardId of debtor.jailCards) s.decks[s.cards[cardId].deck].draw.push(cardId);
  }

  debtor.jailCards = [];
  debtor.bankrupt = true;
  s.bankruptcyOrder.push(debtorId);
  if (s.tradeOffer && (s.tradeOffer.fromId === debtorId || s.tradeOffer.toId === debtorId)) {
    endTradeOffer(c, s.tradeOffer.fromId === debtorId ? 'PROPOSER' : 'RECIPIENT', 'BANKRUPTCY');
  }
  s.debtQueue = s.debtQueue.filter((d) => d.debtorId !== debtorId);
  c.ev.push({ type: 'BANKRUPT', playerId: debtorId, creditorIds: creditors });

  if (debtorId === cur(c).id) s.after = 'ADVANCE';
  if (active(c).length <= 1) {
    gameOver(c, 'LAST_PLAYER');
    return;
  }
  s.phase = { kind: 'RESOLVING' };
  continueFlow(c);
}
