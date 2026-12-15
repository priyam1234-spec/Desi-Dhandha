import { describe, expect, it } from 'vitest';
import {
  CHAOS_SESSION_KEY,
  LEGACY_SESSION_KEY,
  RETRY_WINDOW_MS,
  SESSION_MAX_AGE_MS,
  SESSION_V2_KEY,
  clearStoredSession,
  decideOnWake,
  heartbeatExpired,
  isSessionExpired,
  loadStoredSession,
  parseStoredSession,
  retryDelayMs,
  saveStoredSession,
  shouldClearSessionForError,
  shouldStopRetrying,
} from './sessionStore.ts';
import type { SessionStorage, StorageLike, StoredSession } from './sessionStore.ts';
import { initialReclaimState, reclaimReducer } from './reclaim.ts';
import { ERR_BAD_TOKEN, ERR_DUPLICATE_NAME_ACTIVE, ERR_KICKED, ERR_NOT_FOUND, ERR_RATE_LIMITED, ERR_RECLAIMABLE } from './protocol.ts';

class FakeStorage implements StorageLike {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

function fakeStorage(): SessionStorage {
  return { local: new FakeStorage(), session: new FakeStorage() };
}

const NOW = 1_700_000_000_000;

function playerSession(overrides: Partial<StoredSession> = {}): StoredSession {
  return {
    code: 'ABCD',
    name: 'Asha',
    role: 'player',
    tokenId: 'auto',
    playerId: 'p-1',
    token: 'secret-token',
    color: '#fff',
    savedAt: NOW,
    ...overrides,
  };
}

describe('session load/save/expiry/migration', () => {
  it('round-trips a v2 session through localStorage and the legacy mirror', () => {
    const storage = fakeStorage();
    saveStoredSession(storage, playerSession({ savedAt: 0 }), NOW);
    const loaded = loadStoredSession(storage, NOW + 1000);
    expect(loaded).toMatchObject({ code: 'ABCD', playerId: 'p-1', token: 'secret-token', savedAt: NOW });
    expect(storage.local.getItem(SESSION_V2_KEY)).toContain('secret-token');
    expect(storage.session.getItem(LEGACY_SESSION_KEY)).toContain('secret-token');
  });

  it('migrates a legacy sessionStorage session (no savedAt) into v2', () => {
    const storage = fakeStorage();
    const legacy = { code: 'WXYZ', name: 'Old', role: 'player', tokenId: 'auto', playerId: 'p-9', token: 'old-token' };
    storage.session.setItem(LEGACY_SESSION_KEY, JSON.stringify(legacy));
    const loaded = loadStoredSession(storage, NOW);
    expect(loaded).toMatchObject({ code: 'WXYZ', playerId: 'p-9', token: 'old-token', savedAt: NOW });
    expect(storage.local.getItem(SESSION_V2_KEY)).toContain('old-token');
  });

  it('falls back to the old chaos localStorage key', () => {
    const storage = fakeStorage();
    storage.local.setItem(CHAOS_SESSION_KEY, JSON.stringify({ code: 'CHA1', playerId: 'p-3', token: 'chaos-token' }));
    const loaded = loadStoredSession(storage, NOW);
    expect(loaded).toMatchObject({ code: 'CHA1', playerId: 'p-3', token: 'chaos-token', role: 'player' });
  });

  it('expires sessions older than 12h and clears storage', () => {
    const storage = fakeStorage();
    saveStoredSession(storage, playerSession({ savedAt: 0 }), NOW);
    expect(loadStoredSession(storage, NOW + SESSION_MAX_AGE_MS + 1)).toBeNull();
    expect(storage.local.getItem(SESSION_V2_KEY)).toBeNull();
    expect(isSessionExpired(playerSession({ savedAt: NOW }), NOW + SESSION_MAX_AGE_MS + 1)).toBe(true);
    expect(isSessionExpired(playerSession({ savedAt: NOW }), NOW + SESSION_MAX_AGE_MS - 1)).toBe(false);
  });

  it('loads spectator sessions and rejects unusable player sessions', () => {
    const storage = fakeStorage();
    saveStoredSession(storage, { code: 'SPEC', name: 'Watch', role: 'spectator', tokenId: '', savedAt: 0 }, NOW);
    expect(loadStoredSession(storage, NOW)).toMatchObject({ code: 'SPEC', role: 'spectator' });
    expect(parseStoredSession(JSON.stringify({ code: 'X', role: 'player', playerId: 'p-1' }))).toBeNull();
    expect(parseStoredSession('not json')).toBeNull();
    expect(parseStoredSession(JSON.stringify({ role: 'player' }))).toBeNull();
  });

  it('clearStoredSession removes every known key', () => {
    const storage = fakeStorage();
    saveStoredSession(storage, playerSession({ savedAt: 0 }), NOW);
    storage.local.setItem(CHAOS_SESSION_KEY, '{}');
    clearStoredSession(storage);
    expect(storage.local.getItem(SESSION_V2_KEY)).toBeNull();
    expect(storage.session.getItem(LEGACY_SESSION_KEY)).toBeNull();
    expect(storage.local.getItem(CHAOS_SESSION_KEY)).toBeNull();
    expect(loadStoredSession(storage, NOW)).toBeNull();
  });
});

describe('clear rules', () => {
  it('clears only on BAD_TOKEN / NOT_FOUND / KICKED', () => {
    expect(shouldClearSessionForError(ERR_BAD_TOKEN)).toBe(true);
    expect(shouldClearSessionForError(ERR_NOT_FOUND)).toBe(true);
    expect(shouldClearSessionForError(ERR_KICKED)).toBe(true);
    expect(shouldClearSessionForError(ERR_DUPLICATE_NAME_ACTIVE)).toBe(false);
    expect(shouldClearSessionForError(ERR_RECLAIMABLE)).toBe(false);
    expect(shouldClearSessionForError(ERR_RATE_LIMITED)).toBe(false);
    expect(shouldClearSessionForError(undefined)).toBe(false);
    expect(shouldClearSessionForError('seat taken')).toBe(false);
  });
});

describe('backoff schedule', () => {
  it('is 1s, 2s, 4s, 8s, then 10s, and stops after ~2 minutes', () => {
    expect([0, 1, 2, 3, 4, 5, 9].map(retryDelayMs)).toEqual([1000, 2000, 4000, 8000, 10_000, 10_000, 10_000]);
    expect(shouldStopRetrying(NOW, NOW + RETRY_WINDOW_MS - 1)).toBe(false);
    expect(shouldStopRetrying(NOW, NOW + RETRY_WINDOW_MS)).toBe(true);
  });
});

describe('wake + heartbeat decisions', () => {
  it('connects when down, resyncs when up, ignores session-less wakes', () => {
    expect(decideOnWake({ connected: false, hasSession: true })).toBe('connect');
    expect(decideOnWake({ connected: true, hasSession: true })).toBe('resync');
    expect(decideOnWake({ connected: false, hasSession: false })).toBe('none');
    expect(decideOnWake({ connected: true, hasSession: false })).toBe('none');
  });

  it('heartbeat fires only when visible and silent past the threshold', () => {
    expect(heartbeatExpired({ now: NOW, lastMessageAt: NOW - 31_000, visible: true })).toBe(true);
    expect(heartbeatExpired({ now: NOW, lastMessageAt: NOW - 31_000, visible: false })).toBe(false);
    expect(heartbeatExpired({ now: NOW, lastMessageAt: NOW - 5_000, visible: true })).toBe(false);
    expect(heartbeatExpired({ now: NOW, lastMessageAt: 0, visible: true, thresholdMs: 1000 })).toBe(true);
  });
});

describe('reclaim state machine', () => {
  const info = { name: 'Asha', tokenId: 'auto', colorName: 'gold' };

  it('offered -> taking -> done, and failed can retry or dismiss', () => {
    let s = reclaimReducer(initialReclaimState, { type: 'OFFER', code: 'ABCD', info });
    expect(s).toMatchObject({ kind: 'offered', code: 'ABCD', info });
    s = reclaimReducer(s, { type: 'TAKE' });
    expect(s.kind).toBe('taking');
    s = reclaimReducer(s, { type: 'FAIL', message: 'nope' });
    expect(s).toMatchObject({ kind: 'failed', message: 'nope' });
    s = reclaimReducer(s, { type: 'TAKE' });
    expect(s.kind).toBe('taking');
    s = reclaimReducer(s, { type: 'SUCCESS' });
    expect(s).toEqual({ kind: 'done' });
    expect(reclaimReducer(s, { type: 'DISMISS' })).toEqual({ kind: 'idle' });
    expect(reclaimReducer(initialReclaimState, { type: 'TAKE' })).toEqual({ kind: 'idle' });
  });
});

describe('reported chain: disconnect -> refused/timed-out rejoin -> retry succeeds', () => {
  it('never clears the session on a transient failure and recovers on retry', () => {
    const storage = fakeStorage();
    saveStoredSession(storage, playerSession({ savedAt: 0 }), NOW);

    // Minimal mirror of the hook's attempt loop using the exported pure helpers:
    // attempt 1 times out (transient), attempt 2 succeeds.
    const outcomes: Array<{ code?: string }> = [{}, { code: undefined }];
    let attempt = 0;
    const step = () => {
      const res = outcomes[Math.min(attempt, outcomes.length - 1)];
      attempt += 1;
      return res;
    };

    const first = step();
    expect(shouldClearSessionForError(first.code)).toBe(false);
    // Session survives the transient failure untouched (the old bug cleared it here).
    expect(loadStoredSession(storage, NOW + retryDelayMs(0))).toMatchObject({
      code: 'ABCD',
      token: 'secret-token',
    });

    const second = step();
    expect(shouldClearSessionForError(second.code)).toBe(false);
    saveStoredSession(storage, playerSession({ savedAt: 0 }), NOW + retryDelayMs(0) + retryDelayMs(1));
    expect(loadStoredSession(storage, NOW + 5000)).toMatchObject({ token: 'secret-token', playerId: 'p-1' });

    // And a definitive BAD_TOKEN does clear.
    expect(shouldClearSessionForError(ERR_BAD_TOKEN)).toBe(true);
    clearStoredSession(storage);
    expect(loadStoredSession(storage, NOW + 6000)).toBeNull();
  });
});
