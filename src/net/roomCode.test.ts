import { describe, expect, it } from 'vitest';
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  generateRoomCode,
  isValidRoomCode,
} from './roomCode.ts';

describe('room code format', () => {
  it('is six characters from an unambiguous uppercase alphabet', () => {
    expect(ROOM_CODE_LENGTH).toBe(6);
    expect(ROOM_CODE_ALPHABET).toMatch(/^[A-Z]+$/);
    expect(ROOM_CODE_ALPHABET).not.toMatch(/[0O1I]/);

    const code = generateRoomCode(() => false, () => 0);
    expect(code).toBe('BBBBBB');
    expect(code).toHaveLength(ROOM_CODE_LENGTH);
    expect(isValidRoomCode(code)).toBe(true);
  });

  it('rejects codes of the wrong length or with ambiguous characters', () => {
    expect(isValidRoomCode('BCDFG')).toBe(false);
    expect(isValidRoomCode('BCDFGHJ')).toBe(false);
    expect(isValidRoomCode('bcdfgh')).toBe(false);
    expect(isValidRoomCode('BCDFG1')).toBe(false);
    expect(isValidRoomCode('BCDFG0')).toBe(false);
    expect(isValidRoomCode('BCDFGO')).toBe(false);
    expect(isValidRoomCode('BCDFGI')).toBe(false);
    expect(isValidRoomCode('BCDFGH')).toBe(true);
  });

  it('retries until a duplicate-free code is found', () => {
    let attempts = 0;
    const exists = () => {
      attempts += 1;
      return attempts < 3;
    };
    expect(generateRoomCode(exists, () => 0)).toBe('BBBBBB');
    expect(attempts).toBe(3);
  });

  it('throws instead of handing out a duplicate when the space is exhausted', () => {
    expect(() => generateRoomCode(() => true, () => 0, 5)).toThrow(/unique room code/);
  });
});
