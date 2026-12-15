import type { BotLevel } from '../engine/bots/chooseAction.ts';
import type { Action, GameEvent, GameState, HouseRules } from '../engine/types.ts';

export interface LobbyPlayer {
  id: string;
  name: string;
  tokenId: string;
  color: string;
  isBot: boolean;
  level: BotLevel;
  connected: boolean;
  isHost: boolean;
  /** Seconds left before a bot takes over this disconnected player's seat (null when not away). */
  awaySecs: number | null;
  /** True while a bot is playing on behalf of a human who left or timed out. */
  botCover: boolean;
}

export interface LobbySnapshot {
  code: string;
  hostId: string;
  players: LobbyPlayer[];
  started: boolean;
  houseRules: HouseRules;
  /** Number of people watching the room. */
  spectators: number;
}

export interface ChatMessage {
  id: string;
  at: number;
  senderId: string;
  name: string;
  color: string;
  /** 'system' lines are server feed notices (reconnected / took back seat), rendered without a sender. */
  role: 'player' | 'spectator' | 'system';
  text: string;
}

/** Server-computed AFK deadline for the pending decision (null = no timer running). */
export interface TurnDeadline {
  playerId: string;
  /** Phase kind ('AWAIT_ROLL', 'DEBT', …) or 'TRADE_RESPONSE' for an open trade offer. */
  phase: string;
  /** Epoch ms on the SERVER clock when the decision expires; pair with `serverNow` to correct skew. */
  atMs: number;
}

export interface RoomSnapshot {
  lobby: LobbySnapshot;
  state: GameState | null;
  events: GameEvent[];
  /** Recent chat history (newest last, at most 50) so rejoins and spectators see context. */
  chat: ChatMessage[];
  /** Increments on every applied action; clients use it to avoid duplicating feed entries. */
  version: number;
  /** Active AFK turn-timer deadline, or null (timer off / AUCTION / GAME_OVER / bot's turn). */
  turnDeadline: TurnDeadline | null;
  /** True while the turn timer is frozen (actor disconnected/grace, room paused, no humans). */
  turnTimerPaused: boolean;
  /** Server-computed 60s trade-offer expiry deadline (null = no open offer being timed). */
  tradeDeadline?: TurnDeadline | null;
  /** True while the trade expiry timer is frozen (recipient disconnected/grace, room paused). */
  tradeTimerPaused?: boolean;
  /** Server-computed auction deadline (null = no auction timer running). Pair with `serverNow` for skew correction. */
  auctionDeadline?: TurnDeadline | null;
  /** Server clock at snapshot build time, for skew-corrected countdowns. */
  serverNow: number;
  /** Player the turn timer auto-played the action behind this version for (null = manual/bot). */
  lastAutoPlayerId: string | null;
}

export interface ChatSendPayload {
  code: string;
  text: string;
}

export interface Ack {
  ok: boolean;
  error?: string;
  /** Machine-readable failure kind (see the ERR_* constants); safe to branch on, never shown raw. */
  code?: string;
  playerId?: string;
  /** Secret used to reclaim your seat after a disconnect or refresh. */
  token?: string;
  spectator?: boolean;
  /** The token the server actually assigned to you (may differ from the requested one). */
  tokenId?: string;
  /** True when your requested token was already taken and the server assigned another. */
  tokenSwapped?: boolean;
  /** Set when a same-name join found a disconnected seat that can be taken back (room:reclaim). */
  reclaim?: ReclaimInfo;
}

/** Public seat summary for the "Is this you?" reclaim prompt. Never carries the secret seat token. */
export interface ReclaimInfo {
  name: string;
  /** Board token (icon) id of the seat, e.g. 'auto' resolved id from DESI_TOKENS. */
  tokenId: string;
  /** Human colour name of the seat ('gold', 'sky blue', …). */
  colorName: string;
}

export interface CreatePayload {
  name: string;
  tokenId: string;
  color: string;
}

export interface JoinPayload extends CreatePayload {
  code: string;
}

export interface RejoinPayload {
  code: string;
  playerId: string;
  token: string;
}

export interface ReclaimPayload {
  code: string;
  name: string;
}

export interface SpectatePayload {
  code: string;
  name?: string;
}

export interface AddBotPayload {
  level: BotLevel;
  name?: string;
  tokenId?: string;
  color?: string;
}

export interface SetTokenPayload {
  tokenId: string;
}

export interface KickedPayload {
  message: string;
  /** false when the seat simply moved to another tab (so the saved session must be kept). */
  clearSession: boolean;
}

/** Stable ack error when a room no longer exists (cleaned up, or server restarted). */
export const ROOM_NOT_FOUND_ERROR = 'Room not found';

/** Machine-readable ack failure kinds (Ack.code). Clients branch on these, never display them. */
export const ERR_NOT_FOUND = 'NOT_FOUND';
export const ERR_BAD_TOKEN = 'BAD_TOKEN';
export const ERR_KICKED = 'KICKED';
export const ERR_DUPLICATE_NAME_ACTIVE = 'DUPLICATE_NAME_ACTIVE';
export const ERR_RECLAIMABLE = 'RECLAIMABLE';
export const ERR_RATE_LIMITED = 'RATE_LIMITED';

/** Structured reason an action was rejected, so clients can show *why* (not just "illegal"). */
export interface ActionRejection {
  code: string;
  message: string;
}

export function actionRejection(actionType: string, message: string): ActionRejection {
  let code = `${actionType}_REJECTED`;
  if (message.startsWith("You've reached the build limit")) code = 'BUILD_LIMIT';
  else if (message.includes('colour set is mortgaged')) code = 'GROUP_MORTGAGED';
  else if (message.includes('Sell the buildings in this colour set')) code = 'GROUP_BUILDINGS';
  else if (message.includes('full unmortgaged colour set')) code = 'NOT_FULL_SET';
  else if (message.includes('Not your turn')) code = 'NOT_YOUR_TURN';
  else if (message.includes('Not enough cash')) code = 'INSUFFICIENT_CASH';
  else if (message.includes('Already mortgaged')) code = 'ALREADY_MORTGAGED';
  else if (message.includes('Not mortgaged')) code = 'NOT_MORTGAGED';
  return { code, message };
}

/** Wire format for room:error: "CODE: human message" (stable code + readable reason). */
export function formatActionRejection(rejection: ActionRejection): string {
  return `${rejection.code}: ${rejection.message}`;
}

export interface ServerToClientEvents {
  'room:snapshot': (snapshot: RoomSnapshot) => void;
  'room:error': (message: string) => void;
  'room:kicked': (payload: KickedPayload) => void;
  reaction: (payload: { playerId: string; emoji: string }) => void;
  'chat:message': (message: ChatMessage) => void;
}

export interface ClientToServerEvents {
  'room:create': (payload: CreatePayload, ack: (res: Ack) => void) => void;
  'room:join': (payload: JoinPayload, ack: (res: Ack) => void) => void;
  'room:rejoin': (payload: RejoinPayload, ack: (res: Ack) => void) => void;
  'room:reclaim': (payload: ReclaimPayload, ack: (res: Ack) => void) => void;
  'room:spectate': (payload: SpectatePayload, ack: (res: Ack) => void) => void;
  'room:leave': () => void;
  'lobby:addBot': (payload: AddBotPayload, ack: (res: Ack) => void) => void;
  'lobby:setToken': (payload: SetTokenPayload, ack: (res: Ack) => void) => void;
  'lobby:removePlayer': (payload: { playerId: string }, ack: (res: Ack) => void) => void;
  'lobby:rules': (payload: Partial<HouseRules>, ack: (res: Ack) => void) => void;
  'room:start': (payload: Record<string, never>, ack: (res: Ack) => void) => void;
  'room:rematch': (payload: Record<string, never>, ack: (res: Ack) => void) => void;
  action: (action: Action) => void;
  reaction: (payload: { emoji: string }) => void;
  'chat:send': (payload: ChatSendPayload, ack: (res: Ack) => void) => void;
}