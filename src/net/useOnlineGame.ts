import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { Action, GameEvent, GameState, HouseRules } from '../engine/types.ts';
import { migrateGameState } from '../engine/standings.ts';
import type { BotLevel } from '../engine/bots/chooseAction.ts';
import type { FeedEntry } from '../ui/eventText.ts';
import type { TurnTimerView } from '../ui/turnTimer.ts';
import { describeEvent } from '../ui/eventText.ts';
import { canSendReaction, playSoundCue } from '../utils/soundEffects.ts';
import { trackEvent } from '../utils/analytics.ts';
import { DESI_TOKENS } from '../data/boardData.ts';
import type { Ack, ChatMessage, LobbySnapshot, RoomSnapshot } from './protocol.ts';
import { ERR_NOT_FOUND, ERR_RATE_LIMITED, ERR_RECLAIMABLE, ROOM_NOT_FOUND_ERROR } from './protocol.ts';
import { socket } from './socket.ts';
import {
  browserSessionStorage,
  clearStoredSession,
  decideOnWake,
  heartbeatExpired,
  loadStoredSession,
  retryDelayMs,
  saveStoredSession,
  shouldClearSessionForError,
  shouldStopRetrying,
} from './sessionStore.ts';
import type { StoredSession } from './sessionStore.ts';
import { initialReclaimState, reclaimReducer } from './reclaim.ts';

const MAX_FEED = 80;
const MAX_CHAT = 50;
const MUTED_KEY = 'dd-muted';

function loadMutedSenders(): Set<string> {
  try {
    const raw = localStorage.getItem(MUTED_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is string => typeof id === 'string'));
  } catch {
    return new Set();
  }
}

/** Merge two chat lists by id, newest last, capped like the server history. */
function mergeChat(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const message of current) byId.set(message.id, message);
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.at - b.at).slice(-MAX_CHAT);
}

/** Saved online session (v2 shape incl. savedAt). Exported for compat; see sessionStore.ts. */
export type SavedSession = StoredSession;
type SessionData = Omit<StoredSession, 'savedAt'>;

export const readSession = (): StoredSession | null =>
  loadStoredSession(browserSessionStorage(), Date.now());

export const loadSession = (): boolean => readSession() !== null;

export interface Reaction {
  id: number;
  playerId: string;
  emoji: string;
}

function emitAck<T>(event: string, payload: T, timeoutMs = 0): Promise<Ack> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: number | undefined;
    const done = (res: Ack) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      resolve(res);
    };
    if (timeoutMs > 0) {
      timer = window.setTimeout(() => done({ ok: false, error: 'Request timed out' }), timeoutMs);
    }
    (socket as unknown as { emit: (e: string, p: T, cb: (res: Ack) => void) => void }).emit(event, payload, done);
  });
}

const REJOIN_TIMEOUT_MS = 10_000;

export function useOnlineGame() {
  const [connected, setConnected] = useState(socket.connected);
  const [lobby, setLobby] = useState<LobbySnapshot | null>(null);
  const [state, setState] = useState<GameState | null>(null);
  const [feed, setFeed] = useState<FeedEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [role, setRole] = useState<'player' | 'spectator' | null>(null);
  const [tokenNotice, setTokenNotice] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<boolean>(() => readSession() !== null);
  const [roomUnavailable, setRoomUnavailable] = useState(false);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [unreadChat, setUnreadChat] = useState(0);
  const [mutedSenders, setMutedSenders] = useState<Set<string>>(loadMutedSenders);
  const [chatRateLimited, setChatRateLimited] = useState(false);
  const [eventBatch, setEventBatch] = useState<{ events: GameEvent[]; batchId: number }>({ events: [], batchId: 0 });
  const [turnTimerView, setTurnTimerView] = useState<TurnTimerView | null>(null);
  const [auctionTimerView, setAuctionTimerView] = useState<TurnTimerView | null>(null);
  const eventBatchIdRef = useRef(0);
  const versionRef = useRef(-1);
  const feedIdRef = useRef(0);
  const sessionRef = useRef<StoredSession | null>(readSession());
  const [savedSession, setSavedSession] = useState<StoredSession | null>(sessionRef.current);
  const [reconnecting, setReconnecting] = useState(false);
  const [backNotice, setBackNotice] = useState<string | null>(null);
  const [reclaimState, dispatchReclaim] = useReducer(reclaimReducer, initialReclaimState);
  const retryTimerRef = useRef<number | null>(null);
  const retryAttemptRef = useRef(0);
  const retryStartedAtRef = useRef(0);
  const rejoinGenRef = useRef(0);
  const rejoinInFlightRef = useRef(false);
  const hadDisconnectRef = useRef(false);
  const lastMessageAtRef = useRef(Date.now());
  const suppressSoundsRef = useRef(sessionRef.current !== null);
  const lobbyRef = useRef<LobbySnapshot | null>(null);
  const chatVisibleRef = useRef(false);
  const selfChatIdRef = useRef<string | null>(null);
  const chatRateTimer = useRef<number | null>(null);

  useEffect(() => {
    selfChatIdRef.current = playerId ?? (role === 'spectator' ? socket.id ?? null : null);
  }, [playerId, role]);

  useEffect(() => {
    try {
      localStorage.setItem(MUTED_KEY, JSON.stringify([...mutedSenders]));
    } catch {
      /* storage unavailable */
    }
  }, [mutedSenders]);

  useEffect(
    () => () => {
      if (chatRateTimer.current !== null) window.clearTimeout(chatRateTimer.current);
    },
    [],
  );

  const resetFeed = useCallback(() => {
    versionRef.current = -1;
    feedIdRef.current = 0;
    setFeed([]);
  }, []);

  const resetChat = useCallback(() => {
    setChat([]);
    setUnreadChat(0);
    chatVisibleRef.current = false;
  }, []);

  const persist = useCallback((s: SessionData) => {
    const stamped = saveStoredSession(browserSessionStorage(), { ...s, savedAt: 0 }, Date.now());
    sessionRef.current = stamped;
    setSavedSession(stamped);
  }, []);

  const clearPersisted = useCallback(() => {
    sessionRef.current = null;
    clearStoredSession(browserSessionStorage());
    setSavedSession(null);
  }, []);

  const cancelRetries = useCallback(() => {
    rejoinGenRef.current += 1;
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  // Re-attach to the room after a (re)connect: new socket ids are in no rooms,
  // so we must re-send join (with the seat token) or spectate. The session is
  // cleared ONLY on definitive answers (BAD_TOKEN / NOT_FOUND / KICKED); any
  // transient failure retries with backoff and keeps the session saved.
  const startRejoin = useCallback(
    (sess: StoredSession) => {
      if (rejoinInFlightRef.current) return;
      cancelRetries();
      if (!retryStartedAtRef.current || shouldStopRetrying(retryStartedAtRef.current, Date.now())) {
        retryStartedAtRef.current = Date.now();
        retryAttemptRef.current = 0;
      }
      const gen = ++rejoinGenRef.current;
      const alive = () => rejoinGenRef.current === gen;

      const attempt = async (): Promise<'ok' | 'clear' | 'transient'> => {
        let res: Ack;
        if (sess.role === 'player' && sess.playerId && sess.token) {
          res = await emitAck('room:rejoin', { code: sess.code, playerId: sess.playerId, token: sess.token }, REJOIN_TIMEOUT_MS);
          if (res.ok) {
            setPlayerId(res.playerId ?? sess.playerId);
            setRole('player');
            setRestoring(false);
            persist({
              ...sess,
              tokenId: res.tokenId ?? sess.tokenId,
              playerId: res.playerId ?? sess.playerId,
              token: res.token ?? sess.token,
            });
            if (hadDisconnectRef.current) {
              hadDisconnectRef.current = false;
              setBackNotice('Back in the game.');
            }
            return 'ok';
          }
        } else if (sess.role === 'spectator') {
          res = await emitAck('room:spectate', { code: sess.code, name: sess.name }, REJOIN_TIMEOUT_MS);
          if (res.ok) {
            setRole('spectator');
            setRestoring(false);
            if (hadDisconnectRef.current) {
              hadDisconnectRef.current = false;
              setBackNotice('Back in the game.');
            }
            return 'ok';
          }
        } else {
          return 'transient';
        }
        const notFound = res.code === ERR_NOT_FOUND || res.error === ROOM_NOT_FOUND_ERROR;
        if (shouldClearSessionForError(res.code) || notFound) {
          clearPersisted();
          if (notFound) {
            // The server restarted or the room was cleaned up: never leave a stale
            // board on screen with no way back. Clear it and offer a fresh start.
            lobbyRef.current = null;
            setLobby(null);
            setState(null);
            setRole(null);
            setPlayerId(null);
            resetFeed();
            setRoomUnavailable(true);
          }
          return 'clear';
        }
        return 'transient';
      };

      const run = async (): Promise<void> => {
        rejoinInFlightRef.current = true;
        try {
          const outcome = await attempt();
          if (!alive()) return;
          if (outcome === 'ok') {
            setReconnecting(false);
            return;
          }
          if (outcome === 'clear') {
            setReconnecting(false);
            setRestoring(false);
            return;
          }
          hadDisconnectRef.current = true;
          setRestoring(true);
          setReconnecting(true);
          if (shouldStopRetrying(retryStartedAtRef.current, Date.now())) {
            setReconnecting(false);
            setRestoring(false);
          } else {
            const delay = retryDelayMs(retryAttemptRef.current);
            retryAttemptRef.current += 1;
            retryTimerRef.current = window.setTimeout(() => {
              if (alive()) void run();
            }, delay);
          }
        } finally {
          rejoinInFlightRef.current = false;
        }
      };
      void run();
    },
    [cancelRetries, clearPersisted, persist, resetFeed],
  );

  const retryNow = useCallback(() => {
    const sess = sessionRef.current ?? readSession();
    if (!sess) return;
    sessionRef.current = sess;
    setSavedSession(sess);
    if (!socket.connected) {
      socket.connect();
      return;
    }
    retryAttemptRef.current = 0;
    startRejoin(sess);
  }, [startRejoin]);

  const resumeSavedSession = useCallback(() => {
    setRoomUnavailable(false);
    setError(null);
    retryNow();
  }, [retryNow]);

  const forgetSavedSession = useCallback(() => {
    cancelRetries();
    clearPersisted();
    setRestoring(false);
    setReconnecting(false);
    setBackNotice(null);
  }, [cancelRetries, clearPersisted]);

  const noteTokenSwap = useCallback((res: Ack) => {
    if (res.tokenSwapped && res.tokenId) {
      const tok = DESI_TOKENS.find((t) => t.id === res.tokenId);
      setTokenNotice(`Your token was taken, you're ${tok ? `${tok.emoji} ${tok.name}` : res.tokenId} instead.`);
    } else {
      setTokenNotice(null);
    }
  }, []);

  useEffect(() => {
    const onConnect = () => {
      setConnected(true);
      lastMessageAtRef.current = Date.now();
      const sess = sessionRef.current ?? readSession();
      if (!sess) return;
      sessionRef.current = sess;
      setSavedSession(sess);
      setRestoring(true);
      startRejoin(sess);
    };
    const onDisconnect = () => {
      setConnected(false);
      hadDisconnectRef.current = true;
    };
    const onSnapshot = (snap: RoomSnapshot) => {
      lastMessageAtRef.current = Date.now();
      setTurnTimerView(
        snap.turnDeadline
          ? {
              deadline: snap.turnDeadline,
              serverNow: snap.serverNow ?? 0,
              receivedAt: Date.now(),
              paused: snap.turnTimerPaused ?? false,
            }
          : null,
      );
      setAuctionTimerView(
        snap.auctionDeadline
          ? {
              deadline: snap.auctionDeadline,
              serverNow: snap.serverNow ?? 0,
              receivedAt: Date.now(),
              paused: false,
            }
          : null,
      );
      setLobby(snap.lobby);
      lobbyRef.current = snap.lobby;
      const nextState = snap.state ? migrateGameState(snap.state) : null;
      setState(nextState);
      setRestoring(false);
      if (snap.chat) setChat((old) => mergeChat(old, snap.chat));
      if (!nextState) {
        if (snap.version !== versionRef.current) {
          versionRef.current = snap.version;
          feedIdRef.current = 0;
          setFeed([]);
          setEventBatch({ events: [], batchId: ++eventBatchIdRef.current });
        }
      } else if (snap.version !== versionRef.current) {
        versionRef.current = snap.version;
        // First snapshot after a restore must not replay stale sound cues.
        const allowCue = !suppressSoundsRef.current;
        suppressSoundsRef.current = false;
        const entries: FeedEntry[] = [];
        for (const event of snap.events as GameEvent[]) {
          const entry = describeEvent(event, nextState, feedIdRef.current++);
          if (entry) entries.push(entry);
          if (allowCue && event.type === 'CARD_DRAWN' && event.soundCue) playSoundCue(event.soundCue);
        }
        if (snap.lastAutoPlayerId) {
          if (entries.length > 0) {
            for (const entry of entries) entry.autoPlayed = true;
          } else {
            const autoName = nextState.players.find((pl) => pl.id === snap.lastAutoPlayerId)?.name ?? 'Player';
            entries.push({
              id: feedIdRef.current++,
              text: `Auto-played for ${autoName} (timer).`,
              tone: 'neutral',
              autoPlayed: true,
            });
          }
        }
        setFeed((old) => [...old, ...entries].slice(-MAX_FEED));
        setEventBatch({ events: snap.events as GameEvent[], batchId: ++eventBatchIdRef.current });
      }
    };
    const onError = (msg: string) => {
      lastMessageAtRef.current = Date.now();
      setError(msg);
    };
    const onChatMessage = (message: ChatMessage) => {
      lastMessageAtRef.current = Date.now();
      setChat((old) => mergeChat(old, [message]));
      if (message.role !== 'system' && message.senderId !== selfChatIdRef.current && !chatVisibleRef.current) {
        setUnreadChat((n) => n + 1);
      }
    };
    const onReaction = (payload: { playerId: string; emoji: string }) => {
      const id = Date.now() + Math.random();
      setReactions((old) => [...old, { id, ...payload }].slice(-8));
      window.setTimeout(() => setReactions((old) => old.filter((r) => r.id !== id)), 1500);
    };
    const onKicked = (payload: { clearSession: boolean }) => {
      lastMessageAtRef.current = Date.now();
      if (!payload.clearSession) return;
      cancelRetries();
      clearPersisted();
      setRestoring(false);
      setReconnecting(false);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('room:snapshot', onSnapshot);
    socket.on('room:error', onError);
    socket.on('chat:message', onChatMessage);
    socket.on('reaction', onReaction);
    socket.on('room:kicked', onKicked);
    if (!socket.connected) socket.connect();
    setConnected(socket.connected);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('room:snapshot', onSnapshot);
      socket.off('room:error', onError);
      socket.off('chat:message', onChatMessage);
      socket.off('reaction', onReaction);
      socket.off('room:kicked', onKicked);
    };
  }, [startRejoin, cancelRetries, clearPersisted]);

  // Force reconnect when the page returns (mobile browsers freeze timers and
  // sockets while backgrounded, so socket.io may never notice the drop), plus
  // a heartbeat: a visible page silent for 30s+ assumes a dead socket.
  useEffect(() => {
    const wake = () => {
      const sess = sessionRef.current;
      const decision = decideOnWake({ connected: socket.connected, hasSession: !!sess });
      if (decision === 'connect') {
        socket.connect();
      } else if (decision === 'resync' && sess) {
        startRejoin(sess);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') wake();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', wake);
    window.addEventListener('pageshow', wake);
    const heartbeat = window.setInterval(() => {
      const silent = heartbeatExpired({
        now: Date.now(),
        lastMessageAt: lastMessageAtRef.current,
        visible: document.visibilityState === 'visible',
      });
      if (silent && (sessionRef.current || lobbyRef.current)) {
        socket.disconnect();
        socket.connect();
      }
    }, 5000);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', wake);
      window.removeEventListener('pageshow', wake);
      window.clearInterval(heartbeat);
    };
  }, [startRejoin]);

  useEffect(() => () => cancelRetries(), [cancelRetries]);

  const createRoom = useCallback(async (name: string, tokenId: string, color: string) => {
    setRoomUnavailable(false);
    const res = await emitAck('room:create', { name, tokenId, color });
    noteTokenSwap(res);
    if (res.ok && res.playerId) {
      setPlayerId(res.playerId);
      setRole('player');
      persist({
        code: res.code ?? '',
        name,
        role: 'player',
        tokenId: res.tokenId ?? tokenId,
        color,
        playerId: res.playerId,
        token: res.token,
      });
      resetFeed();
      trackEvent('online_room_created');
    }
    if (!res.ok) setError(res.error ?? 'Could not create room');
    return res;
  }, [noteTokenSwap, persist, resetFeed]);

  const joinRoom = useCallback(async (code: string, name: string, tokenId: string, color: string, via: 'code' | 'link' = 'code') => {
    setRoomUnavailable(false);
    const res = await emitAck('room:join', { code, name, tokenId, color });
    noteTokenSwap(res);
    if (res.ok && res.playerId) {
      setPlayerId(res.playerId);
      setRole('player');
      persist({
        code: res.code ?? code,
        name,
        role: 'player',
        tokenId: res.tokenId ?? tokenId,
        color,
        playerId: res.playerId,
        token: res.token,
      });
      resetFeed();
      trackEvent('online_room_joined', { via });
    }
    if (!res.ok) {
      if (res.code === ERR_RECLAIMABLE && res.reclaim) {
        dispatchReclaim({ type: 'OFFER', code, info: res.reclaim });
        setError(null);
      } else if (res.code === ERR_NOT_FOUND || res.error === ROOM_NOT_FOUND_ERROR) {
        setError(null);
        setRoomUnavailable(true);
      } else {
        setError(res.error ?? 'Could not join room');
      }
    }
    return res;
  }, [noteTokenSwap, persist, resetFeed]);

  /** Take back a disconnected seat by name (server rotates the seat token). */
  const takeBackSeat = useCallback(async () => {
    if (reclaimState.kind !== 'offered' && reclaimState.kind !== 'failed') return;
    const { code, info } = reclaimState;
    dispatchReclaim({ type: 'TAKE' });
    const res = await emitAck('room:reclaim', { code, name: info.name }, REJOIN_TIMEOUT_MS);
    if (res.ok && res.playerId) {
      dispatchReclaim({ type: 'SUCCESS' });
      setPlayerId(res.playerId);
      setRole('player');
      setRestoring(false);
      suppressSoundsRef.current = true;
      persist({
        code: res.code ?? code,
        name: info.name,
        role: 'player',
        tokenId: res.tokenId ?? info.tokenId,
        playerId: res.playerId,
        token: res.token,
      });
      resetFeed();
      setBackNotice('Back in the game.');
    } else {
      dispatchReclaim({
        type: 'FAIL',
        message: res.code === ERR_RATE_LIMITED ? 'Too many attempts. Wait a minute and try again.' : (res.error ?? 'Could not take back that seat. Please try again.'),
      });
    }
  }, [persist, reclaimState, resetFeed]);

  const dismissReclaim = useCallback(() => dispatchReclaim({ type: 'DISMISS' }), []);

  const addBot = useCallback(async (level: BotLevel) => {
    const res = await emitAck('lobby:addBot', { level });
    if (!res.ok) setError(res.error ?? 'Could not add bot');
  }, []);

  const removePlayer = useCallback(async (id: string) => {
    const res = await emitAck('lobby:removePlayer', { playerId: id });
    if (!res.ok) setError(res.error ?? 'Could not remove player');
  }, []);

  const setRules = useCallback(async (rules: Partial<HouseRules>) => {
    const res = await emitAck('lobby:rules', rules);
    if (!res.ok) setError(res.error ?? 'Could not update rules');
  }, []);

  const setToken = useCallback(async (tokenId: string) => {
    const res = await emitAck('lobby:setToken', { tokenId });
    if (!res.ok) {
      setError(res.error ?? 'Could not change token');
      return res;
    }
    setTokenNotice(null);
    const sess = sessionRef.current;
    if (sess && sess.role === 'player') persist({ ...sess, tokenId: res.tokenId ?? tokenId });
    return res;
  }, [persist]);

  const start = useCallback(async () => {
    const res = await emitAck('room:start', {});
    if (!res.ok) setError(res.error ?? 'Could not start');
    if (res.ok) {
      const players = lobbyRef.current?.players ?? [];
      trackEvent('online_game_started', {
        players: players.length,
        bots: players.filter((player) => player.isBot).length,
      });
    }
    return res;
  }, []);

  const rematch = useCallback(async () => {
    const res = await emitAck('room:rematch', {});
    if (!res.ok) setError(res.error ?? 'Could not rematch');
    return res;
  }, []);

  const dispatch = useCallback((action: Action) => {
    socket.emit('action', action);
  }, []);

  /** Reclaim a seat the server converted to AFK bot cover (same flow as rejoin). */
  const reclaimSeat = useCallback(() => {
    const sess = sessionRef.current ?? readSession();
    if (sess?.role === 'player') startRejoin(sess);
  }, [startRejoin]);

  const react = useCallback((emoji: string) => {
    if (!canSendReaction()) return;
    socket.emit('reaction', { emoji });
  }, []);

  const sendChat = useCallback(async (text: string): Promise<boolean> => {
    const code = sessionRef.current?.code ?? '';
    const res = await emitAck('chat:send', { code, text });
    if (!res.ok && res.error === "You're sending messages too fast") {
      setChatRateLimited(true);
      if (chatRateTimer.current !== null) window.clearTimeout(chatRateTimer.current);
      chatRateTimer.current = window.setTimeout(() => setChatRateLimited(false), 10_000);
    }
    return res.ok;
  }, []);

  const setChatVisible = useCallback((visible: boolean) => {
    chatVisibleRef.current = visible;
    if (visible) setUnreadChat(0);
  }, []);

  const muteSender = useCallback((id: string) => {
    setMutedSenders((old) => {
      if (old.has(id)) return old;
      const next = new Set(old);
      next.add(id);
      return next;
    });
  }, []);

  const unmuteSender = useCallback((id: string) => {
    setMutedSenders((old) => {
      if (!old.has(id)) return old;
      const next = new Set(old);
      next.delete(id);
      return next;
    });
  }, []);

  const leave = useCallback(() => {
    socket.emit('room:leave');
    cancelRetries();
    clearPersisted();
    dispatchReclaim({ type: 'DISMISS' });
    setReconnecting(false);
    setBackNotice(null);
    lobbyRef.current = null;
    setLobby(null);
    setState(null);
    setPlayerId(null);
    setRole(null);
    setTokenNotice(null);
    setRestoring(false);
    setRoomUnavailable(false);
    setTurnTimerView(null);
    setFeed([]);
    resetChat();
    setChatRateLimited(false);
    if (chatRateTimer.current !== null) {
      window.clearTimeout(chatRateTimer.current);
      chatRateTimer.current = null;
    }
    versionRef.current = -1;
  }, [resetChat, cancelRetries, clearPersisted]);

  const spectate = async (code: string, name?: string) => {
    const res = await emitAck('room:spectate', { code, name });
    if (!res.ok) {
      if (res.code === ERR_NOT_FOUND || res.error === ROOM_NOT_FOUND_ERROR) {
        setRoomUnavailable(true);
        return;
      }
      throw new Error(res.error ?? 'Could not spectate');
    }
    setRole('spectator');
    persist({ code: res.code ?? code, name: name ?? '', role: 'spectator', tokenId: '' });
    trackEvent('online_room_joined', { via: 'spectate' });
  };

  const cancelRestore = () => {
    // Explicit user exit from the restore screen: same as Leave for the session.
    cancelRetries();
    clearPersisted();
    setReconnecting(false);
    setPlayerId(null);
    setRole(null);
    setRestoring(false);
  };

  const snapAt = Date.now();
  const selfChatId = playerId ?? (role === 'spectator' ? socket.id ?? null : null);

  return {
    connected,
    lobby,
    state,
    feed,
    events: eventBatch.events,
    eventBatchId: eventBatch.batchId,
    error,
    playerId,
    role,
    tokenNotice,
    reactions,
    chat,
    selfChatId,
    unreadChat,
    chatRateLimited,
    mutedSenders,
    sendChat,
    setChatVisible,
    muteSender,
    unmuteSender,
    createRoom,
    joinRoom,
    addBot,
    removePlayer,
    setRules,
    setToken,
    start,
    rematch,
    dispatch,
    react,
    leave,
    clearError: () => setError(null),
    clearTokenNotice: () => setTokenNotice(null),
    loadSession,
    spectate,
    cancelRestore,
    turnTimerView,
    auctionTimerView,
    reclaimSeat,
    savedSession,
    reconnecting,
    retryNow,
    resumeSavedSession,
    forgetSavedSession,
    backNotice,
    clearBackNotice: () => setBackNotice(null),
    reclaimState,
    takeBackSeat,
    dismissReclaim,
    spectator: role === 'spectator',
    restoring,
    roomUnavailable,
    dismissRoomUnavailable: () => setRoomUnavailable(false),
    snapAt,
  };
}
