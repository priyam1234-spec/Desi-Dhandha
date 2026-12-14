import { describe, expect, it } from 'vitest';
import {
  BOARD_TILES,
  COLOR_GROUPS,
  DESI_CARDS,
  RAILWAY_TILE_IDS,
  UTILITY_TILE_IDS,
  formatMoney,
  getTile,
  mortgageInterest,
  unmortgageCost,
  validateBoardData,
} from './boardData';

describe('boardData', () => {
  it('passes full validation', () => {
    expect(validateBoardData()).toEqual([]);
  });

  it('has the expected lookups', () => {
    expect(BOARD_TILES).toHaveLength(40);
    expect(RAILWAY_TILE_IDS).toEqual([5, 15, 25, 35]);
    expect(UTILITY_TILE_IDS).toEqual([12, 28]);
    expect(COLOR_GROUPS.BROWN.tileIds).toEqual([1, 3]);
    expect(COLOR_GROUPS.DARK_BLUE.tileIds).toEqual([37, 39]);
  });

  it('getTile wraps around the board', () => {
    expect(getTile(-3).id).toBe(37);
    expect(getTile(43).id).toBe(3);
  });

  it('unmortgage cost is mortgage + 10% rounded to nearest ₹1', () => {
    expect(unmortgageCost(30)).toBe(33);
    expect(unmortgageCost(75)).toBe(83); // 82.5 rounds up
    expect(mortgageInterest(75)).toBe(8);
  });

  it('formats money with the ₹ symbol', () => {
    expect(formatMoney(1500)).toBe('₹1,500');
  });

  it('has 16 cards per deck', () => {
    expect(DESI_CARDS.filter((c) => c.deck === 'CHANCE')).toHaveLength(16);
    expect(DESI_CARDS.filter((c) => c.deck === 'COMMUNITY_CHEST')).toHaveLength(16);
  });
});
