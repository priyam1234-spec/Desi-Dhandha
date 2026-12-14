import { describe, expect, it } from 'vitest';
import { initialScreenForSearch, normalizeRoomCode, roomCodeFromSearch } from './roomCode.ts';

describe('normalizeRoomCode', () => {
  it('uppercases and strips non-alphanumeric characters', () => {
    expect(normalizeRoomCode('ab12')).toBe('AB12');
    expect(normalizeRoomCode(' a-b_1 2 ')).toBe('AB12');
  });

  it('truncates to 4 characters', () => {
    expect(normalizeRoomCode('ABCDEF')).toBe('ABCD');
  });

  it('returns empty string for empty or symbol-only input', () => {
    expect(normalizeRoomCode('')).toBe('');
    expect(normalizeRoomCode('!!--')).toBe('');
  });
});

describe('roomCodeFromSearch', () => {
  it('extracts and normalizes the room param', () => {
    expect(roomCodeFromSearch('?room=ab12')).toBe('AB12');
    expect(roomCodeFromSearch('foo=1&room=xy99')).toBe('XY99');
  });

  it('returns empty string when no usable room param is present', () => {
    expect(roomCodeFromSearch('')).toBe('');
    expect(roomCodeFromSearch('?other=AB12')).toBe('');
    expect(roomCodeFromSearch('?room=')).toBe('');
    expect(roomCodeFromSearch('?room=!!')).toBe('');
  });
});

describe('initialScreenForSearch', () => {
  it('opens the online flow directly when ?room=CODE is present', () => {
    expect(initialScreenForSearch('?room=AB12', false)).toBe('online');
    expect(initialScreenForSearch('?room=ab12', false)).toBe('online');
  });

  it('stays on the menu when there is no room code and no saved session', () => {
    expect(initialScreenForSearch('', false)).toBe('menu');
    expect(initialScreenForSearch('?other=1', false)).toBe('menu');
    expect(initialScreenForSearch('?room=AB', false)).toBe('menu');
    expect(initialScreenForSearch('?room=', false)).toBe('menu');
  });

  it('restores a saved online session regardless of the URL', () => {
    expect(initialScreenForSearch('', true)).toBe('online');
    expect(initialScreenForSearch('?room=AB12', true)).toBe('online');
  });
});
