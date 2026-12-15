import { useCallback, useEffect, useRef, useState } from 'react';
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
import { ROOM_NOT_FOUND_ERROR } from './protocol.ts';
import { socket } from './socket.ts';

const MAX_FEED = 80;
const MAX_CHAT = 50;
const SESSION_KEY = 'dd-session';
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

export interface SavedSession {
  code: string;
  name: string;
  role: 'player' | 'spectator';
  tokenId: string;
  playerId?: string;
  token?: string;
  color?: string;
}

const saveSession = (s: SavedSession | null): void => {
  try {
    if (s) sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch { /* storage unavailable (privacy mode) — ref still tracks it */ }
};

export const readSession = (): SavedSession | null => {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedSession;
    return parsed.code && parsed.role ? parsed : null;
  } catch {
    return null;
  }
};

export const loadSession = (): boolean => {
  if (readSession()) return true;
  try {
    const raw = localStorage.getItem('DESI_CHAOS_SESSION');
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { code?: string; playerId?: string; token?: string };
    return Boolean(parsed.code && parsed.playerId && parsed.token);
  } catch {
    return false;
  }
};

export interface Reaction {
  id: number;
  playerId: string;
  emoji: string;
}

function emitAck<T>(event: string, payload: T): Promise<Ack> {
  return new Promise((resolve) => {
    (socket as unknown as { emit: (e: string, p: T, cb: (res: Ack) => void) => void }).emit(event, payload, resolve);
  });
}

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
  const eventBatchIdRef = useRef(0);
  const versionRef = useRef(-1);
  const feedIdRef = useRef(0);
  const sessionRef = useRef<SavedSession | null>(readSession());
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

  const persist = useCallback((s: SavedSession) => {
    sessionRef.current = s;
    saveSession(s);
  }, []);

  const noteTokenSwap = useCallback((res: Ack) => {
    if (res.tokenSwapped && res.tokenId) {
      const tok = DESI_TOKENS.find((t) => t.id === res.tokenId);
      setTokenNotice(`Your token was taken, you're ${tok ? `${tok.emoji} ${tok.name}` : res.tokenId} instead.`);
    } else {
      setTokenNotice(null);
    }
  }, []);

  // Re-attach to the room after a (re)connect: new socket ids are in no rooms,
  // so we must re-send join (with the seat token) or spectate.
  const rejoin = useCallback(
    async (sess: SavedSession) => {
      let roomGone = false;
      if (sess.role === 'player' && sess.playerId && sess.token) {
        const res = await emitAck('room:rejoin', { code: sess.code, playerId: sess.playerId, token: sess.token });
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
          return;
        }
        roomGone = res.error === ROOM_NOT_FOUND_ERROR;
      } else if (sess.role === 'spectator') {
        const res = await emitAck('room:spectate', { code: sess.code, name: sess.name });
        if (res.ok) {
          setRole('spectator');
          setRestoring(false);
          return;
        }
        roomGone = res.error === ROOM_NOT_FOUND_ERROR;
      }
      // Session is stale (room gone / seat taken) — drop it and show the form.
      sessionRef.current = null;
      saveSession(null);
      setRestoring(false);
      if (roomGone) {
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
    },
    [persist, resetFeed],
  );

  useEffect(() => {
    const onConnect = () => {
      setConnected(true);
      const sess = sessionRef.current ?? readSession();
      if (!sess) return;
      sessionRef.current = sess;
      setRestoring(true);
      void rejoin(sess);
    };
    const onDisconnect = () => setConnected(false);
    const onSnapshot = (snap: RoomSnapshot) => {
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
        const entries: FeedEntry[] = [];
        for (const event of snap.events as GameEvent[]) {
          const entry = describeEvent(event, nextState, feedIdRef.current++);
          if (entry) entries.push(entry);
          if (event.type === 'CARD_DRAWN' && event.soundCue) playSoundCue(event.soundCue);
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
    const onError = (msg: string) => setError(msg);
    const onChatMessage = (message: ChatMessage) => {
      setChat((old) => mergeChat(old, [message]));
      if (message.senderId !== selfChatIdRef.current && !chatVisibleRef.current) {
        setUnreadChat((n) => n + 1);
      }
    };
    const onReaction = (payload: { playerId: string; emoji: string }) => {
      const id = Date.now() + Math.random();
      setReactions((old) => [...old, { id, ...payload }].slice(-8));
      window.setTimeout(() => setReactions((old) => old.filter((r) => r.id !== id)), 1500);
    };
    const onKicked = (payload: { clearSession: boolean }) => {
      if (!payload.clearSession) return;
      sessionRef.current = null;
      saveSession(null);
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
  }, [rejoin]);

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
      if (res.error === ROOM_NOT_FOUND_ERROR) {
        setError(null);
        setRoomUnavailable(true);
      } else {
        setError(res.error ?? 'Could not join room');
      }
    }
    return res;
  }, [noteTokenSwap, persist, resetFeed]);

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
    if (sess?.role === 'player') void rejoin(sess);
  }, [rejoin]);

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
    sessionRef.current = null;
    lobbyRef.current = null;
    saveSession(null);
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
  }, [resetChat]);

  const spectate = async (code: string, name?: string) => {
    const res = await emitAck('room:spectate', { code, name });
    if (!res.ok) {
      if (res.error === ROOM_NOT_FOUND_ERROR) {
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
    sessionRef.current = null;
    saveSession(null);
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
    reclaimSeat,
    spectator: role === 'spectator',
    restoring,
    roomUnavailable,
    dismissRoomUnavailable: () => setRoomUnavailable(false),
    snapAt,
  };
}
