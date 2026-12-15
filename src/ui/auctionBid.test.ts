import { describe, expect, it } from 'vitest';
import { AUCTION_TIMER_URGENT_MS, bidDisabledReason, bidPlusAmount, minimumNextBid, quickBidOptions, syncBidAmount } from './auctionBid.ts';

describe('minimumNextBid', () => {
  it('is the start bid before any bid', () => {
    expect(minimumNextBid(null)).toBe(10);
    expect(minimumNextBid({ highBid: 0, highBidderId: null })).toBe(10);
  });

  it('is high bid + increment once bidding starts', () => {
    expect(minimumNextBid({ highBid: 50, highBidderId: 'guest' })).toBe(60);
    expect(minimumNextBid({ highBid: 10, highBidderId: 'guest' })).toBe(20);
  });
});

describe('bidPlusAmount', () => {
  it('adds 50 to the current field value', () => {
    expect(bidPlusAmount(60, 840)).toBe(110);
    expect(bidPlusAmount(10, 840)).toBe(60);
  });

  it('caps at the player cash', () => {
    expect(bidPlusAmount(830, 840)).toBe(840);
    expect(bidPlusAmount(900, 840)).toBe(840);
  });
});

describe('quickBidOptions', () => {
  it('offers +10/+50/+100 above the current high bid', () => {
    expect(quickBidOptions(50, 840).map((o) => o.amount)).toEqual([60, 100, 150]);
    expect(quickBidOptions(50, 840).map((o) => o.increment)).toEqual([10, 50, 100]);
  });

  it('with no bids yet the amounts are the increments themselves (start-bid sane)', () => {
    expect(quickBidOptions(0, 840).map((o) => o.amount)).toEqual([10, 50, 100]);
    expect(quickBidOptions(0, 840)[0].amount).toBe(minimumNextBid(null));
  });

  it('marks options above the bidder cash unaffordable', () => {
    const options = quickBidOptions(50, 120);
    expect(options.map((o) => o.affordable)).toEqual([true, true, false]);
    expect(quickBidOptions(50, 59).every((o) => !o.affordable)).toBe(true);
  });

  it('the urgent window is the last 5 seconds', () => {
    expect(AUCTION_TIMER_URGENT_MS).toBe(5_000);
  });
});

describe('syncBidAmount', () => {
  it('resets to the new minimum when the high bid changes', () => {
    expect(syncBidAmount(10, 10, 60, false)).toBe(60);
  });

  it('leaves the field alone while the player is typing in it', () => {
    expect(syncBidAmount(25, 10, 60, true)).toBe(25);
  });

  it('leaves the field alone when the minimum did not change', () => {
    expect(syncBidAmount(25, 60, 60, false)).toBe(25);
  });
});

describe('bidDisabledReason', () => {
  const base = { amount: 60, min: 60, cash: 840, passed: false, isHighBidder: false };

  it('allows a valid bid', () => {
    expect(bidDisabledReason(base)).toBeNull();
    expect(bidDisabledReason({ ...base, amount: 840 })).toBeNull();
  });

  it('rejects below the minimum', () => {
    expect(bidDisabledReason({ ...base, amount: 10 })).toBe('Minimum bid is ₹60');
  });

  it('rejects above the player cash', () => {
    expect(bidDisabledReason({ ...base, amount: 850 })).toBe('You cannot bid more than your cash');
  });

  it('rejects players who passed, are already high bidder, or are bankrupt', () => {
    expect(bidDisabledReason({ ...base, passed: true })).toBe('You already passed on this auction');
    expect(bidDisabledReason({ ...base, isHighBidder: true })).toBe('You are already the highest bidder');
    expect(bidDisabledReason({ ...base, bankrupt: true })).toBe('You are out of the game');
  });

  it('pass/high-bidder reasons take precedence over amount problems (engine order)', () => {
    expect(bidDisabledReason({ ...base, amount: 1, passed: true })).toBe('You already passed on this auction');
    expect(bidDisabledReason({ ...base, amount: 1, isHighBidder: true })).toBe('You are already the highest bidder');
  });

  it('rejects non-integer amounts', () => {
    expect(bidDisabledReason({ ...base, amount: 60.5 })).toBe('Enter a whole amount');
  });
});
