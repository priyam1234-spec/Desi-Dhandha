import { describe, expect, it } from 'vitest';
import { bidDisabledReason, bidPlusAmount, minimumNextBid, syncBidAmount } from './auctionBid.ts';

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
    expect(bidDisabledReason({ ...base, amount: 10 })).toBe('Minimum bid is M60');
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
