import { describe, expect, it } from 'vitest';
import {
  AUCTION_BID_STEP,
  AUCTION_MIN_INCREMENT,
  AUCTION_QUICK_BID_INCREMENTS,
  AUCTION_START_BID,
  BOARD_TILES,
  COLOR_GROUPS,
  DESI_CARDS,
  GO_SALARY,
  GO_TILE_ID,
  RAILWAY_RENT,
  RAILWAY_TILE_IDS,
  UTILITY_TILE_IDS,
  formatMoney,
  getTile,
  minimumNextBid,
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
    // FP regression: exact-integer products must not round up an extra unit.
    expect(unmortgageCost(100)).toBe(110);
    expect(unmortgageCost(200)).toBe(220);
    expect(mortgageInterest(100)).toBe(10);
  });

  it('formats money with the ₹ symbol', () => {
    expect(formatMoney(1500)).toBe('₹1,500');
  });

  it('shared economy constants stay consistent with the board data', () => {
    expect(getTile(GO_TILE_ID).type).toBe('GO');
    expect(GO_SALARY).toBeGreaterThan(0);
    expect(RAILWAY_RENT).toHaveLength(RAILWAY_TILE_IDS.length);
    for (let i = 1; i < RAILWAY_RENT.length; i++) {
      expect(RAILWAY_RENT[i]).toBeGreaterThan(RAILWAY_RENT[i - 1]);
    }
    // Unmortgage = principal + interest, for every mortgage value on the board.
    const mortgageValues = new Set(
      BOARD_TILES.flatMap((t) => ('mortgageValue' in t ? [t.mortgageValue] : [])),
    );
    expect(mortgageValues.size).toBeGreaterThan(0);
    for (const mv of mortgageValues) {
      expect(unmortgageCost(mv)).toBe(mv + mortgageInterest(mv));
    }
  });

  it('auction minimum-bid constants keep the shared minimum formula sane', () => {
    expect(AUCTION_START_BID).toBeGreaterThanOrEqual(1);
    expect(AUCTION_MIN_INCREMENT).toBeGreaterThanOrEqual(1);
    // The "+N" quick-bid must always reach at least the minimum increment.
    expect(AUCTION_BID_STEP).toBeGreaterThanOrEqual(AUCTION_MIN_INCREMENT);
    expect([...AUCTION_QUICK_BID_INCREMENTS]).toEqual([10, 50, 100]);
    expect(minimumNextBid(0, null)).toBe(AUCTION_START_BID);
    expect(minimumNextBid(50, 'p1')).toBe(50 + AUCTION_MIN_INCREMENT);
  });

  it('has 16 cards per deck', () => {
    expect(DESI_CARDS.filter((c) => c.deck === 'CHANCE')).toHaveLength(16);
    expect(DESI_CARDS.filter((c) => c.deck === 'COMMUNITY_CHEST')).toHaveLength(16);
  });
});
