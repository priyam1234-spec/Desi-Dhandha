import { describe, expect, it } from 'vitest';
import { getPath } from './path.ts';

describe('getPath forward', () => {
  it('walks a normal move tile by tile', () => {
    expect(getPath(5, 9)).toEqual([6, 7, 8, 9]);
    expect(getPath(5, 6)).toEqual([6]);
  });

  it('wraps past Go', () => {
    expect(getPath(38, 2)).toEqual([39, 0, 1, 2]);
    expect(getPath(39, 0)).toEqual([0]);
  });

  it('zero-step move is an empty path', () => {
    expect(getPath(7, 7)).toEqual([]);
    expect(getPath(0, 0)).toEqual([]);
  });

  it('full-lap edge: same start/end is zero steps, not 40', () => {
    expect(getPath(10, 10, 'forward')).toEqual([]);
    expect(getPath(10, 10, 'backward')).toEqual([]);
  });
});

describe('getPath backward', () => {
  it('walks a normal backward move tile by tile', () => {
    expect(getPath(9, 5, 'backward')).toEqual([8, 7, 6, 5]);
  });

  it('wraps backward past Go', () => {
    expect(getPath(2, 38, 'backward')).toEqual([1, 0, 39, 38]);
    expect(getPath(0, 39, 'backward')).toEqual([39]);
  });

  it('backward MOVE_BACK of 3 tiles', () => {
    expect(getPath(7, 4, 'backward')).toEqual([6, 5, 4]);
  });
});

describe('getPath validation', () => {
  it('rejects out-of-range indices', () => {
    expect(() => getPath(-1, 5)).toThrow(RangeError);
    expect(() => getPath(5, 40)).toThrow(RangeError);
    expect(() => getPath(1.5, 5)).toThrow(RangeError);
  });
});
