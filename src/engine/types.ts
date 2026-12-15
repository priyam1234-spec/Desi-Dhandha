import type { ColorGroup, GameCard, SoundCueType } from '../data/boardData.ts';
import { TURN_TIMER_VALUES_SEC } from '../data/boardData.ts';
import { isGameMode, isRoundLimit } from './gameModes.ts';
import type { GameMode, RoundLimit } from './gameModes.ts';

/** Injected randomness. The server owns the real one; tests use scripted/seeded ones. */
export interface Rng {
  /** Returns an integer in [0, maxExclusive). */
  int(maxExclusive: number): number;
}

export type ChaosLevel = 'off' | 'mild' | 'medium' | 'wild';

export const CHAOS_LEVELS: readonly ChaosLevel[] = ['off', 'mild', 'medium', 'wild'];

export function isChaosLevel(value: unknown): value is ChaosLevel {
  return typeof value === 'string' && (CHAOS_LEVELS as readonly string[]).includes(value);
}

export type MutatorId =
  | 'free-parking-jackpot'
  | 'random-starting-deals'
  | 'rent-rush'
  | 'hot-property'
  | 'underdog-boost';

export const MUTATOR_IDS: readonly MutatorId[] = [
  'free-parking-jackpot',
  'random-starting-deals',
  'rent-rush',
  'hot-property',
  'underdog-boost',
];

export const MAX_MUTATORS = 5;

export function isMutatorId(value: unknown): value is MutatorId {
  return typeof value === 'string' && (MUTATOR_IDS as readonly string[]).includes(value);
}

/** Tolerant cleanup for saved/lobby data: keep known ids, dedupe, cap at MAX_MUTATORS. */
export function sanitizeMutators(raw: unknown): MutatorId[] {
  if (!Array.isArray(raw)) return [];
  const out: MutatorId[] = [];
  for (const value of raw) {
    if (isMutatorId(value) && !out.includes(value)) out.push(value);
    if (out.length >= MAX_MUTATORS) break;
  }
  return out;
}

export interface HouseRules {
  /** Classic runs until one player remains; Quick ends at roundLimit. */
  gameMode: GameMode;
  /** Last round of a Quick game (8, 12 or 16); null = no round limit. */
  roundLimit: RoundLimit | null;
  /** true = only build after completing the full unmortgaged colour set. */
  requireFullSetForBuilding: boolean;
  /** Max houses/hotels a player may build per turn; null = unlimited (custom rule). */
  maxBuildsPerTurn: number | null;
  /** true = build/sell evenly across a complete set. */
  evenBuilding: boolean;
  /** Percent of houseCost returned when selling a building. */
  sellRefundPct: number;
  /** Reserved legacy flag: true migrates to the 'free-parking-jackpot' mutator (see migrateHouseRules). */
  freeParkingJackpot: boolean;
  /** false = a trade may only be proposed by the player whose turn it is. */
  tradingAnytime: boolean;
  /** Enforced by the server, not the engine. */
  turnTimerSec: number;
  /** Enforced by the server (it sends END_AUCTION). */
  auctionTimerSec: number;
  /** Chaos events schedule; see src/engine/chaos.ts. Legacy `chaosEvents` boolean migrates to mild/off. */
  chaosLevel: ChaosLevel;
  /** Optional lobby toggles applied to the whole game; see src/engine/mutators.ts. */
  mutators: MutatorId[];
}

export const DEFAULT_HOUSE_RULES: HouseRules = {
  gameMode: 'classic',
  roundLimit: null,
  requireFullSetForBuilding: true,
  maxBuildsPerTurn: 1,
  evenBuilding: true,
  sellRefundPct: 50,
  freeParkingJackpot: false,
  tradingAnytime: false,
  turnTimerSec: 0,
  auctionTimerSec: 15,
  chaosLevel: 'medium',
  mutators: [],
};

type HouseRuleKey = keyof HouseRules;

const HOUSE_RULE_KEYS: ReadonlySet<string> = new Set<HouseRuleKey>([
  'gameMode',
  'roundLimit',
  'requireFullSetForBuilding',
  'maxBuildsPerTurn',
  'evenBuilding',
  'sellRefundPct',
  'freeParkingJackpot',
  'tradingAnytime',
  'turnTimerSec',
  'auctionTimerSec',
  'chaosLevel',
  'mutators',
]);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isIntInRange(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
}

/** Parse/validate a single known house-rule value. Infinity maxBuildsPerTurn means unlimited. */
function parseHouseRuleValue(key: HouseRuleKey, value: unknown): { ok: true; value: HouseRules[HouseRuleKey] } | { ok: false } {
  switch (key) {
    case 'gameMode':
      return isGameMode(value) ? { ok: true, value } : { ok: false };
    case 'roundLimit':
      return value === null || isRoundLimit(value) ? { ok: true, value } : { ok: false };
    case 'requireFullSetForBuilding':
    case 'evenBuilding':
    case 'freeParkingJackpot':
    case 'tradingAnytime':
      return typeof value === 'boolean' ? { ok: true, value } : { ok: false };
    case 'maxBuildsPerTurn':
      if (value === null || value === Infinity) return { ok: true, value: null };
      return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? { ok: true, value } : { ok: false };
    case 'sellRefundPct':
      return isIntInRange(value, 0, 100) ? { ok: true, value } : { ok: false };
    case 'turnTimerSec':
      return typeof value === 'number' && (TURN_TIMER_VALUES_SEC as readonly number[]).includes(value)
        ? { ok: true, value }
        : { ok: false };
    case 'auctionTimerSec':
      return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? { ok: true, value } : { ok: false };
    case 'chaosLevel':
      return isChaosLevel(value) ? { ok: true, value } : { ok: false };
    case 'mutators': {
      if (!Array.isArray(value) || value.length > MAX_MUTATORS) return { ok: false };
      if (!value.every((entry) => isMutatorId(entry))) return { ok: false };
      return { ok: true, value: [...new Set(value)] as MutatorId[] };
    }
  }
}

function assignHouseRule(target: Partial<HouseRules>, key: HouseRuleKey, value: HouseRules[HouseRuleKey]): void {
  switch (key) {
    case 'gameMode':
      target.gameMode = value as GameMode;
      break;
    case 'roundLimit':
      target.roundLimit = value as RoundLimit | null;
      break;
    case 'requireFullSetForBuilding':
      target.requireFullSetForBuilding = value as boolean;
      break;
    case 'maxBuildsPerTurn':
      target.maxBuildsPerTurn = value as number | null;
      break;
    case 'evenBuilding':
      target.evenBuilding = value as boolean;
      break;
    case 'sellRefundPct':
      target.sellRefundPct = value as number;
      break;
    case 'freeParkingJackpot':
      target.freeParkingJackpot = value as boolean;
      break;
    case 'tradingAnytime':
      target.tradingAnytime = value as boolean;
      break;
    case 'turnTimerSec':
      target.turnTimerSec = value as number;
      break;
    case 'auctionTimerSec':
      target.auctionTimerSec = value as number;
      break;
    case 'chaosLevel':
      target.chaosLevel = value as ChaosLevel;
      break;
    case 'mutators':
      target.mutators = value as MutatorId[];
      break;
  }
}

/**
 * Tolerant migration for saved/lobby data: starts from defaults, converts the
 * legacy `oneBuildPerTurn` boolean (true→1, false→null), applies valid known
 * keys, and ignores unknown/invalid entries.
 */
export function migrateHouseRules(raw: unknown): HouseRules {
  const result: HouseRules = { ...DEFAULT_HOUSE_RULES };
  if (!isPlainObject(raw)) return result;
  const patch: Partial<HouseRules> = {};
  if (raw.oneBuildPerTurn === true) patch.maxBuildsPerTurn = 1;
  else if (raw.oneBuildPerTurn === false) patch.maxBuildsPerTurn = null;
  if (raw.chaosEvents === true) patch.chaosLevel = 'mild';
  else if (raw.chaosEvents === false) patch.chaosLevel = 'off';
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'oneBuildPerTurn' || key === 'chaosEvents' || !HOUSE_RULE_KEYS.has(key)) continue;
    // Mutators migrate tolerantly (filter/dedupe/cap) instead of strict-parse,
    // so one unknown id in old saved data doesn't drop the whole list.
    if (key === 'mutators') {
      patch.mutators = sanitizeMutators(value);
      continue;
    }
    const parsed = parseHouseRuleValue(key as HouseRuleKey, value);
    if (parsed.ok) assignHouseRule(patch, key as HouseRuleKey, parsed.value);
  }
  const migrated = { ...result, ...patch };
  migrated.mutators = sanitizeMutators(migrated.mutators);
  // Legacy reserved flag: an old `freeParkingJackpot: true` turns the mutator on.
  if (raw.freeParkingJackpot === true && !migrated.mutators.includes('free-parking-jackpot')) {
    migrated.mutators = [...migrated.mutators, 'free-parking-jackpot'];
  }
  migrated.freeParkingJackpot = migrated.mutators.includes('free-parking-jackpot');
  if (migrated.gameMode === 'quick') {
    migrated.requireFullSetForBuilding = false;
    migrated.evenBuilding = false;
  }
  return migrated;
}

export type HouseRulesPatchResult = { ok: true; value: Partial<HouseRules> } | { ok: false; error: string };

/** Strict validation for untrusted (client/lobby) patches: unknown keys and bad types/ranges are rejected. */
export function validateHouseRulesPatch(raw: unknown): HouseRulesPatchResult {
  if (!isPlainObject(raw)) return { ok: false, error: 'House rules must be an object' };
  const patch: Partial<HouseRules> = {};
  const hasExplicitMax = Object.prototype.hasOwnProperty.call(raw, 'maxBuildsPerTurn');
  const hasExplicitChaos = Object.prototype.hasOwnProperty.call(raw, 'chaosLevel');
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'oneBuildPerTurn') {
      if (typeof value !== 'boolean') return { ok: false, error: 'Invalid value for house rule "oneBuildPerTurn"' };
      if (!hasExplicitMax) patch.maxBuildsPerTurn = value ? 1 : null;
      continue;
    }
    if (key === 'chaosEvents') {
      if (typeof value !== 'boolean') return { ok: false, error: 'Invalid value for house rule "chaosEvents"' };
      if (!hasExplicitChaos) patch.chaosLevel = value ? 'mild' : 'off';
      continue;
    }
    if (!HOUSE_RULE_KEYS.has(key)) return { ok: false, error: `Unknown house rule "${key}"` };
    const parsed = parseHouseRuleValue(key as HouseRuleKey, value);
    if (!parsed.ok) return { ok: false, error: `Invalid value for house rule "${key}"` };
    assignHouseRule(patch, key as HouseRuleKey, parsed.value);
  }
  // Keep the legacy boolean in sync when a patch sets the mutator list explicitly.
  if (patch.mutators !== undefined && patch.freeParkingJackpot === undefined) {
    patch.freeParkingJackpot = patch.mutators.includes('free-parking-jackpot');
  }
  return { ok: true, value: patch };
}

export type PlayerId = string;
export type Payee = PlayerId | 'BANK';
export type DeckName = 'CHANCE' | 'COMMUNITY_CHEST';

export interface Player {
  id: PlayerId;
  name: string;
  tokenId: string;
  color: string;
  isBot: boolean;
  cash: number;
  position: number;
  inJail: boolean;
  jailTurns: number;
  /** Card ids of held Get Out of Jail Free cards. */
  jailCards: string[];
  bankrupt: boolean;
  /** Mortgage interest this player couldn't afford after inheriting properties; charged at their next turn start. */
  interestDebt: number;
}

export interface PropertyState {
  ownerId: PlayerId | null;
  mortgaged: boolean;
  /** 0–4 houses, 5 = hotel. */
  buildings: number;
}

export interface Payment {
  to: Payee;
  amount: number;
}

export type DebtReason = 'RENT' | 'TAX' | 'CARD' | 'BAIL' | 'INTEREST';

export interface Debt {
  debtorId: PlayerId;
  payments: Payment[];
  reason: DebtReason;
}

export interface Auction {
  tileId: number;
  highBid: number;
  highBidderId: PlayerId | null;
  passed: PlayerId[];
}

export interface TradeProposal {
  toId: PlayerId;
  /** Properties moving from the proposer to the recipient. */
  giveTileIds: number[];
  /** Properties moving from the recipient to the proposer. */
  getTileIds: number[];
  /** Cash the proposer pays the recipient. */
  giveCash: number;
  /** Cash the recipient pays the proposer. */
  getCash: number;
  giveJailCardIds: string[];
  getJailCardIds: string[];
  /** Pay the full unmortgage cost on received mortgaged properties instead of just 10% interest. */
  clearMortgages: boolean;
}

export interface TradeOffer extends TradeProposal {
  id: number;
  fromId: PlayerId;
  /** How many times this negotiation chain has been countered (0/absent = original offer, max 1). */
  counterCount?: number;
}

/** Why a trade offer ended without executing. Manual endings keep their own codes so the feed can explain itself. */
export type TradeEndReason =
  | 'RECIPIENT_DECLINED'
  | 'PROPOSER_CANCELLED'
  | 'BOT_DECLINED'
  | 'EXPIRED'
  | 'PROPOSER_TURN_ENDED'
  | 'BANKRUPTCY'
  | 'ASSET_NO_LONGER_VALID'
  | 'COUNTERED';

export type GameOverReason = 'LAST_PLAYER' | 'ROUND_LIMIT';

export interface Standing {
  rank: number;
  playerId: PlayerId;
  netWorth: number;
  cash: number;
  propertyCount: number;
  buildingCount: number;
  eliminated: boolean;
}

export interface GameOverResult {
  /** `winnerId` is the first winner for old clients; null when the top rank is shared. */
  winnerId: PlayerId | null;
  winnerIds: PlayerId[];
  reason: GameOverReason;
  standings: Standing[];
}

/** Side-effect-only bookkeeping. Game logic must never read this to decide an outcome. */
export interface PlayerStats {
  rentReceived: number;
  rentPaid: number;
  turnsTaken: number;
}

/** One net-worth snapshot for every player, taken when a round completes. */
export interface NetWorthRound {
  round: number;
  values: Record<PlayerId, number>;
}

export interface GameStats {
  players: Record<PlayerId, PlayerStats>;
  netWorthByRound: NetWorthRound[];
}

export type ChaosEventId =
  | 'monsoon'
  | 'ipl-season'
  | 'heatwave'
  | 'railway-strike'
  | 'power-cut'
  | 'startup-boom'
  | 'festival-rush'
  | 'recession'
  | 'construction-boom'
  | 'bonus-salary'
  | 'diwali-bonus'
  | 'tax-season'
  | 'lucky-draw'
  | 'tax-refund'
  | 'wealth-tax'
  | 'chai-break'
  | 'rail-dividend'
  | 'real-estate-boom'
  | 'pickpocket'
  | 'jailbreak'
  | 'raid'
  | 'tourist-boom'
  | 'bollywood-premiere'
  | 'double-dhamaka'
  | 'rent-freeze'
  | 'salary-strike'
  | 'amnesty-week'
  | 'cricket-win-bonus'
  | 'shopping-spree'
  | 'kitty-party'
  | 'jugaad-fix'
  | 'building-inspection'
  | 'wrong-platform';

export interface ActiveChaosEvent {
  eventId: ChaosEventId;
  /** Festival Rush only: the colour group whose rent is doubled. */
  groupId: ColorGroup | null;
  /** Rounds (including the current one) the event still affects rent/GO. */
  roundsRemaining: number;
}

export interface ChaosState {
  /** Dedicated chaos RNG stream (never touches the main dice/card RNG). */
  rngState: number;
  /** Last events used, oldest first, capped at 3 (selection excludes these). */
  recent: ChaosEventId[];
  active: ActiveChaosEvent | null;
}

export interface ChaosInstantResult {
  playerId: PlayerId;
  /** Signed cash delta applied; 0 for position events (jailbreak/raid/wrong-platform). */
  amount: number;
  /** Jugaad Fix only: the mortgaged tile freed for this player. */
  tileId?: number;
  /** Wrong Platform only: the board position this player swaps to. */
  toPosition?: number;
}

export type Phase =
  | { kind: 'AWAIT_ROLL' }
  | { kind: 'RESOLVING' } // transient, inside an action
  | { kind: 'AWAIT_BUY'; tileId: number }
  | { kind: 'AUCTION' }
  | { kind: 'DEBT' } // debtQueue[0] is the debt being resolved
  | { kind: 'AWAIT_END' }
  | ({ kind: 'GAME_OVER' } & GameOverResult);

/** What to do when all pending debts/auctions are finished. */
export type After = 'SETTLE' | 'ADVANCE' | 'ROLL' | 'MOVE_AFTER_DEBT';

export interface TurnState {
  doubles: number;
  extraRoll: boolean;
  lastDice: [number, number] | null;
  pendingMove: number;
  /** Buildings each player has placed this turn (used by the maxBuildsPerTurn rule). */
  buildsThisTurn: Record<PlayerId, number>;
}

export interface DeckState {
  draw: string[]; // draw from the front
  discard: string[];
}

export interface GameState {
  houseRules: HouseRules;
  players: Player[]; // in turn order
  currentIdx: number;
  turnNumber: number;
  /** Starts at 1 and increments when the seat order wraps; doubles/jail turns don't change it. */
  round: number;
  phase: Phase;
  after: After;
  turn: TurnState;
  props: Record<number, PropertyState>;
  houseSupply: number;
  hotelSupply: number;
  decks: Record<DeckName, DeckState>;
  cards: Record<string, GameCard>;
  auction: Auction | null;
  auctionQueue: number[];
  debtQueue: Debt[];
  tradeOffer: TradeOffer | null;
  tradeSeq: number;
  /** Player ids in the order they went bankrupt (oldest first). */
  bankruptcyOrder: PlayerId[];
  /** Net cash the Bank has paid into players' hands. Invariant: Σcash = players×startingCash + bankFlow. */
  bankFlow: number;
  /** Bookkeeping only; never read by rules, bots or legal-action checks. */
  stats: GameStats;
  chaos: ChaosState;
  /** Free Parking Jackpot mutator: taxes/fines/bail banked here instead of vanishing. Not part of net worth. */
  freeParkingPot: number;
  /** Hot Property mutator: tile whose rent is doubled this round; null when none/inactive. */
  hotPropertyTileId: number | null;
}

type A<T extends string, X extends object = object> = { type: T; playerId: PlayerId } & X;

export type Action =
  | A<'ROLL_DICE'>
  | A<'BUY'>
  | A<'PASS_BUY'>
  | A<'BID', { amount: number }>
  | A<'AUCTION_PASS'>
  | A<'END_AUCTION'> // server timer
  | A<'PAY_BAIL'>
  | A<'USE_JAIL_CARD'>
  | A<'BUILD', { tileId: number }>
  | A<'SELL_BUILDING', { tileId: number }>
  | A<'MORTGAGE', { tileId: number }>
  | A<'UNMORTGAGE', { tileId: number }>
  | A<'DECLARE_BANKRUPTCY'>
  | A<'END_TURN'>
  | A<'PROPOSE_TRADE', { offer: TradeProposal }>
  | A<'COUNTER_TRADE', { offer: TradeProposal }>
  | A<'ACCEPT_TRADE'>
  | A<'DECLINE_TRADE', { reasonCode?: TradeEndReason; reasonText?: string }>
  | A<'CANCEL_TRADE'>
  | A<'EXPIRE_TRADE', { offerId?: number }>; // server timer

export type PaymentReason =
  | DebtReason
  | 'GO'
  | 'BUY'
  | 'AUCTION'
  | 'BUILD'
  | 'SELL'
  | 'MORTGAGE'
  | 'UNMORTGAGE'
  | 'BANKRUPTCY'
  | 'CARD_COLLECT'
  | 'CHAOS'
  | 'TRADE'
  | 'JACKPOT'
  | 'UNDERDOG';

export type GameEvent =
  | { type: 'OPENING_ROLLS'; rolls: Array<{ playerId: PlayerId; total: number }> }
  | { type: 'TURN_STARTED'; playerId: PlayerId }
  | { type: 'DICE'; playerId: PlayerId; dice: [number, number]; doubles: boolean; purpose: 'MOVE' | 'JAIL' | 'UTILITY_RENT' }
  | { type: 'MOVED'; playerId: PlayerId; from: number; to: number; passedGo: boolean }
  | { type: 'PAYMENT'; from: Payee; to: Payee; amount: number; reason: PaymentReason }
  | { type: 'BOUGHT'; playerId: PlayerId; tileId: number; price: number }
  | { type: 'AUCTION_STARTED'; tileId: number }
  | { type: 'AUCTION_BID'; playerId: PlayerId; amount: number }
  | { type: 'AUCTION_WON'; playerId: PlayerId; tileId: number; amount: number }
  | { type: 'AUCTION_NO_SALE'; tileId: number }
  | { type: 'CARD_DRAWN'; playerId: PlayerId; cardId: string; deck: DeckName; title: string; text: string; soundCue?: SoundCueType }
  | { type: 'SENT_TO_JAIL'; playerId: PlayerId }
  | { type: 'LEFT_JAIL'; playerId: PlayerId; how: 'DOUBLES' | 'BAIL' | 'CARD' | 'FORCED' | 'CHAOS' }
  | { type: 'BUILT'; playerId: PlayerId; tileId: number; level: number }
  | { type: 'SOLD_BUILDING'; playerId: PlayerId; tileId: number; level: number }
  | { type: 'MORTGAGED'; playerId: PlayerId; tileId: number }
  | { type: 'UNMORTGAGED'; playerId: PlayerId; tileId: number }
  | { type: 'DEBT_STARTED'; debtorId: PlayerId; total: number }
  | { type: 'BANKRUPT'; playerId: PlayerId; creditorIds: PlayerId[] }
  | { type: 'TRADE_PROPOSED'; fromId: PlayerId; toId: PlayerId }
  | { type: 'TRADE_EXECUTED'; fromId: PlayerId; toId: PlayerId }
  | { type: 'TRADE_DECLINED'; fromId: PlayerId; toId: PlayerId; by: 'RECIPIENT' | 'PROPOSER'; reason?: TradeEndReason; reasonText?: string }
  | { type: 'TRADE_COUNTERED'; fromId: PlayerId; toId: PlayerId }
  | { type: 'CHAOS_STARTED'; eventId: ChaosEventId; groupId: ColorGroup | null; durationRounds: number; affectedTileIds?: number[] }
  | { type: 'CHAOS_ENDED'; eventId: ChaosEventId }
  | { type: 'CHAOS_INSTANT'; eventId: ChaosEventId; results: ChaosInstantResult[]; affectedTileIds?: number[] }
  | ({ type: 'GAME_OVER' } & GameOverResult);

export interface ReduceResult {
  state: GameState;
  events: GameEvent[];
  /** Set (and state unchanged) when the action was illegal. */
  error?: string;
}
