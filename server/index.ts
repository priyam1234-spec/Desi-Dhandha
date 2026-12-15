import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { nextBotAction } from '../src/engine/bots/chooseAction.ts';
import type { BotLevel } from '../src/engine/bots/chooseAction.ts';
import {
  createBotTradeMemory,
  noteBotTradeResolution,
  recordBotTradeProposal,
} from '../src/engine/bots/tradeBot.ts';
import type { BotTradeMemory } from '../src/engine/bots/tradeBot.ts';
import { reduce } from '../src/engine/reduce.ts';
import { createRng } from '../src/engine/rng.ts';
import { createGame } from '../src/engine/setup.ts';
import type { Action, GameEvent, GameState, HouseRules, PlayerId, Rng } from '../src/engine/types.ts';
import { DEFAULT_HOUSE_RULES, validateHouseRulesPatch } from '../src/engine/types.ts';
import { DESI_TOKENS, TRADE_OFFER_EXPIRY_MS } from '../src/data/boardData.ts';
import type {
  Ack,
  AddBotPayload,
  ChatMessage,
  ChatSendPayload,
  ClientToServerEvents,
  CreatePayload,
  JoinPayload,
  LobbySnapshot,
  ReclaimPayload,
  RejoinPayload,
  RoomSnapshot,
  ServerToClientEvents,
  SetTokenPayload,
  SpectatePayload,
} from '../src/net/protocol.ts';
import {
  actionRejection,
  ERR_BAD_TOKEN,
  ERR_DUPLICATE_NAME_ACTIVE,
  ERR_KICKED,
  ERR_NOT_FOUND,
  ERR_RATE_LIMITED,
  ERR_RECLAIMABLE,
  formatActionRejection,
  ROOM_NOT_FOUND_ERROR,
} from '../src/net/protocol.ts';
import type { ActionRejection } from '../src/net/protocol.ts';
import { generateRoomCode } from '../src/net/roomCode.ts';
import {
  CREATE_RATE_LIMIT,
  JOIN_RATE_LIMIT,
  RATE_LIMITED_MESSAGE,
  RATE_WINDOW_MS,
  SlidingWindowLimiter,
} from './rateLimit.ts';
import {
  AFK_MAX_STRIKES,
  TurnTimerTracker,
  autoPlayAction,
  pendingTradeExpiry,
  pendingTurnDecision,
  registerAutoPlayStrikes,
  registerManualActionStrikes,
} from './turnTimer.ts';
import type { PendingDecision } from './turnTimer.ts';

// ---- Crash safety net: one bad event must never kill the server ----
process.on('uncaughtException', (err) => console.error('Uncaught exception:', err));
process.on('unhandledRejection', (err) => console.error('Unhandled rejection:', err));

const PORT = Number(process.env.PORT ?? 3001);
const MAX_SPECTATORS = 20;
const MAX_CHAT = 50;
const CHAT_WINDOW_MS = 10_000;
const CHAT_MAX_PER_WINDOW = 5;
const CHAT_MAX_LENGTH = 200;

/** Env override for tests: a positive finite number wins, anything else falls back. */
function envMs(name: string, fallback: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}
/** A disconnected player keeps their seat this long before a bot covers for them (>=30s; env-tunable for tests). */
const GRACE_MS = envMs('GRACE_MS', 60_000);
/** No human present this long → pause the bot loop. */
const IDLE_PAUSE_MS = envMs('IDLE_PAUSE_MS', 5 * 60_000);
/** No human present this long → delete the room. */
const IDLE_DELETE_MS = envMs('IDLE_DELETE_MS', 30 * 60_000);
/** How often the single idle scan runs. */
const IDLE_SCAN_MS = envMs('IDLE_SCAN_MS', 30_000);

const allowedOrigins = [
  'http://localhost:5173',
  'https://desi-dhandha.vercel.app',
  process.env.CLIENT_URL?.replace(/\/+$/, ''),
].filter((url): url is string => Boolean(url));

interface ServerPlayer {
  id: string;
  name: string;
  tokenId: string;
  color: string;
  isBot: boolean;
  level: BotLevel;
  connected: boolean;
  socketId: string | null;
  /** Secret that lets the same browser reclaim this seat. */
  token: string;
  /** Joined as a human (so a bot may currently be covering for them). */
  human: boolean;
  /** Epoch ms when the grace period ends (null when not away). */
  awayDeadline: number | null;
  /** Consecutive turn-timer auto-plays; reset by any manual action or seat reclaim. */
  afkStrikes: number;
}

interface SpectatorInfo {
  name: string;
  color: string;
}

interface Room {
  code: string;
  hostId: string;
  players: ServerPlayer[];
  /** Seat tokens the host removed: rejoining with one reports KICKED (never logged). */
  kickedTokens: Set<string>;
  /** Socket id → server-owned display identity (clients never supply this in chat). */
  spectators: Map<string, SpectatorInfo>;
  chat: ChatMessage[];
  started: boolean;
  houseRules: HouseRules;
  state: GameState | null;
  rng: Rng;
  events: GameEvent[];
  createdAt: number;
  lastActivity: number;
  /** Epoch ms a human was last seen (connected player/spectator or their action). */
  lastHumanSeenAt: number;
  /** Bot loop halted because no human has been present for IDLE_PAUSE_MS. */
  paused: boolean;
  botTimer: NodeJS.Timeout | null;
  botTradeMemory: BotTradeMemory;
  botOfferSeenId: number | null;
  botOfferSeenAt: number;
  auctionTimer: NodeJS.Timeout | null;
  /** Server-clock epoch ms when the current auction ends (sent to clients for the countdown). */
  auctionDeadlineAt: number | null;
  /** AFK turn-timer state for the current pending decision (null decision = not timing). */
  turnTimer: TurnTimerTracker;
  /** Fixed 60s open-trade-offer expiry (independent of the turn-timer setting). */
  tradeTimer: TurnTimerTracker;
  /** Player the turn timer auto-played for the latest applied action (null = manual/bot action). */
  lastAutoPlayerId: string | null;
  version: number;
}

interface SocketData {
  code?: string;
  playerId?: string;
  spectator?: boolean;
}

const rooms = new Map<string, Room>();
const takeoverTimers = new Map<string, NodeJS.Timeout>();
const createLimiter = new SlidingWindowLimiter(CREATE_RATE_LIMIT, RATE_WINDOW_MS);
const joinLimiter = new SlidingWindowLimiter(JOIN_RATE_LIMIT, RATE_WINDOW_MS);
/** Name-reclaim attempts: 3 per minute per socket (spec), keyed by socket id. */
const reclaimLimiter = new SlidingWindowLimiter(3, RATE_WINDOW_MS);
let playerSeq = 0;

const newToken = (): string => randomBytes(16).toString('hex');

/** Drop C0/C1 control characters (newlines and tabs included) instead of storing them. */
function stripControl(value: unknown): string {
  let out = '';
  for (const ch of String(value ?? '')) {
    const code = ch.charCodeAt(0);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) continue;
    out += ch;
  }
  return out;
}

function newCode(): string {
  return generateRoomCode((code) => rooms.has(code));
}

/** Fixed seat palette: colors are handed out in this order, never reused within a room. */
const SEAT_COLORS = ['#f2c14e', '#4ade80', '#60a5fa', '#f472b6', '#fb923c', '#a78bfa', '#2dd4bf', '#f87171'];
/** Display names mirroring SEAT_COLORS order (same list as src/data/colorNames.ts). */
const SEAT_COLOR_NAMES = ['gold', 'green', 'sky blue', 'pink', 'orange', 'purple', 'teal', 'red'];

function seatColorName(p: ServerPlayer): string {
  const i = SEAT_COLORS.indexOf(p.color.toLowerCase());
  return i >= 0 ? SEAT_COLOR_NAMES[i] : 'Custom';
}

/** First palette color not already used by a seat in this room (seat order). */
function nextColor(room: Room): string {
  const used = new Set(room.players.map((p) => p.color));
  return SEAT_COLORS.find((c) => !used.has(c)) ?? SEAT_COLORS[room.players.length % SEAT_COLORS.length];
}

/** Stable display color for a spectator, drawn from the named palette. */
function spectatorColor(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return SEAT_COLORS[hash % SEAT_COLORS.length];
}

/**
 * Resolve a requested tokenId to a unique one for this room.
 * 'auto' (the unchosen default), unknown ids, and duplicates resolve to the
 * first unused real token from DESI_TOKENS.
 */
function resolveTokenId(room: Room, requested: unknown): string {
  const used = new Set(room.players.map((p) => p.tokenId));
  const req = typeof requested === 'string' ? requested : '';
  if (req !== 'auto' && !used.has(req) && DESI_TOKENS.some((t) => t.id === req)) return req;
  return (
    DESI_TOKENS.find((t) => t.id !== 'auto' && !used.has(t.id))?.id ??
    DESI_TOKENS.find((t) => !used.has(t.id))?.id ??
    DESI_TOKENS[0].id
  );
}

/**
 * Token fields for an ack: the token actually assigned, and whether a real
 * (non-'auto') request had to be swapped because it was already taken.
 */
function tokenAckInfo(requested: unknown, assigned: string): { tokenId: string; tokenSwapped: boolean } {
  const req = typeof requested === 'string' ? requested : '';
  const requestedReal = req !== 'auto' && DESI_TOKENS.some((t) => t.id === req);
  return { tokenId: assigned, tokenSwapped: requestedReal && assigned !== req };
}

/** Safety net at game start: guarantee unique colors and tokenIds across seats. */
function normalizeLooks(room: Room): void {
  const seenColors = new Set<string>();
  const seenTokens = new Set<string>();
  for (const p of room.players) {
    if (!SEAT_COLORS.includes(p.color) || seenColors.has(p.color)) {
      p.color = SEAT_COLORS.find((c) => !seenColors.has(c)) ?? SEAT_COLORS[room.players.length % SEAT_COLORS.length];
    }
    seenColors.add(p.color);
    const badToken =
      p.tokenId === 'auto' || seenTokens.has(p.tokenId) || !DESI_TOKENS.some((t) => t.id === p.tokenId);
    if (badToken) {
      p.tokenId =
        DESI_TOKENS.find((t) => t.id !== 'auto' && !seenTokens.has(t.id))?.id ??
        DESI_TOKENS.find((t) => !seenTokens.has(t.id))?.id ??
        DESI_TOKENS[0].id;
    }
    seenTokens.add(p.tokenId);
  }
}

function lobbyOf(room: Room): LobbySnapshot {
  const now = Date.now();
  return {
    code: room.code,
    hostId: room.hostId,
    started: room.started,
    houseRules: room.houseRules,
    spectators: room.spectators.size,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      tokenId: p.tokenId,
      color: p.color,
      isBot: p.isBot,
      level: p.level,
      connected: p.connected,
      isHost: p.id === room.hostId,
      awaySecs: p.awayDeadline ? Math.max(0, Math.ceil((p.awayDeadline - now) / 1000)) : null,
      botCover: p.human && p.isBot,
    })),
  };
}

function snapshot(room: Room): RoomSnapshot {
  return {
    lobby: lobbyOf(room),
    state: room.state,
    events: room.events,
    chat: room.chat,
    version: room.version,
    turnDeadline: room.turnTimer.current(),
    turnTimerPaused: room.turnTimer.isPaused(),
    tradeDeadline: room.tradeTimer.current(),
    tradeTimerPaused: room.tradeTimer.isPaused(),
    auctionDeadline:
      room.auctionDeadlineAt !== null && room.state?.phase.kind === 'AUCTION'
        ? {
            playerId: room.state.auction?.highBidderId ?? room.state.players[room.state.currentIdx]?.id ?? '',
            phase: 'AUCTION',
            atMs: room.auctionDeadlineAt,
          }
        : null,
    serverNow: Date.now(),
    lastAutoPlayerId: room.lastAutoPlayerId,
  };
}

function broadcast(room: Room): void {
  room.lastActivity = Date.now();
  io.to(room.code).emit('room:snapshot', snapshot(room));
}

/** Server feed line in the chat history (reconnect / seat-take-back notices). Never carries secrets. */
function pushSystemChat(room: Room, text: string): void {
  const message: ChatMessage = {
    id: randomBytes(8).toString('hex'),
    at: Date.now(),
    senderId: 'server',
    name: '',
    color: '#9ca3af',
    role: 'system',
    text,
  };
  room.chat.push(message);
  if (room.chat.length > MAX_CHAT) room.chat.splice(0, room.chat.length - MAX_CHAT);
  io.to(room.code).emit('chat:message', message);
}

/** True when the seat's socket is present (connected flag alone can lag a silently dead socket). */
function seatSocketAlive(p: ServerPlayer): boolean {
  return p.connected && !!p.socketId && io.sockets.sockets.has(p.socketId);
}

/**
 * If the seat believes it is connected but its socket is gone, mark it away now
 * (starts the grace/bot-cover clock) so join/reclaim decisions see a stale seat.
 */
function markStaleSeatAway(room: Room, p: ServerPlayer): void {
  if (p.connected && (!p.socketId || !io.sockets.sockets.has(p.socketId))) {
    p.connected = false;
    p.socketId = null;
    if (!p.isBot) startAwayTimer(room, p);
  }
}

function clearAway(room: Room, p: ServerPlayer): void {
  const key = `${room.code}:${p.id}`;
  const timer = takeoverTimers.get(key);
  if (timer) {
    clearTimeout(timer);
    takeoverTimers.delete(key);
  }
  p.awayDeadline = null;
}

function cleanupRoom(room: Room): void {
  if (room.botTimer) clearTimeout(room.botTimer);
  if (room.auctionTimer) clearTimeout(room.auctionTimer);
  room.turnTimer.clear();
  room.tradeTimer.clear();
  for (const p of room.players) clearAway(room, p);
  room.chat = [];
  room.spectators.clear();
  rooms.delete(room.code);
}

/** A human is present: a connected non-bot player, or any spectator. */
function humanPresent(room: Room): boolean {
  return room.spectators.size > 0 || room.players.some((p) => p.connected && !p.isBot);
}

/** Halt the bot loop until a human shows up again. */
function pauseRoom(room: Room): void {
  if (room.paused) return;
  room.paused = true;
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = null;
  }
  if (room.auctionTimer) {
    clearTimeout(room.auctionTimer);
    room.auctionTimer = null;
  }
  room.auctionDeadlineAt = null;
  syncTurnTimer(room);
  console.log(`[idle] paused room ${room.code} after ${Math.round((Date.now() - room.lastHumanSeenAt) / 1000)}s idle`);
}

/** Restart a paused room: fresh snapshot out, bot loop re-armed (once). */
function resumeRoom(room: Room): void {
  if (!room.paused) return;
  const idleSecs = Math.round((Date.now() - room.lastHumanSeenAt) / 1000);
  room.paused = false;
  room.lastHumanSeenAt = Date.now();
  console.log(`[idle] resumed room ${room.code} after ${idleSecs}s idle`);
  syncTurnTimer(room);
  scheduleAuctionTimer(room);
  broadcast(room);
  scheduleBots(room);
}

/** Record human presence; waking a paused room is a side effect. */
function touchHuman(room: Room): void {
  if (room.paused) resumeRoom(room);
  room.lastHumanSeenAt = Date.now();
}

function reassignHost(room: Room): void {
  if (room.players.some((p) => p.id === room.hostId && p.connected)) return;
  const next =
    room.players.find((p) => p.connected && !p.isBot) ??
    room.players.find((p) => p.connected) ??
    room.players[0];
  if (next) room.hostId = next.id;
}

function syncBotFlags(room: Room): void {
  if (!room.state) return;
  for (const sp of room.players) {
    const gp = room.state.players.find((p) => p.id === sp.id);
    if (gp) gp.isBot = sp.isBot;
  }
}

/** Builds a room's tracker on the real clock/timers, expiring into handleTurnTimerExpire. */
function makeTurnTimer(room: Room): TurnTimerTracker {
  return new TurnTimerTracker(
    {
      clock: { now: () => Date.now() },
      scheduler: {
        setTimeout: (fn, ms) => setTimeout(fn, ms),
        clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
      },
      onExpire: (decision) => {
        try {
          handleTurnTimerExpire(room.code, decision);
        } catch (err) {
          console.error(`[room ${room.code}] turn timer error:`, err);
        }
      },
    },
    () => (room.state?.houseRules.turnTimerSec ?? room.houseRules.turnTimerSec) * 1000,
  );
}

/** A seat the turn timer may time: a human's seat not currently bot-covered. */
function isTimerSeat(room: Room, playerId: string): boolean {
  const p = room.players.find((x) => x.id === playerId);
  return !!p && p.human && !p.isBot;
}

/** Recompute the AFK deadline from current state (called after every state/presence change). */
function syncTurnTimer(room: Room): void {
  if (!room.state || !room.started) {
    room.turnTimer.sync(null, false);
    syncTradeTimer(room);
    return;
  }
  const decision = pendingTurnDecision(room.state, room.version, (id) => isTimerSeat(room, id));
  let paused = room.paused || !humanPresent(room);
  if (decision) {
    const sp = room.players.find((p) => p.id === decision.playerId);
    if (sp && !sp.connected) paused = true; // disconnected actor: grace/bot-cover flow owns this seat
  }
  room.turnTimer.sync(decision, paused);
  syncTradeTimer(room);
}

/** Builds a room's trade-offer expiry tracker (fixed 60s, injectable clock/scheduler like the turn timer). */
function makeTradeTimer(room: Room): TurnTimerTracker {
  return new TurnTimerTracker(
    {
      clock: { now: () => Date.now() },
      scheduler: {
        setTimeout: (fn, ms) => setTimeout(fn, ms),
        clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
      },
      onExpire: (decision) => {
        try {
          handleTradeTimerExpire(room.code, decision);
        } catch (err) {
          console.error(`[room ${room.code}] trade timer error:`, err);
        }
      },
    },
    () => TRADE_OFFER_EXPIRY_MS,
  );
}

/** Recompute the 60s trade expiry from current state (folded into syncTurnTimer's call sites). */
function syncTradeTimer(room: Room): void {
  if (!room.state || !room.started) {
    room.tradeTimer.sync(null, false);
    return;
  }
  const decision = pendingTradeExpiry(room.state, (id) => isTimerSeat(room, id));
  let paused = room.paused || !humanPresent(room);
  if (decision) {
    const sp = room.players.find((p) => p.id === decision.playerId);
    if (sp && !sp.connected) paused = true;
  }
  room.tradeTimer.sync(decision, paused);
}

/** Trade expiry: the offer id in the decision key must still be the open offer (stale timers are no-ops). */
function handleTradeTimerExpire(code: string, decision: PendingDecision): void {
  const room = rooms.get(code);
  if (!room || !room.state || room.paused) return;
  const current = pendingTradeExpiry(room.state, (id) => isTimerSeat(room, id));
  if (!current || current.key !== decision.key) return;
  const offerId = Number(decision.key.split('|').pop());
  if (!Number.isInteger(offerId)) return;
  const rejection = applyAction(room, { type: 'EXPIRE_TRADE', playerId: 'SERVER', offerId });
  if (rejection) console.error(`[room ${code}] trade expiry rejected:`, rejection);
}

/** Timer expiry: auto-play one safe Casual action for the AFK player, strike them, maybe convert. */
function handleTurnTimerExpire(code: string, decision: PendingDecision): void {
  const room = rooms.get(code);
  if (!room || !room.state || room.paused) return;
  const sp = room.players.find((p) => p.id === decision.playerId);
  if (!sp || sp.isBot || !sp.connected || !sp.human) return;
  // Race guard: a manual action applied after arming changes the version, so the
  // recomputed key differs and this stale expiry is ignored (first valid action wins).
  const current = pendingTurnDecision(room.state, room.version, (id) => isTimerSeat(room, id));
  if (!current || current.key !== decision.key) return;

  const action = autoPlayAction(room.state, sp.id, room.rng);
  if (!action) return;
  const { strikes, convert } = registerAutoPlayStrikes(sp.afkStrikes);
  sp.afkStrikes = strikes;
  const rejection = applyAction(room, action, { autoPlayerId: sp.id });
  if (rejection) {
    console.error(`[room ${room.code}] turn timer auto-play rejected for ${sp.id}:`, rejection);
    return;
  }
  if (convert && room.state.phase.kind !== 'GAME_OVER') {
    console.log(`[turn-timer] ${sp.name} hit ${AFK_MAX_STRIKES} AFK strikes in room ${code}; converting seat to bot cover`);
    coverWithBot(room, sp);
    sp.afkStrikes = 0;
  }
}

/** Returns null on success, or the structured rejection reason the client should see. */
function applyAction(room: Room, action: Action, opts?: { autoPlayerId?: string }): ActionRejection | null {
  if (!room.state || room.paused || !rooms.has(room.code)) {
    return actionRejection(action.type, 'Game is not ready right now');
  }
  const previousState = room.state;
  const result = reduce(previousState, action, room.rng);
  if (result.error) return actionRejection(action.type, result.error);
  noteBotTradeResolution(room.botTradeMemory, previousState, result.events);
  if (action.type === 'PROPOSE_TRADE') {
    recordBotTradeProposal(room.botTradeMemory, result.state, action.playerId);
  }
  room.state = result.state;
  room.events = result.events;
  room.version += 1;
  room.lastAutoPlayerId = opts?.autoPlayerId ?? null;
  syncBotFlags(room);
  broadcast(room);
  scheduleBots(room);
  scheduleAuctionTimer(room);
  syncTurnTimer(room);
  return null;
}

function scheduleAuctionTimer(room: Room): void {
  if (room.auctionTimer) {
    clearTimeout(room.auctionTimer);
    room.auctionTimer = null;
  }
  room.auctionDeadlineAt = null;
  if (!room.state || room.state.phase.kind !== 'AUCTION' || room.paused || !rooms.has(room.code)) return;
  const secs = room.state.houseRules.auctionTimerSec;
  if (secs <= 0) return;
  room.auctionDeadlineAt = Date.now() + secs * 1000;
  room.auctionTimer = setTimeout(() => {
    try {
      if (room.paused || !rooms.has(room.code)) return;
      if (room.state?.phase.kind === 'AUCTION') applyAction(room, { type: 'END_AUCTION', playerId: 'SERVER' });
    } catch (err) {
      console.error(`[room ${room.code}] auction timer error:`, err);
    }
  }, secs * 1000);
}

function scheduleBots(room: Room): void {
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = null;
  }
  if (!room.state || !room.started || room.paused || !rooms.has(room.code)) return;
  const botIds = new Set(room.players.filter((p) => p.isBot).map((p) => p.id));
  const levelOf = (id: PlayerId): BotLevel => room.players.find((p) => p.id === id)?.level ?? 'BALANCED';

  const openOffer = room.state.tradeOffer;
  if (!openOffer) {
    room.botOfferSeenId = null;
    room.botOfferSeenAt = 0;
  } else if (
    botIds.has(openOffer.fromId) &&
    !botIds.has(openOffer.toId) &&
    room.state.players[room.state.currentIdx]?.id === openOffer.fromId &&
    (room.state.phase.kind === 'AWAIT_ROLL' ||
      room.state.phase.kind === 'AWAIT_BUY' ||
      room.state.phase.kind === 'AWAIT_END')
  ) {
    // Bot proposer waits for the human recipient; the trade timer expires the
    // offer after TRADE_OFFER_EXPIRY_MS (no separate cancel timer here).
    if (room.botOfferSeenId !== openOffer.id) {
      room.botOfferSeenId = openOffer.id;
      room.botOfferSeenAt = Date.now();
    }
    return;
  }

  const action = nextBotAction(room.state, botIds, levelOf, room.rng, room.botTradeMemory);
  if (!action) return;
  room.botTimer = setTimeout(() => {
    try {
      if (room.paused || !rooms.has(room.code)) return;
      applyAction(room, action);
    } catch (err) {
      console.error(`[room ${room.code}] bot action error (${action.type}):`, err);
    }
  }, 1000);
}

function resetRoomToLobby(room: Room): string | null {
  if (room.players.length < 2) return 'Need at least 2 players';
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = null;
  }
  if (room.auctionTimer) {
    clearTimeout(room.auctionTimer);
    room.auctionTimer = null;
  }
  room.auctionDeadlineAt = null;
  room.turnTimer.clear();
  room.tradeTimer.clear();
  room.botTradeMemory = createBotTradeMemory();
  room.botOfferSeenId = null;
  room.botOfferSeenAt = 0;
  for (const p of room.players) {
    clearAway(room, p);
    p.afkStrikes = 0;
    if (p.human) {
      p.isBot = false;
      p.level = 'BALANCED';
    }
  }
  normalizeLooks(room);
  room.started = false;
  room.state = null;
  room.events = [];
  room.lastAutoPlayerId = null;
  room.version += 1;
  room.paused = false;
  room.lastHumanSeenAt = Date.now();
  for (const p of room.players) {
    if (p.human && !p.connected) startAwayTimer(room, p);
  }
  broadcast(room);
  return null;
}

function startGame(room: Room): string | null {
  if (room.players.length < 2) return 'Need at least 2 players';
  normalizeLooks(room);
  const { state, events } = createGame(
    {
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        tokenId: p.tokenId,
        color: p.color,
        isBot: p.isBot,
      })),
      houseRules: room.houseRules,
    },
    room.rng,
  );
  room.botTradeMemory = createBotTradeMemory();
  room.botOfferSeenId = null;
  room.botOfferSeenAt = 0;
  room.state = state;
  room.events = events;
  room.version += 1;
  room.started = true;
  broadcast(room);
  scheduleBots(room);
  syncTurnTimer(room);
  return null;
}

function nextPlayerId(prefix: string): string {
  playerSeq += 1;
  return `${prefix}-${playerSeq}`;
}

/** A bot plays for this human until they come back. */
function coverWithBot(room: Room, p: ServerPlayer): void {
  p.isBot = true;
  p.level = 'CASUAL';
  p.awayDeadline = null;
  syncBotFlags(room);
  reassignHost(room);
  broadcast(room);
  scheduleBots(room);
  syncTurnTimer(room);
}

/** After GRACE_MS without the player coming back: remove them from a lobby, or put a bot in their seat. */
function startAwayTimer(room: Room, p: ServerPlayer): void {
  const key = `${room.code}:${p.id}`;
  const old = takeoverTimers.get(key);
  if (old) clearTimeout(old);
  p.awayDeadline = Date.now() + GRACE_MS;
  const timer = setTimeout(() => {
    takeoverTimers.delete(key);
    try {
      if (!rooms.has(room.code) || p.connected) return;
      p.awayDeadline = null;
      if (!room.started) {
        room.players = room.players.filter((x) => x.id !== p.id);
        reassignHost(room);
        if (!room.players.some((x) => x.human)) cleanupRoom(room);
        else broadcast(room);
        return;
      }
      coverWithBot(room, p);
    } catch (err) {
      console.error(`[room ${room.code}] away timer error for ${p.id}:`, err);
    }
  }, GRACE_MS);
  takeoverTimers.set(key, timer);
}

/** Attach a (new) socket to a seat, kicking any stale socket that still holds it. */
function seatPlayer(room: Room, p: ServerPlayer, socketId: string): void {
  if (p.socketId && p.socketId !== socketId) {
    const old = io.sockets.sockets.get(p.socketId);
    if (old) {
      const od = old.data as SocketData;
      od.code = undefined;
      od.playerId = undefined;
      od.spectator = false;
      void old.leave(room.code);
      old.emit('room:kicked', {
        message: 'You joined this game from another tab or device.',
        clearSession: false,
      });
    }
  }
  clearAway(room, p);
  p.socketId = socketId;
  p.connected = true;
  p.afkStrikes = 0; // reclaiming the seat (rejoin/reconnect) clears AFK strikes
  if (p.isBot) {
    p.isBot = false;
    p.level = 'BALANCED';
  }
  touchHuman(room);
  syncTurnTimer(room);
}

const httpServer = createServer((req, res) => {
  if (req.url === '/health') {
    let players = 0;
    let spectators = 0;
    for (const room of rooms.values()) {
      players += room.players.length;
      spectators += room.spectators.size;
    }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, players, spectators }));
    return;
  }
  if (req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Desi Dhandha server OK');
    return;
  }
  res.writeHead(404);
  res.end();
});

const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: {
    origin: allowedOrigins,
    methods: ['GET', 'POST'],
  },
  // Notice dead sockets fast (defaults were 25s/20s): a lost seat frees up in
  // ~20s worst case instead of ~45s, and the grace clock starts promptly.
  pingInterval: 10_000,
  pingTimeout: 10_000,
});

io.on('connection', (socket) => {
  // Guarantee every event has an ack callback, even if the client didn't send one.
  socket.use((packet, next) => {
    if (typeof packet[packet.length - 1] !== 'function') packet.push(() => {});
    next();
  });

  const data = socket.data as SocketData;
  let lastReactionAt = 0;
  const chatTimes: number[] = [];

  const roomOf = (): Room | undefined => (data.code ? rooms.get(data.code) : undefined);
  const meOf = (room: Room): ServerPlayer | undefined => room.players.find((p) => p.id === data.playerId);

  const fail = (ack: (res: Ack) => void, error: string, code?: string) =>
    ack(code ? { ok: false, error, code } : { ok: false, error });

  socket.on('room:create', (payload: CreatePayload, ack) => {
    if (!createLimiter.check(socket.handshake.address || socket.id).allowed) {
      return fail(ack, RATE_LIMITED_MESSAGE, ERR_RATE_LIMITED);
    }
    const name = String(payload?.name ?? '').trim().slice(0, 20) || 'Player';
    const code = newCode();
    const room: Room = {
      code,
      hostId: '',
      players: [],
      kickedTokens: new Set(),
      spectators: new Map(),
      chat: [],
      started: false,
      houseRules: { ...DEFAULT_HOUSE_RULES },
      state: null,
      rng: createRng((Date.now() ^ Math.floor(Math.random() * 2 ** 31)) >>> 0),
      events: [],
      createdAt: Date.now(),
      lastActivity: Date.now(),
      lastHumanSeenAt: Date.now(),
      paused: false,
      botTimer: null,
      botTradeMemory: createBotTradeMemory(),
      botOfferSeenId: null,
      botOfferSeenAt: 0,
      auctionTimer: null,
      auctionDeadlineAt: null,
      turnTimer: null as unknown as TurnTimerTracker, // replaced immediately below
      tradeTimer: null as unknown as TurnTimerTracker, // replaced immediately below
      lastAutoPlayerId: null,
      version: 0,
    };
    const assignedTokenId = resolveTokenId(room, payload?.tokenId);
    const player: ServerPlayer = {
      id: nextPlayerId('p'),
      name,
      tokenId: assignedTokenId,
      color: nextColor(room),
      isBot: false,
      level: 'BALANCED',
      connected: true,
      socketId: socket.id,
      token: newToken(),
      human: true,
      awayDeadline: null,
      afkStrikes: 0,
    };
    room.turnTimer = makeTurnTimer(room);
    room.tradeTimer = makeTradeTimer(room);
    room.players.push(player);
    room.hostId = player.id;
    rooms.set(code, room);
    data.code = code;
    data.playerId = player.id;
    data.spectator = false;
    void socket.join(code);
    ack({ ok: true, code, playerId: player.id, token: player.token, ...tokenAckInfo(payload?.tokenId, assignedTokenId) });
    broadcast(room);
  });

  socket.on('room:join', (payload: JoinPayload, ack) => {
    if (!joinLimiter.check(socket.handshake.address || socket.id).allowed) {
      return fail(ack, RATE_LIMITED_MESSAGE, ERR_RATE_LIMITED);
    }
    const code = String(payload?.code ?? '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return fail(ack, ROOM_NOT_FOUND_ERROR, ERR_NOT_FOUND);

    const name = String(payload?.name ?? '').trim().slice(0, 20) || 'Player';
    const sameName = room.players.find((p) => p.human && p.name.toLowerCase() === name.toLowerCase());
    let promotedHost = false;

    if (sameName) {
      markStaleSeatAway(room, sameName);
      if (seatSocketAlive(sameName)) {
        return fail(ack, `${sameName.name} is already playing in this room.`, ERR_DUPLICATE_NAME_ACTIVE);
      }
      if (room.started) {
        // Disconnected seat in a started game: offer take-back instead of a hard reject.
        // The secret seat token is never included; room:reclaim rotates it on success.
        return ack({
          ok: false,
          code: ERR_RECLAIMABLE,
          error: `${sameName.name} is already in this room but disconnected.`,
          reclaim: { name: sameName.name, tokenId: sameName.tokenId, colorName: seatColorName(sameName) },
        });
      }
      // Lobby before start: a same-name join replaces the stale seat outright.
      promotedHost = room.hostId === sameName.id;
      clearAway(room, sameName);
      if (sameName.socketId) {
        const old = io.sockets.sockets.get(sameName.socketId);
        if (old) {
          const od = old.data as SocketData;
          od.code = undefined;
          od.playerId = undefined;
          od.spectator = false;
          void old.leave(code);
          old.emit('room:kicked', {
            message: 'You joined this game from another tab or device.',
            clearSession: false,
          });
        }
      }
      room.players = room.players.filter((x) => x.id !== sameName.id);
      reassignHost(room);
    }

    if (room.started) return fail(ack, 'Game already started. You can watch it as a spectator.');
    if (room.players.length >= 6) return fail(ack, 'Room is full');

    const assignedTokenId = resolveTokenId(room, payload?.tokenId);
    const player: ServerPlayer = {
      id: nextPlayerId('p'),
      name,
      tokenId: assignedTokenId,
      color: nextColor(room),
      isBot: false,
      level: 'BALANCED',
      connected: true,
      socketId: socket.id,
      token: newToken(),
      human: true,
      awayDeadline: null,
      afkStrikes: 0,
    };
    room.players.push(player);
    if (promotedHost || room.players.length === 1) room.hostId = player.id;
    touchHuman(room);
    data.code = code;
    data.playerId = player.id;
    data.spectator = false;
    void socket.join(code);
    ack({ ok: true, code, playerId: player.id, token: player.token, ...tokenAckInfo(payload?.tokenId, assignedTokenId) });
    broadcast(room);
  });

  socket.on('room:rejoin', (payload: RejoinPayload, ack) => {
    const code = String(payload?.code ?? '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return fail(ack, ROOM_NOT_FOUND_ERROR, ERR_NOT_FOUND);
    const player = room.players.find((p) => p.human && p.id === payload?.playerId);
    if (!player) return fail(ack, 'Could not rejoin this room.', ERR_BAD_TOKEN);
    if (!payload?.token || player.token !== payload.token) {
      // A token the host removed from this room is reported distinctly (still no details leaked).
      if (payload?.token && room.kickedTokens.has(payload.token)) {
        return fail(ack, 'You were removed from this room.', ERR_KICKED);
      }
      return fail(ack, 'Could not rejoin this room.', ERR_BAD_TOKEN);
    }

    // Valid token: ALWAYS take over, even if the old socket still looks connected.
    // seatPlayer detaches the old socket, so its later disconnect cannot mark the
    // seat away (disconnect handler checks socketId). Same-socket repeats are no-ops.
    const wasAway = !player.connected || (player.human && player.isBot);
    seatPlayer(room, player, socket.id);
    data.code = code;
    data.playerId = player.id;
    data.spectator = false;
    void socket.join(code);
    syncBotFlags(room);
    ack({ ok: true, code, playerId: player.id, token: player.token, tokenId: player.tokenId, tokenSwapped: false });
    if (wasAway) pushSystemChat(room, `${player.name} reconnected`);
    broadcast(room);
    socket.emit('room:snapshot', snapshot(room));
    scheduleBots(room);
  });

  socket.on('room:reclaim', (payload: ReclaimPayload, ack) => {
    if (!reclaimLimiter.check(socket.id).allowed) {
      return fail(ack, RATE_LIMITED_MESSAGE, ERR_RATE_LIMITED);
    }
    const code = String(payload?.code ?? '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return fail(ack, ROOM_NOT_FOUND_ERROR, ERR_NOT_FOUND);
    const name = String(payload?.name ?? '').trim().slice(0, 20) || 'Player';
    const seat = room.players.find((p) => p.human && p.name.toLowerCase() === name.toLowerCase());
    if (!seat) return fail(ack, 'That seat is not available to reclaim.', ERR_NOT_FOUND);
    markStaleSeatAway(room, seat);
    if (seatSocketAlive(seat)) {
      return fail(ack, `${seat.name} is already playing in this room.`, ERR_DUPLICATE_NAME_ACTIVE);
    }
    // Trade-off (accepted): knowing the room code + exact name lets anyone take a
    // DISCONNECTED seat. Limited to disconnected seats, rate-limited, and the old
    // token is rotated out. Host-approve would need a pending-request round-trip.
    seat.token = newToken();
    seatPlayer(room, seat, socket.id);
    data.code = code;
    data.playerId = seat.id;
    data.spectator = false;
    void socket.join(code);
    syncBotFlags(room);
    ack({ ok: true, code, playerId: seat.id, token: seat.token, tokenId: seat.tokenId, tokenSwapped: false });
    pushSystemChat(room, `${seat.name} took back their seat`);
    broadcast(room);
    socket.emit('room:snapshot', snapshot(room));
    scheduleBots(room);
  });

  socket.on('room:spectate', (payload: SpectatePayload, ack) => {
    const code = String(payload?.code ?? '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return fail(ack, ROOM_NOT_FOUND_ERROR, ERR_NOT_FOUND);
    if (room.spectators.size >= MAX_SPECTATORS && !room.spectators.has(socket.id)) {
      return fail(ack, 'Too many spectators in this room');
    }
    const name = stripControl(payload?.name).trim().slice(0, 20) || 'Spectator';
    data.code = code;
    data.playerId = undefined;
    data.spectator = true;
    room.spectators.set(socket.id, { name, color: spectatorColor(name) });
    touchHuman(room);
    void socket.join(code);
    ack({ ok: true, code, spectator: true });
    broadcast(room);
    socket.emit('room:snapshot', snapshot(room));
  });

  socket.on('lobby:addBot', (payload: AddBotPayload, ack) => {
    const room = roomOf();
    const me = room ? meOf(room) : undefined;
    if (!room || !me) return fail(ack, 'Not in a room');
    if (room.hostId !== me.id) return fail(ack, 'Only the host can add bots');
    if (room.started) return fail(ack, 'Game already started');
    if (room.players.length >= 6) return fail(ack, 'Room is full');
    room.players.push({
      id: nextPlayerId('bot'),
      name: String(payload?.name ?? `Bot ${room.players.length}`).slice(0, 20),
      tokenId: resolveTokenId(room, payload?.tokenId),
      color: nextColor(room),
      isBot: true,
      level: (payload?.level ?? 'BALANCED') as BotLevel,
      connected: true,
      socketId: null,
      token: newToken(),
      human: false,
      awayDeadline: null,
      afkStrikes: 0,
    });
    ack({ ok: true });
    broadcast(room);
  });

  socket.on('lobby:setToken', (payload: SetTokenPayload, ack) => {
    const room = roomOf();
    const me = room ? meOf(room) : undefined;
    if (!room || !me) return fail(ack, 'Not in a room');
    if (room.started) return fail(ack, 'Game already started');
    const requested = typeof payload?.tokenId === 'string' ? payload.tokenId : '';
    if (requested === 'auto' || !DESI_TOKENS.some((t) => t.id === requested)) return fail(ack, 'Unknown token');
    const takenBy = room.players.find((p) => p.id !== me.id && p.tokenId === requested);
    if (takenBy) return fail(ack, `That token is taken by ${takenBy.name}`);
    me.tokenId = requested;
    touchHuman(room);
    ack({ ok: true, tokenId: me.tokenId, tokenSwapped: false });
    broadcast(room);
  });

  socket.on('lobby:removePlayer', (payload: { playerId: string }, ack) => {
    const room = roomOf();
    const me = room ? meOf(room) : undefined;
    if (!room || !me) return fail(ack, 'Not in a room');
    if (room.hostId !== me.id) return fail(ack, 'Only the host can remove players');
    if (room.started) return fail(ack, 'Game already started');
    if (payload.playerId === room.hostId) return fail(ack, 'The host cannot remove themselves');
    const removed = room.players.find((p) => p.id === payload.playerId);
    if (removed) {
      room.kickedTokens.add(removed.token);
      clearAway(room, removed);
      if (removed.socketId) {
        const s = io.sockets.sockets.get(removed.socketId);
        if (s) {
          const sd = s.data as SocketData;
          sd.code = undefined;
          sd.playerId = undefined;
          void s.leave(room.code);
          s.emit('room:kicked', { message: 'You were removed from the room by the host.', clearSession: true });
        }
      }
    }
    room.players = room.players.filter((p) => p.id !== payload.playerId);
    ack({ ok: true });
    broadcast(room);
  });

  socket.on('lobby:rules', (payload: Partial<HouseRules>, ack) => {
    const room = roomOf();
    const me = room ? meOf(room) : undefined;
    if (!room || !me) return fail(ack, 'Not in a room');
    if (room.hostId !== me.id) return fail(ack, 'Only the host can change rules');
    if (room.started) return fail(ack, 'Game already started');
    const parsed = validateHouseRulesPatch(payload);
    if (!parsed.ok) return fail(ack, parsed.error);
    room.houseRules = { ...room.houseRules, ...parsed.value };
    if (room.houseRules.gameMode === 'quick') {
      room.houseRules.requireFullSetForBuilding = false;
      room.houseRules.evenBuilding = false;
    }
    ack({ ok: true });
    broadcast(room);
  });

  socket.on('room:start', (_payload, ack) => {
    const room = roomOf();
    const me = room ? meOf(room) : undefined;
    if (!room || !me) return fail(ack, 'Not in a room');
    if (room.hostId !== me.id) return fail(ack, 'Only the host can start');
    if (room.started) return fail(ack, 'Already started');
    touchHuman(room);
    const err = startGame(room);
    if (err) return fail(ack, err);
    ack({ ok: true });
  });

  socket.on('room:rematch', (_payload, ack) => {
    const room = roomOf();
    const me = room ? meOf(room) : undefined;
    if (!room || !me) return fail(ack, 'Not in a room');
    if (room.hostId !== me.id) return fail(ack, 'Only the host can rematch');
    if (!room.started || !room.state || room.state.phase.kind !== 'GAME_OVER') {
      return fail(ack, 'Game is not over');
    }
    touchHuman(room);
    const err = resetRoomToLobby(room);
    if (err) return fail(ack, err);
    ack({ ok: true });
  });

  socket.on('action', (action: Action) => {
    const room = roomOf();
    try {
      if (data.spectator) {
        socket.emit('room:error', 'Spectators cannot play.');
        return;
      }
      const me = room ? meOf(room) : undefined;
      if (!room || !me || !room.state) {
        socket.emit('room:error', 'Game is not ready right now.');
        return;
      }
      if (action.type === 'END_AUCTION' || action.type === 'EXPIRE_TRADE') return; // server-owned
      if (action.playerId !== me.id) return; // no impersonation
      if (me.isBot) {
        // Seat converted to AFK bot cover: manual play resumes only via seat reclaim (rejoin).
        socket.emit('room:error', 'Your seat is being auto-played (AFK timer). Rejoin to take it back.');
        return;
      }
      touchHuman(room);
      const rejection = applyAction(room, action);
      if (rejection) {
        socket.emit('room:error', formatActionRejection(rejection));
      } else {
        me.afkStrikes = registerManualActionStrikes();
      }
    } catch (err) {
      console.error(`[room ${room?.code ?? data.code ?? 'unknown'}] action handler error (${action?.type ?? 'unknown'}):`, err);
      socket.emit('room:error', 'Server error while processing action');
    }
  });

  socket.on('reaction', (payload: { emoji: string }) => {
    const room = roomOf();
    if (!room) return;
    const me = meOf(room);
    if (!me && !data.spectator) return;
    const now = Date.now();
    if (now - lastReactionAt < 800) return;
    lastReactionAt = now;
    const emoji = String(payload?.emoji ?? '').slice(0, 4);
    if (emoji) {
      touchHuman(room);
      io.to(room.code).emit('reaction', { playerId: me?.id ?? 'spectator', emoji });
    }
  });

  socket.on('chat:send', (payload: ChatSendPayload, ack) => {
    const room = roomOf();
    if (!room) return fail(ack, 'Not in a room');
    const me = meOf(room);
    const spectator = me ? undefined : room.spectators.get(socket.id);
    if (!me && !spectator) return fail(ack, 'Not in a room');

    const text = stripControl(payload?.text).trim();
    if (!text) return fail(ack, 'Message cannot be empty');
    if (text.length > CHAT_MAX_LENGTH) return fail(ack, `Message is too long (${CHAT_MAX_LENGTH} characters max)`);

    const now = Date.now();
    while (chatTimes.length > 0 && now - chatTimes[0] >= CHAT_WINDOW_MS) chatTimes.shift();
    if (chatTimes.length >= CHAT_MAX_PER_WINDOW) {
      return fail(ack, "You're sending messages too fast");
    }
    chatTimes.push(now);

    const message: ChatMessage = {
      id: randomBytes(8).toString('hex'),
      at: now,
      // Never trust a client-sent name/color: identity comes from the server's own records.
      senderId: me?.id ?? socket.id,
      name: me?.name ?? spectator!.name,
      color: me?.color ?? spectator!.color,
      role: me ? 'player' : 'spectator',
      text,
    };
    room.chat.push(message);
    if (room.chat.length > MAX_CHAT) room.chat.splice(0, room.chat.length - MAX_CHAT);
    touchHuman(room);
    io.to(room.code).emit('chat:message', message);
    ack({ ok: true });
  });

  socket.on('room:leave', () => {
    const room = roomOf();
    const me = room ? meOf(room) : undefined;
    const wasSpectator = !!data.spectator;
    data.code = undefined;
    data.playerId = undefined;
    data.spectator = false;
    if (!room) return;
    void socket.leave(room.code);

    if (wasSpectator) {
      room.spectators.delete(socket.id);
      syncTurnTimer(room);
      broadcast(room);
      return;
    }
    if (!me) return;

    clearAway(room, me);
    me.connected = false;
    me.socketId = null;
    if (!room.started) {
      room.players = room.players.filter((p) => p.id !== me.id);
      reassignHost(room);
      if (!room.players.some((p) => p.human)) cleanupRoom(room);
      else broadcast(room);
      return;
    }
    // Leaving mid-game on purpose: a bot covers right away (the player can still rejoin by name).
    coverWithBot(room, me);
  });

  socket.on('disconnect', () => {
    const room = roomOf();
    if (!room) return;

    if (data.spectator) {
      room.spectators.delete(socket.id);
      syncTurnTimer(room);
      broadcast(room);
      return;
    }

    const me = meOf(room);
    // If the seat already moved to a newer socket (refresh / other tab), do nothing.
    if (!me || me.socketId !== socket.id) return;

    me.connected = false;
    me.socketId = null;
    startAwayTimer(room, me);
    syncTurnTimer(room); // freeze the AFK timer while this seat is disconnected
    broadcast(room);
  });
});

// Single idle scan: pause bot-only rooms after IDLE_PAUSE_MS, delete after IDLE_DELETE_MS.
const idleTimer = setInterval(() => {
  const now = Date.now();
  createLimiter.prune(now);
  joinLimiter.prune(now);
  reclaimLimiter.prune(now);
  for (const room of [...rooms.values()]) {
    try {
      if (humanPresent(room)) {
        if (room.paused) resumeRoom(room);
        room.lastHumanSeenAt = now;
        continue;
      }
      const idleMs = now - room.lastHumanSeenAt;
      if (idleMs >= IDLE_DELETE_MS) {
        console.log(`[idle] deleted room ${room.code} after ${Math.round(idleMs / 1000)}s idle`);
        cleanupRoom(room);
        continue;
      }
      if (idleMs >= IDLE_PAUSE_MS && room.started && !room.paused) pauseRoom(room);
    } catch (err) {
      console.error(`[room ${room.code}] idle scan error:`, err);
    }
  }
}, IDLE_SCAN_MS);

function shutdown(): void {
  clearInterval(idleTimer);
  for (const room of [...rooms.values()]) cleanupRoom(room);
  httpServer.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`Desi Dhandha server listening on :${PORT}`);
});