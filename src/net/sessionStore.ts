import { ERR_BAD_TOKEN, ERR_KICKED, ERR_NOT_FOUND } from './protocol.ts';

/**
 * Persistent online session storage (pure + storage-injected for tests).
 *
 * v2 lives in localStorage (`dd-session-v2`) so it survives tab close/browser
 * restart, mirrored to the legacy sessionStorage key (`dd-session`) for
 * downgrade compat. Expires after 12h. The secret seat token is stored here
 * but NEVER logged or displayed.
 */
export interface StoredSession {
  code: string;
  name: string;
  role: 'player' | 'spectator';
  tokenId: string;
  playerId?: string;
  token?: string;
  color?: string;
  savedAt: number;
}

export const SESSION_V2_KEY = 'dd-session-v2';
export const LEGACY_SESSION_KEY = 'dd-session';
export const CHAOS_SESSION_KEY = 'DESI_CHAOS_SESSION';
export const SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SessionStorage {
  local: StorageLike;
  session: StorageLike;
}

function safeGet(storage: StorageLike, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(storage: StorageLike, key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {
    /* storage unavailable (privacy mode) — the in-memory ref still tracks it */
  }
}

function safeRemove(storage: StorageLike, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    /* ignore */
  }
}

/** Browser storage pair, guarded for non-browser/test environments. */
export function browserSessionStorage(): SessionStorage {
  const fallback = (): StorageLike => ({
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  });
  try {
    return { local: window.localStorage, session: window.sessionStorage };
  } catch {
    return { local: fallback(), session: fallback() };
  }
}

function asRecord(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Validate a raw stored session. Player sessions must carry playerId + token to be usable. */
export function parseStoredSession(raw: string | null): StoredSession | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  const code = typeof obj.code === 'string' ? obj.code : '';
  const role = obj.role === 'spectator' ? 'spectator' : obj.role === 'player' ? 'player' : null;
  if (!code || !role) return null;
  const session: StoredSession = {
    code,
    name: typeof obj.name === 'string' ? obj.name : '',
    role,
    tokenId: typeof obj.tokenId === 'string' ? obj.tokenId : '',
    savedAt: typeof obj.savedAt === 'number' && Number.isFinite(obj.savedAt) ? obj.savedAt : 0,
  };
  if (typeof obj.playerId === 'string' && obj.playerId) session.playerId = obj.playerId;
  if (typeof obj.token === 'string' && obj.token) session.token = obj.token;
  if (typeof obj.color === 'string' && obj.color) session.color = obj.color;
  if (role === 'player' && (!session.playerId || !session.token)) return null;
  return session;
}

export function isSessionExpired(session: StoredSession, now: number): boolean {
  return session.savedAt > 0 && now - session.savedAt > SESSION_MAX_AGE_MS;
}

/** Persist to localStorage v2 + legacy sessionStorage mirror, stamped with `now`. */
export function saveStoredSession(storage: SessionStorage, session: StoredSession, now: number): StoredSession {
  const stamped = { ...session, savedAt: now };
  const raw = JSON.stringify(stamped);
  safeSet(storage.local, SESSION_V2_KEY, raw);
  safeSet(storage.session, LEGACY_SESSION_KEY, raw);
  return stamped;
}

/** Remove every known session key (v2, legacy and the old chaos key). */
export function clearStoredSession(storage: SessionStorage): void {
  safeRemove(storage.local, SESSION_V2_KEY);
  safeRemove(storage.session, LEGACY_SESSION_KEY);
  safeRemove(storage.local, CHAOS_SESSION_KEY);
  safeRemove(storage.session, SESSION_V2_KEY);
}

/**
 * Load the saved session: v2 (localStorage) first, then the legacy
 * sessionStorage key (migrated to v2 on load), then the old chaos key.
 * Expired sessions are cleared and treated as absent.
 */
export function loadStoredSession(storage: SessionStorage, now: number): StoredSession | null {
  const v2 = parseStoredSession(safeGet(storage.local, SESSION_V2_KEY));
  if (v2) {
    if (isSessionExpired(v2, now)) {
      clearStoredSession(storage);
      return null;
    }
    return v2;
  }
  const legacy = parseStoredSession(safeGet(storage.session, LEGACY_SESSION_KEY));
  if (legacy) {
    if (isSessionExpired(legacy, now)) {
      clearStoredSession(storage);
      return null;
    }
    return saveStoredSession(storage, legacy, now);
  }
  const chaos = asRecord(safeGet(storage.local, CHAOS_SESSION_KEY));
  if (chaos) {
    const code = typeof chaos.code === 'string' ? chaos.code : '';
    const playerId = typeof chaos.playerId === 'string' ? chaos.playerId : '';
    const token = typeof chaos.token === 'string' ? chaos.token : '';
    if (code && playerId && token) {
      return saveStoredSession(
        storage,
        { code, name: 'Player', role: 'player', tokenId: '', playerId, token, savedAt: 0 },
        now,
      );
    }
  }
  return null;
}

/** Sessions are cleared ONLY for these definitive server answers. */
export function shouldClearSessionForError(code: string | undefined): boolean {
  return code === ERR_BAD_TOKEN || code === ERR_NOT_FOUND || code === ERR_KICKED;
}

/** Backoff schedule for transient rejoin retries: 1s, 2s, 4s, 8s, then 10s. */
export const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 10_000] as const;
/** Stop auto-retrying after ~2 minutes (the saved session is kept regardless). */
export const RETRY_WINDOW_MS = 120_000;

export function retryDelayMs(attempt: number): number {
  const i = Math.max(0, Math.min(attempt, RETRY_DELAYS_MS.length - 1));
  return RETRY_DELAYS_MS[i];
}

export function shouldStopRetrying(startedAt: number, now: number): boolean {
  return now - startedAt >= RETRY_WINDOW_MS;
}

export type WakeDecision = 'none' | 'connect' | 'resync';

/** On visibility/online/pageshow: connect when down, cheap idempotent resync when up. */
export function decideOnWake(input: {
  connected: boolean;
  hasSession: boolean;
}): WakeDecision {
  if (!input.hasSession) return 'none';
  return input.connected ? 'resync' : 'connect';
}

export const HEARTBEAT_MS = 30_000;

/** True when a visible page has heard nothing from the server for too long (silently dead socket). */
export function heartbeatExpired(input: {
  now: number;
  lastMessageAt: number;
  visible: boolean;
  thresholdMs?: number;
}): boolean {
  return input.visible && input.now - input.lastMessageAt >= (input.thresholdMs ?? HEARTBEAT_MS);
}
