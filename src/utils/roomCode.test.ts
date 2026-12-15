import { describe, expect, it } from 'vitest';
import { ROOM_CODE_LENGTH } from '../net/roomCode.ts';
import { initialScreenForSearch, normalizeRoomCode, roomCodeFromSearch } from './roomCode.ts';

describe('normalizeRoomCode', () => {
  it('uses the shared six-character length', () => {
    expect(ROOM_CODE_LENGTH).toBe(6);
  });

  it('uppercases and strips non-alphanumeric characters', () => {
    expect(normalizeRoomCode('bc12df')).toBe('BC12DF');
    expect(normalizeRoomCode(' b-c_1 2 d f ')).toBe('BC12DF');
  });

  it('truncates to 6 characters', () => {
    expect(normalizeRoomCode('BCDFGHJK')).toBe('BCDFGH');
  });

  it('returns empty string for empty or symbol-only input', () => {
    expect(normalizeRoomCode('')).toBe('');
    expect(normalizeRoomCode('!!--')).toBe('');
  });
});

describe('roomCodeFromSearch', () => {
  it('extracts and normalizes the room param', () => {
    expect(roomCodeFromSearch('?room=bc12df')).toBe('BC12DF');
    expect(roomCodeFromSearch('foo=1&room=xy99zz')).toBe('XY99ZZ');
  });

  it('returns empty string when no usable room param is present', () => {
    expect(roomCodeFromSearch('')).toBe('');
    expect(roomCodeFromSearch('?other=BC12DF')).toBe('');
    expect(roomCodeFromSearch('?room=')).toBe('');
    expect(roomCodeFromSearch('?room=!!')).toBe('');
  });
});

describe('initialScreenForSearch', () => {
  it('opens the online flow directly when ?room=CODE is present', () => {
    expect(initialScreenForSearch('?room=BCDFGH', false)).toBe('online');
    expect(initialScreenForSearch('?room=bcdfgh', false)).toBe('online');
  });

  it('stays on the menu when there is no complete room code and no saved session', () => {
    expect(initialScreenForSearch('', false)).toBe('menu');
    expect(initialScreenForSearch('?other=1', false)).toBe('menu');
    expect(initialScreenForSearch('?room=BCDF', false)).toBe('menu');
    expect(initialScreenForSearch('?room=', false)).toBe('menu');
  });

  it('restores a saved online session regardless of the URL', () => {
    expect(initialScreenForSearch('', true)).toBe('online');
    expect(initialScreenForSearch('?room=BCDFGH', true)).toBe('online');
  });
});
