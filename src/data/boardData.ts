/**
 * boardData.ts — SINGLE SOURCE OF TRUTH for the board, tokens, cards and
 * economy constants. No logic beyond lookups and validation lives here.
 *
 * Rules that use these numbers are specified in docs/RULES.md.
 * If you change a number here, run `npm test` (boardData.test.ts validates it).
 */

// ─────────────────────────────────────────────────────────────────────────────
// Currency
// ─────────────────────────────────────────────────────────────────────────────

export const CURRENCY_SYMBOL = '₹';

export function formatMoney(amount: number): string {
  return `${CURRENCY_SYMBOL}${amount.toLocaleString('en-IN')}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Economy & rule constants
// ─────────────────────────────────────────────────────────────────────────────

export const BOARD_SIZE = 40;
export const STARTING_CASH = 1500;
export const GO_SALARY = 200;

export const GO_TILE_ID = 0;
export const JAIL_TILE_ID = 10;
export const GO_TO_JAIL_TILE_ID = 30;
export const JAIL_BAIL = 50;
export const MAX_JAIL_TURNS = 3;
export const DOUBLES_TO_JAIL = 3;

export const HOUSE_SUPPLY = 32;
export const HOTEL_SUPPLY = 12;
export const MAX_HOUSES_PER_PROPERTY = 4; // the 5th level is a Hotel

export const MORTGAGE_RATE = 0.5;
export const MORTGAGE_INTEREST_RATE = 0.1;
export const FULL_SET_RENT_MULTIPLIER = 2; // unimproved, full set, none mortgaged

/** Rent by number of railway stations owned by the same player (index = owned - 1). */
export const RAILWAY_RENT = [25, 50, 100, 200] as const;
/** Utility rent = multiplier × dice total (index = owned - 1). */
export const UTILITY_MULTIPLIERS = [4, 10] as const;

export const AUCTION_START_BID = 10;
export const AUCTION_MIN_INCREMENT = 10;
/** Step added by the "+N" quick-bid button in the auction panel (UI convenience only). */
export const AUCTION_BID_STEP = 50;
/** Quick-bid increments above the current high bid (UI convenience only; the engine still validates every bid). */
export const AUCTION_QUICK_BID_INCREMENTS = [10, 50, 100] as const;

/** Minimum valid next bid: the start bid with no bids yet, else high bid + increment. */
export function minimumNextBid(highBid: number, highBidderId: string | null): number {
  return highBidderId ? highBid + AUCTION_MIN_INCREMENT : AUCTION_START_BID;
}

/** Server-side lifetime of an open trade offer before it expires (ms). Enforced by the server clock, never the engine. */
export const TRADE_OFFER_EXPIRY_MS = 60_000;

/** Allowed AFK turn-timer values in seconds (0 = off). Shared by engine validation, server and lobby UI. */
export const TURN_TIMER_VALUES_SEC = [0, 30, 60, 90, 120] as const;
export type TurnTimerSec = (typeof TURN_TIMER_VALUES_SEC)[number];

/** Cash amounts for instant chaos events (see src/engine/chaos.ts for the events themselves). */
export const CHAOS_AMOUNTS = {
  diwaliBonus: 100,
  taxSeasonPerProperty: 10,
  luckyDraw: 200,
  taxRefundPct: 5,
  taxRefundMin: 20,
  taxRefundMax: 150,
  wealthTax: 100,
  chaiBreak: 150,
  railDividendPerRailway: 50,
  realEstateBoomPerSet: 100,
  pickpocket: 100,
  cricketWinBonus: 150,
  shoppingSpreePct: 5,
  shoppingSpreeMin: 10,
  shoppingSpreeMax: 100,
  kittyPartyPerPlayer: 20,
  inspectionPerHouse: 20,
  inspectionPerHotel: 100,
} as const;

/** Cash/multiplier constants for lobby mutators (see src/engine/mutators.ts). */
export const MUTATOR_AMOUNTS = {
  underdogBoost: 50,
  rentRushMultiplier: 1.5,
  hotPropertyMultiplier: 2,
  startingDealsPerPlayer: 2,
} as const;

/** Cost to unmortgage = mortgageValue + 10% interest, rounded UP to the next whole unit. */
export function unmortgageCost(mortgageValue: number): number {
  // Epsilon guard: FP overshoot (e.g. 100 * 1.1 = 110.00000000000001) must not
  // push an exact-integer product up to the next unit.
  return Math.ceil(mortgageValue * (1 + MORTGAGE_INTEREST_RATE) - 1e-9);
}

/** Interest only (paid when receiving a mortgaged property), rounded UP to the next whole unit. */
export function mortgageInterest(mortgageValue: number): number {
  return Math.ceil(mortgageValue * MORTGAGE_INTEREST_RATE - 1e-9);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tile types (discriminated union — narrow on `type`, no optional-field `!`)
// ─────────────────────────────────────────────────────────────────────────────

export type ColorGroup =
  | 'BROWN'
  | 'LIGHT_BLUE'
  | 'PINK'
  | 'ORANGE'
  | 'RED'
  | 'YELLOW'
  | 'GREEN'
  | 'DARK_BLUE';

/** Icon keys the UI maps to SVGs (matches the symbols on the printed board). */
export type TileIcon =
  | 'go'
  | 'jail'
  | 'parking'
  | 'police'
  | 'chance'
  | 'chest'
  | 'train'
  | 'bulb'
  | 'tap'
  | 'tax'
  | 'luxury';

/** [base, 1 house, 2 houses, 3 houses, 4 houses, hotel] */
export type RentLadder = readonly [number, number, number, number, number, number];

interface TileBase {
  id: number;
  name: string;
  icon?: TileIcon;
  /** Golden "Home Turf" badge + highlight in the UI. */
  isHomeTurf?: boolean;
}

export interface SimpleTile extends TileBase {
  type: 'GO' | 'CHANCE' | 'COMMUNITY_CHEST' | 'JAIL' | 'FREE_PARKING' | 'GO_TO_JAIL';
}

export interface TaxTile extends TileBase {
  type: 'TAX';
  amount: number;
}

export interface PropertyTile extends TileBase {
  type: 'PROPERTY';
  price: number;
  mortgageValue: number;
  colorGroup: ColorGroup;
  houseCost: number;
  rent: RentLadder;
}

export interface RailwayTile extends TileBase {
  type: 'RAILWAY';
  price: number;
  mortgageValue: number;
}

export interface UtilityTile extends TileBase {
  type: 'UTILITY';
  utility: 'ELECTRIC' | 'WATER';
  price: number;
  mortgageValue: number;
}

export type OwnableTile = PropertyTile | RailwayTile | UtilityTile;
export type BoardTile = SimpleTile | TaxTile | OwnableTile;
export type TileType = BoardTile['type'];

export function isOwnable(tile: BoardTile): tile is OwnableTile {
  return tile.type === 'PROPERTY' || tile.type === 'RAILWAY' || tile.type === 'UTILITY';
}

export function isProperty(tile: BoardTile): tile is PropertyTile {
  return tile.type === 'PROPERTY';
}

// ─────────────────────────────────────────────────────────────────────────────
// Tokens
// ─────────────────────────────────────────────────────────────────────────────

export interface DesiToken {
  id: string;
  name: string;
  emoji: string;
  tagline: string;
}

export const DESI_TOKENS: readonly DesiToken[] = [
  { id: 'auto', name: 'Auto-Rickshaw', emoji: '🛺', tagline: 'Meter down, seedha Kolkata!' },
  { id: 'chai', name: 'Cutting Chai', emoji: '🫖', tagline: 'Garam chai aur thanda dimaag.' },
  { id: 'bat', name: 'Cricket Bat', emoji: '🏏', tagline: 'Last ball sixer mode.' },
  { id: 'metro', name: 'Metro Card', emoji: '🚇', tagline: 'No traffic, direct express.' },
  { id: 'chappal', name: 'Hawai Chappal', emoji: '🩴', tagline: 'Mummy-approved weapon.' },
  { id: 'samosa', name: 'Samosa', emoji: '🥟', tagline: 'Aloo andar, paisa bahar.' },
];

// ─────────────────────────────────────────────────────────────────────────────
// The 40 tiles
// ─────────────────────────────────────────────────────────────────────────────

export const BOARD_TILES: readonly BoardTile[] = [
  { id: 0, name: 'GO', type: 'GO', icon: 'go' },
  { id: 1, name: 'Guwahati', type: 'PROPERTY', price: 60, mortgageValue: 30, colorGroup: 'BROWN', houseCost: 50, rent: [2, 10, 30, 90, 160, 250] },
  { id: 2, name: 'Community Chest', type: 'COMMUNITY_CHEST', icon: 'chest' },
  { id: 3, name: 'Bhubaneshwar', type: 'PROPERTY', price: 60, mortgageValue: 30, colorGroup: 'BROWN', houseCost: 50, rent: [4, 20, 60, 180, 320, 450] },
  { id: 4, name: 'Income Tax', type: 'TAX', amount: 200, icon: 'tax' },
  { id: 5, name: 'Chennai Central Railway Station', type: 'RAILWAY', price: 200, mortgageValue: 100, icon: 'train' },
  { id: 6, name: 'Panaji (Goa)', type: 'PROPERTY', price: 100, mortgageValue: 50, colorGroup: 'LIGHT_BLUE', houseCost: 50, rent: [6, 30, 90, 270, 400, 550] },
  { id: 7, name: 'Chance', type: 'CHANCE', icon: 'chance' },
  { id: 8, name: 'Agra', type: 'PROPERTY', price: 100, mortgageValue: 50, colorGroup: 'LIGHT_BLUE', houseCost: 50, rent: [6, 30, 90, 270, 400, 550] },
  { id: 9, name: 'Vadodara', type: 'PROPERTY', price: 120, mortgageValue: 60, colorGroup: 'LIGHT_BLUE', houseCost: 50, rent: [8, 40, 100, 300, 450, 600] },
  { id: 10, name: 'Jail / Just Visiting', type: 'JAIL', icon: 'jail' },
  { id: 11, name: 'Ludhiana', type: 'PROPERTY', price: 140, mortgageValue: 70, colorGroup: 'PINK', houseCost: 100, rent: [10, 50, 150, 450, 625, 750] },
  { id: 12, name: 'Electric Company', type: 'UTILITY', utility: 'ELECTRIC', price: 150, mortgageValue: 75, icon: 'bulb' },
  { id: 13, name: 'Patna', type: 'PROPERTY', price: 140, mortgageValue: 70, colorGroup: 'PINK', houseCost: 100, rent: [10, 50, 150, 450, 625, 750] },
  { id: 14, name: 'Bhopal', type: 'PROPERTY', price: 160, mortgageValue: 80, colorGroup: 'PINK', houseCost: 100, rent: [12, 60, 180, 500, 700, 900] },
  { id: 15, name: 'Howrah Railway Station', type: 'RAILWAY', price: 200, mortgageValue: 100, icon: 'train', isHomeTurf: true },
  { id: 16, name: 'Indore', type: 'PROPERTY', price: 180, mortgageValue: 90, colorGroup: 'ORANGE', houseCost: 100, rent: [14, 70, 200, 550, 750, 950] },
  { id: 17, name: 'Community Chest', type: 'COMMUNITY_CHEST', icon: 'chest' },
  { id: 18, name: 'Nagpur', type: 'PROPERTY', price: 180, mortgageValue: 90, colorGroup: 'ORANGE', houseCost: 100, rent: [14, 70, 200, 550, 750, 950] },
  { id: 19, name: 'Kochi', type: 'PROPERTY', price: 200, mortgageValue: 100, colorGroup: 'ORANGE', houseCost: 100, rent: [16, 80, 220, 600, 800, 1000] },
  { id: 20, name: 'Free Parking', type: 'FREE_PARKING', icon: 'parking' },
  { id: 21, name: 'Lucknow', type: 'PROPERTY', price: 220, mortgageValue: 110, colorGroup: 'RED', houseCost: 150, rent: [18, 90, 250, 700, 875, 1050] },
  { id: 22, name: 'Chance', type: 'CHANCE', icon: 'chance' },
  { id: 23, name: 'Chandigarh', type: 'PROPERTY', price: 220, mortgageValue: 110, colorGroup: 'RED', houseCost: 150, rent: [18, 90, 250, 700, 875, 1050] },
  { id: 24, name: 'Jaipur', type: 'PROPERTY', price: 240, mortgageValue: 120, colorGroup: 'RED', houseCost: 150, rent: [20, 100, 300, 750, 925, 1100] },
  { id: 25, name: 'New Delhi Railway Station', type: 'RAILWAY', price: 200, mortgageValue: 100, icon: 'train' },
  { id: 26, name: 'Pune', type: 'PROPERTY', price: 260, mortgageValue: 130, colorGroup: 'YELLOW', houseCost: 150, rent: [22, 110, 330, 800, 975, 1150] },
  { id: 27, name: 'Hyderabad', type: 'PROPERTY', price: 260, mortgageValue: 130, colorGroup: 'YELLOW', houseCost: 150, rent: [22, 110, 330, 800, 975, 1150] },
  { id: 28, name: 'Water Works', type: 'UTILITY', utility: 'WATER', price: 150, mortgageValue: 75, icon: 'tap' },
  { id: 29, name: 'Ahmedabad', type: 'PROPERTY', price: 280, mortgageValue: 140, colorGroup: 'YELLOW', houseCost: 150, rent: [24, 120, 360, 850, 1025, 1200] },
  { id: 30, name: 'Go To Jail', type: 'GO_TO_JAIL', icon: 'police' },
  { id: 31, name: 'Kolkata', type: 'PROPERTY', price: 300, mortgageValue: 150, colorGroup: 'GREEN', houseCost: 200, rent: [26, 130, 390, 900, 1100, 1275], isHomeTurf: true },
  { id: 32, name: 'Chennai', type: 'PROPERTY', price: 300, mortgageValue: 150, colorGroup: 'GREEN', houseCost: 200, rent: [26, 130, 390, 900, 1100, 1275] },
  { id: 33, name: 'Community Chest', type: 'COMMUNITY_CHEST', icon: 'chest' },
  { id: 34, name: 'Bengaluru', type: 'PROPERTY', price: 320, mortgageValue: 160, colorGroup: 'GREEN', houseCost: 200, rent: [28, 150, 450, 1000, 1200, 1400] },
  { id: 35, name: 'Chhatrapati Shivaji Terminus', type: 'RAILWAY', price: 200, mortgageValue: 100, icon: 'train' },
  { id: 36, name: 'Chance', type: 'CHANCE', icon: 'chance' },
  { id: 37, name: 'Delhi', type: 'PROPERTY', price: 350, mortgageValue: 175, colorGroup: 'DARK_BLUE', houseCost: 200, rent: [35, 175, 500, 1100, 1300, 1500] },
  { id: 38, name: 'Luxury Tax', type: 'TAX', amount: 100, icon: 'luxury' },
  { id: 39, name: 'Mumbai', type: 'PROPERTY', price: 400, mortgageValue: 200, colorGroup: 'DARK_BLUE', houseCost: 200, rent: [50, 200, 600, 1400, 1700, 2000] },
];

// ─────────────────────────────────────────────────────────────────────────────
// Derived lookups (computed from BOARD_TILES — never hand-edit these)
// ─────────────────────────────────────────────────────────────────────────────

/** Tile by id. Wraps around the board, so getTile(-3) and getTile(43) both work. */
export function getTile(id: number): BoardTile {
  return BOARD_TILES[((id % BOARD_SIZE) + BOARD_SIZE) % BOARD_SIZE];
}

export const RAILWAY_TILE_IDS: readonly number[] = BOARD_TILES.filter((t) => t.type === 'RAILWAY').map((t) => t.id);
export const UTILITY_TILE_IDS: readonly number[] = BOARD_TILES.filter((t) => t.type === 'UTILITY').map((t) => t.id);

export const COLOR_GROUP_ORDER: readonly ColorGroup[] = [
  'BROWN', 'LIGHT_BLUE', 'PINK', 'ORANGE', 'RED', 'YELLOW', 'GREEN', 'DARK_BLUE',
];

const COLOR_GROUP_META: Record<ColorGroup, { label: string }> = {
  BROWN: { label: 'Brown' },
  LIGHT_BLUE: { label: 'Light Blue' },
  PINK: { label: 'Pink' },
  ORANGE: { label: 'Orange' },
  RED: { label: 'Red' },
  YELLOW: { label: 'Yellow' },
  GREEN: { label: 'Green' },
  DARK_BLUE: { label: 'Dark Blue' },
};

export interface ColorGroupInfo {
  key: ColorGroup;
  label: string;
  tileIds: readonly number[];
  size: number;
  houseCost: number;
}

export const COLOR_GROUPS: Record<ColorGroup, ColorGroupInfo> = (() => {
  const groups = {} as Record<ColorGroup, ColorGroupInfo>;
  for (const key of COLOR_GROUP_ORDER) {
    const tiles = BOARD_TILES.filter((t): t is PropertyTile => t.type === 'PROPERTY' && t.colorGroup === key);
    groups[key] = {
      key,
      ...COLOR_GROUP_META[key],
      tileIds: tiles.map((t) => t.id),
      size: tiles.length,
      houseCost: tiles[0].houseCost,
    };
  }
  return groups;
})();

// ─────────────────────────────────────────────────────────────────────────────
// Cards
// ─────────────────────────────────────────────────────────────────────────────

export type CardActionType =
  | 'COLLECT' // from the Bank
  | 'PAY' // to the Bank
  | 'COLLECT_FROM_ALL'
  | 'PAY_TO_ALL'
  | 'PAY_RANDOM_PLAYER'
  | 'COLLECT_RANDOM_PLAYER'
  | 'MOVE_TO' // forward to targetTileId; collectGo says whether passing/landing on GO pays salary
  | 'MOVE_TO_NEAREST' // forward to nearest RAILWAY / UTILITY; rentRule applies if owned by another player
  | 'MOVE_BACK' // never collects GO; the landed tile IS resolved (may chain into another card draw)
  | 'GO_TO_JAIL'
  | 'GET_OUT_OF_JAIL'
  | 'REPAIRS';

export type SoundCueType = 'COIN_CHIME' | 'CID_JAIL' | 'PAISA_HI_PAISA' | 'KHATAM_TATA';

export type NearestKind = 'RAILWAY' | 'UTILITY';
/** DOUBLE_RAILWAY_RENT: pay 2× the owner's normal railway rent. TEN_TIMES_DICE: roll, pay 10× the total. */
export type NearestRentRule = 'DOUBLE_RAILWAY_RENT' | 'TEN_TIMES_DICE';

/**
 * Text placeholders, interpolated by the engine when a card is drawn:
 *   {player}          active player's nickname
 *   {target}          random OTHER solvent player's nickname
 *   {amount}          formatMoney(card.amount)
 *   {houseRepairCost} formatMoney(card.houseRepairCost)
 *   {hotelRepairCost} formatMoney(card.hotelRepairCost)
 * Never hardcode money in `text` — use the placeholders so data and text can't drift.
 */
export const CARD_PLACEHOLDERS = ['player', 'target', 'amount', 'houseRepairCost', 'hotelRepairCost'] as const;
export type CardPlaceholder = (typeof CARD_PLACEHOLDERS)[number];

export interface GameCard {
  id: string;
  deck: 'CHANCE' | 'COMMUNITY_CHEST';
  title: string;
  text: string;
  action: CardActionType;
  amount?: number;
  targetTileId?: number;
  collectGo?: boolean; // MOVE_TO only
  nearest?: NearestKind; // MOVE_TO_NEAREST only
  rentRule?: NearestRentRule; // MOVE_TO_NEAREST only
  houseRepairCost?: number;
  hotelRepairCost?: number;
  soundCue?: SoundCueType;
  /** Lobby-created cards. Set by the lobby card creator, never in DESI_CARDS. */
  isCustom?: boolean;
  authorId?: string;
}

/** Guardrails for the lobby Custom Card Creator (enforced in the engine AND the form). */
export const CUSTOM_CARD_LIMITS = {
  maxTitleLength: 40,
  maxTextLength: 160,
  maxAmount: 300,
  maxCardsPerPlayer: 3,
  allowedActions: [
    'COLLECT',
    'PAY',
    'COLLECT_FROM_ALL',
    'PAY_TO_ALL',
    'PAY_RANDOM_PLAYER',
    'COLLECT_RANDOM_PLAYER',
  ] as readonly CardActionType[],
} as const;

export const DESI_CARDS: readonly GameCard[] = [
  // ───────────────────────────── CHANCE (16) ─────────────────────────────
  {
    id: 'ch_1',
    deck: 'CHANCE',
    title: 'Splitwise Ka Chamatkar: Hisaab Clear!',
    text: '{target} ne finally 3 mahine purana momos ka udhaar chukaya! {player} collects {amount} from {target}.',
    action: 'COLLECT_RANDOM_PLAYER',
    amount: 120,
    soundCue: 'COIN_CHIME',
  },
  {
    id: 'ch_2',
    deck: 'CHANCE',
    title: 'Oye! Galat QR Scan Ho Gaya',
    text: '{player} ne neend mein galat QR scan kar diya! Pay {amount} directly to {target}.',
    action: 'PAY_RANDOM_PLAYER',
    amount: 100,
    soundCue: 'KHATAM_TATA',
  },
  {
    id: 'ch_3',
    deck: 'CHANCE',
    title: 'IRCTC Ka Chamatkar: Tatkal Confirm!',
    text: 'Server crash hone se pehle {player} ki Tatkal ticket confirm ho gayi! Advance to New Delhi Railway Station.',
    action: 'MOVE_TO',
    targetTileId: 25,
    collectGo: true,
    soundCue: 'PAISA_HI_PAISA',
  },
  {
    id: 'ch_4',
    deck: 'CHANCE',
    title: 'Traffic Mama Ne Pakad Liya',
    text: '{player} bina helmet scooty chalate pakde gaye! Seedha Jail jao, do not pass GO.',
    action: 'GO_TO_JAIL',
    soundCue: 'CID_JAIL',
  },
  {
    id: 'ch_5',
    deck: 'CHANCE',
    title: '2 AM Biryani Bhandara',
    text: '{player} ko raat 2 baje bhookh lagi aur sabke liye biryani order kar di! Pay {amount} to every player.',
    action: 'PAY_TO_ALL',
    amount: 40,
    soundCue: 'KHATAM_TATA',
  },
  {
    id: 'ch_6',
    deck: 'CHANCE',
    title: 'Jugaad Ho Gaya: MLA Chacha Ka Pass',
    text: '{player} ke paas MLA chacha ka number hai! Keep this Get Out of Jail Free card.',
    action: 'GET_OUT_OF_JAIL',
    soundCue: 'PAISA_HI_PAISA',
  },
  {
    id: 'ch_7',
    deck: 'CHANCE',
    title: 'Howrah Bridge Pe Phans Gaye, Bhai',
    text: '{player} bheed mein phans gaye! Go back 3 spaces.',
    action: 'MOVE_BACK',
    amount: 3,
  },
  {
    id: 'ch_8',
    deck: 'CHANCE',
    title: 'Mumbai Meri Jaan: Lottery Lag Gayi',
    text: '{player} ki lottery lag gayi! Advance directly to Mumbai.',
    action: 'MOVE_TO',
    targetTileId: 39,
    collectGo: true,
    soundCue: 'PAISA_HI_PAISA',
  },
  {
    id: 'ch_9',
    deck: 'CHANCE',
    title: 'Local Train Pakad Li',
    text: '{player} ne last local pakad li! Advance to the nearest Railway Station. Agar kisi ka hai, owner ko double rent do.',
    action: 'MOVE_TO_NEAREST',
    nearest: 'RAILWAY',
    rentRule: 'DOUBLE_RAILWAY_RENT',
  },
  {
    id: 'ch_10',
    deck: 'CHANCE',
    title: 'Dusri Local Bhi Aa Gayi',
    text: 'Ek aur local aa gayi aur {player} chadh gaye! Advance to the nearest Railway Station. Agar kisi ka hai, owner ko double rent do.',
    action: 'MOVE_TO_NEAREST',
    nearest: 'RAILWAY',
    rentRule: 'DOUBLE_RAILWAY_RENT',
  },
  {
    id: 'ch_11',
    deck: 'CHANCE',
    title: 'Load Shedding Ka Jugaad',
    text: 'Light gayi, {player} jugaad lagane nikle! Advance to the nearest Utility. Agar kisi ka hai, dice phenko aur 10× pay karo.',
    action: 'MOVE_TO_NEAREST',
    nearest: 'UTILITY',
    rentRule: 'TEN_TIMES_DICE',
  },
  {
    id: 'ch_12',
    deck: 'CHANCE',
    title: 'Subah Ki Pehli Chai',
    text: 'Subah ki pehli chai ki chuski ke saath {player} advance to GO! Collect your GO salary.',
    action: 'MOVE_TO',
    targetTileId: 0,
    collectGo: true,
    soundCue: 'PAISA_HI_PAISA',
  },
  {
    id: 'ch_13',
    deck: 'CHANCE',
    title: 'Howrah Express Pakad Li',
    text: '{player} ne Howrah Express pakad li! Advance to Howrah Railway Station.',
    action: 'MOVE_TO',
    targetTileId: 15,
    collectGo: true,
  },
  {
    id: 'ch_14',
    deck: 'CHANCE',
    title: 'Bijli Bill Ka Jhatka',
    text: 'AC poori raat chalaya, bijli bill aaya! {player} pays {amount} to the Bank.',
    action: 'PAY',
    amount: 150,
    soundCue: 'KHATAM_TATA',
  },
  {
    id: 'ch_15',
    deck: 'CHANCE',
    title: 'Gully Cricket Ka Inaam',
    text: 'Gully cricket mein Man of the Match! {player} collects {amount} from the Bank.',
    action: 'COLLECT',
    amount: 100,
    soundCue: 'COIN_CHIME',
  },
  {
    id: 'ch_16',
    deck: 'CHANCE',
    title: 'Monsoon Mein Chhat Tapki',
    text: 'Baarish mein {player} ki chhat tapakne lagi! Pay {houseRepairCost} per house and {hotelRepairCost} per hotel.',
    action: 'REPAIRS',
    houseRepairCost: 25,
    hotelRepairCost: 100,
    soundCue: 'KHATAM_TATA',
  },

  // ─────────────────────── COMMUNITY CHEST (16) ───────────────────────
  {
    id: 'cc_1',
    deck: 'COMMUNITY_CHEST',
    title: 'Janamdin Ki Vasooli',
    text: 'Aaj {player} ka birthday hai! Har player se {amount} gift vasoolo.',
    action: 'COLLECT_FROM_ALL',
    amount: 50,
    soundCue: 'PAISA_HI_PAISA',
  },
  {
    id: 'cc_2',
    deck: 'COMMUNITY_CHEST',
    title: 'Scratch Card Ne Dhoka Nahi Diya',
    text: 'Better luck next time ke badle {player} ko sach mein cashback mila! Collect {amount} from Bank.',
    action: 'COLLECT',
    amount: 150,
    soundCue: 'COIN_CHIME',
  },
  {
    id: 'cc_3',
    deck: 'COMMUNITY_CHEST',
    title: 'Corporation Wale Aa Gaye',
    text: '{player} ke flats pe illegal balcony nikli hai! Pay {houseRepairCost} per house and {hotelRepairCost} per hotel.',
    action: 'REPAIRS',
    houseRepairCost: 35,
    hotelRepairCost: 115,
    soundCue: 'KHATAM_TATA',
  },
  {
    id: 'cc_4',
    deck: 'COMMUNITY_CHEST',
    title: 'Park Street Ka Adda: Roll + Cha',
    text: 'Park Street pe roll aur chai ka plan bana! {player} advances to Kolkata.',
    action: 'MOVE_TO',
    targetTileId: 31,
    collectGo: true,
  },
  {
    id: 'cc_5',
    deck: 'COMMUNITY_CHEST',
    title: 'Dost Ki Tip, Apna Dip',
    text: '{player} ne dost ki tip pe paisa lagaya aur doob gaya! Pay {amount} to Bank.',
    action: 'PAY',
    amount: 100,
    soundCue: 'KHATAM_TATA',
  },
  {
    id: 'cc_6',
    deck: 'COMMUNITY_CHEST',
    title: 'Lifafa Mila, Shagun Ho Gaya',
    text: 'Shaadi mein {player} ko rishtedaron se lifafa mila! Collect {amount}.',
    action: 'COLLECT',
    amount: 200,
    soundCue: 'PAISA_HI_PAISA',
  },
  {
    id: 'cc_7',
    deck: 'COMMUNITY_CHEST',
    title: 'Diwali Bonus Aaya',
    text: 'Office se Diwali bonus aaya! {player} collects {amount}.',
    action: 'COLLECT',
    amount: 100,
    soundCue: 'PAISA_HI_PAISA',
  },
  {
    id: 'cc_8',
    deck: 'COMMUNITY_CHEST',
    title: 'ITR Refund Aa Gaya',
    text: 'Income tax refund finally aa gaya! {player} collects {amount}.',
    action: 'COLLECT',
    amount: 20,
    soundCue: 'COIN_CHIME',
  },
  {
    id: 'cc_9',
    deck: 'COMMUNITY_CHEST',
    title: 'Mausam Ka Bukhaar',
    text: 'Mausam badla aur {player} ko bukhaar chadh gaya! Pay {amount} doctor ki fees to the Bank.',
    action: 'PAY',
    amount: 50,
    soundCue: 'KHATAM_TATA',
  },
  {
    id: 'cc_10',
    deck: 'COMMUNITY_CHEST',
    title: 'Admission Ka Season',
    text: 'School admission ka season aa gaya! {player} pays {amount} to the Bank.',
    action: 'PAY',
    amount: 100,
    soundCue: 'KHATAM_TATA',
  },
  {
    id: 'cc_11',
    deck: 'COMMUNITY_CHEST',
    title: 'Sharma Ji Ki Sifarish',
    text: 'Sharma ji ne sifarish laga di! {player} keeps this Get Out of Jail Free card.',
    action: 'GET_OUT_OF_JAIL',
    soundCue: 'PAISA_HI_PAISA',
  },
  {
    id: 'cc_12',
    deck: 'COMMUNITY_CHEST',
    title: 'Jaali Ticket Pakda Gaya',
    text: '{player} bina ticket ke train mein pakde gaye! Go directly to Jail, do not pass GO.',
    action: 'GO_TO_JAIL',
    soundCue: 'CID_JAIL',
  },
  {
    id: 'cc_13',
    deck: 'COMMUNITY_CHEST',
    title: 'Destination Wedding in Jaipur',
    text: 'Cousin ki destination wedding Jaipur mein hai! {player} advances to Jaipur.',
    action: 'MOVE_TO',
    targetTileId: 24,
    collectGo: true,
  },
  {
    id: 'cc_14',
    deck: 'COMMUNITY_CHEST',
    title: 'Raddi Wale Ka Deal',
    text: 'Purane akhbaar aur raddi bech kar {player} collects {amount}.',
    action: 'COLLECT',
    amount: 25,
    soundCue: 'COIN_CHIME',
  },
  {
    id: 'cc_15',
    deck: 'COMMUNITY_CHEST',
    title: 'Antakshari Mein Second Prize',
    text: 'Society antakshari mein second prize mila! {player} collects {amount}.',
    action: 'COLLECT',
    amount: 10,
    soundCue: 'COIN_CHIME',
  },
  {
    id: 'cc_16',
    deck: 'COMMUNITY_CHEST',
    title: 'Society Maintenance Ka Notice',
    text: 'Society maintenance ka notice aaya! {player} pays {amount} to the Bank.',
    action: 'PAY',
    amount: 50,
    soundCue: 'KHATAM_TATA',
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// Validation (used by boardData.test.ts; also safe to call in dev on startup)
// ─────────────────────────────────────────────────────────────────────────────

const AMOUNT_ACTIONS: readonly CardActionType[] = [
  'COLLECT', 'PAY', 'COLLECT_FROM_ALL', 'PAY_TO_ALL', 'PAY_RANDOM_PLAYER', 'COLLECT_RANDOM_PLAYER',
];
const TARGET_ACTIONS: readonly CardActionType[] = ['PAY_RANDOM_PLAYER', 'COLLECT_RANDOM_PLAYER'];
const SOUND_CUES: readonly SoundCueType[] = ['COIN_CHIME', 'CID_JAIL', 'PAISA_HI_PAISA', 'KHATAM_TATA'];

/** Returns a list of human-readable problems; an empty array means the data is valid. */
export function validateBoardData(): string[] {
  const errors: string[] = [];
  const err = (msg: string) => errors.push(msg);

  // ── Board shape ──
  if (BOARD_TILES.length !== BOARD_SIZE) err(`Expected ${BOARD_SIZE} tiles, found ${BOARD_TILES.length}`);
  BOARD_TILES.forEach((t, i) => {
    if (t.id !== i) err(`Tile at index ${i} has id ${t.id}`);
  });

  const corners: Array<[number, TileType]> = [
    [0, 'GO'], [10, 'JAIL'], [20, 'FREE_PARKING'], [30, 'GO_TO_JAIL'],
  ];
  for (const [id, type] of corners) {
    if (BOARD_TILES[id]?.type !== type) err(`Tile ${id} must be ${type}`);
  }

  const count = (type: TileType) => BOARD_TILES.filter((t) => t.type === type).length;
  const expectedCounts: Array<[TileType, number]> = [
    ['PROPERTY', 22], ['RAILWAY', 4], ['UTILITY', 2], ['TAX', 2], ['CHANCE', 3], ['COMMUNITY_CHEST', 3],
  ];
  for (const [type, n] of expectedCounts) {
    if (count(type) !== n) err(`Expected ${n} ${type} tiles, found ${count(type)}`);
  }

  // ── Ownables ──
  for (const t of BOARD_TILES) {
    if (!isOwnable(t)) continue;
    if (t.mortgageValue * 2 !== t.price) err(`${t.name}: mortgageValue must be half of price`);
    if (t.type === 'PROPERTY') {
      if (t.rent.length !== 6) err(`${t.name}: rent ladder must have 6 entries`);
      for (let i = 1; i < t.rent.length; i++) {
        if (t.rent[i] <= t.rent[i - 1]) err(`${t.name}: rent ladder must be strictly increasing`);
      }
    }
  }

  // ── Colour groups ──
  for (const key of COLOR_GROUP_ORDER) {
    const g = COLOR_GROUPS[key];
    const expected = key === 'BROWN' || key === 'DARK_BLUE' ? 2 : 3;
    if (g.size !== expected) err(`${key}: expected ${expected} properties, found ${g.size}`);
    const costs = new Set(g.tileIds.map((id) => (getTile(id) as PropertyTile).houseCost));
    if (costs.size !== 1) err(`${key}: properties must share one houseCost`);
  }

  // ── Home turf ──
  const turf = BOARD_TILES.filter((t) => t.isHomeTurf).map((t) => t.id).sort((a, b) => a - b);
  if (turf.join() !== '15,31') err(`Home Turf must be tiles 15 and 31, found ${turf.join()}`);

  // ── Cards ──
  const ids = new Set<string>();
  for (const deck of ['CHANCE', 'COMMUNITY_CHEST'] as const) {
    const cards = DESI_CARDS.filter((c) => c.deck === deck);
    if (cards.length !== 16) err(`${deck}: expected 16 cards, found ${cards.length}`);
    if (cards.filter((c) => c.action === 'GET_OUT_OF_JAIL').length !== 1) {
      err(`${deck}: expected exactly one GET_OUT_OF_JAIL card`);
    }
  }

  for (const c of DESI_CARDS) {
    if (ids.has(c.id)) err(`Duplicate card id ${c.id}`);
    ids.add(c.id);

    if (!c.text.includes('{player}')) err(`${c.id}: text must contain {player}`);
    if (c.soundCue && !SOUND_CUES.includes(c.soundCue)) err(`${c.id}: unknown soundCue`);

    const used = [...c.text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    for (const p of used) {
      if (!(CARD_PLACEHOLDERS as readonly string[]).includes(p)) err(`${c.id}: unknown placeholder {${p}}`);
    }
    if (/\bM\d/.test(c.text)) err(`${c.id}: hardcoded money in text — use a placeholder`);

    if (AMOUNT_ACTIONS.includes(c.action)) {
      if (!c.amount || c.amount <= 0) err(`${c.id}: needs a positive amount`);
      if (!c.text.includes('{amount}')) err(`${c.id}: text must contain {amount}`);
    }
    if (TARGET_ACTIONS.includes(c.action) !== c.text.includes('{target}')) {
      err(`${c.id}: {target} must appear exactly in PAY/COLLECT_RANDOM_PLAYER cards`);
    }
    if (c.action === 'MOVE_TO') {
      if (c.targetTileId === undefined || c.targetTileId < 0 || c.targetTileId >= BOARD_SIZE) {
        err(`${c.id}: MOVE_TO needs a valid targetTileId`);
      }
      if (typeof c.collectGo !== 'boolean') err(`${c.id}: MOVE_TO needs an explicit collectGo`);
    }
    if (c.action === 'MOVE_TO_NEAREST' && (!c.nearest || !c.rentRule)) {
      err(`${c.id}: MOVE_TO_NEAREST needs nearest and rentRule`);
    }
    if (c.action === 'MOVE_BACK' && !(c.amount && c.amount > 0)) err(`${c.id}: MOVE_BACK needs amount`);
    if (c.action === 'REPAIRS') {
      if (!c.houseRepairCost || !c.hotelRepairCost) err(`${c.id}: REPAIRS needs both repair costs`);
      if (!c.text.includes('{houseRepairCost}') || !c.text.includes('{hotelRepairCost}')) {
        err(`${c.id}: REPAIRS text must contain both repair placeholders`);
      }
    }
  }

  return errors;
}
