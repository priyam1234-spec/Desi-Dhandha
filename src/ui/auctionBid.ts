import {
  AUCTION_BID_STEP,
  AUCTION_QUICK_BID_INCREMENTS,
  formatMoney,
  minimumNextBid as sharedMinimumNextBid,
} from '../data/boardData.ts';
import type { Auction } from '../engine/types.ts';

/** Minimum valid next bid: the start bid with no bids yet, else high bid + increment. */
export function minimumNextBid(au: Pick<Auction, 'highBid' | 'highBidderId'> | null | undefined): number {
  return sharedMinimumNextBid(au?.highBid ?? 0, au?.highBidderId ?? null);
}

/** "+50" button: adds AUCTION_BID_STEP to the current field value, capped at the player's cash. */
export function bidPlusAmount(current: number, cash: number): number {
  const base = Number.isFinite(current) ? Math.floor(current) : 0;
  return Math.min(Math.max(0, cash), base + AUCTION_BID_STEP);
}

/** Last stretch of the auction countdown shown as urgent (icon + bold text, never colour alone). */
export const AUCTION_TIMER_URGENT_MS = 5_000;

export interface QuickBidOption {
  increment: number;
  /** Bid amount this button proposes: high bid + increment (never below the minimum next bid). */
  amount: number;
  affordable: boolean;
}

/**
 * Quick-bid buttons (+10/+50/+100 above the current high bid). With no bids yet
 * the "high bid" is 0, so the amounts are the increments themselves (the +10
 * equals the start bid). An option is affordable when the amount fits the
 * bidder's cash; the engine re-validates the bid again at submission.
 */
export function quickBidOptions(highBid: number, cash: number): QuickBidOption[] {
  const base = Number.isFinite(highBid) && highBid > 0 ? Math.floor(highBid) : 0;
  return AUCTION_QUICK_BID_INCREMENTS.map((increment) => {
    const amount = base + increment;
    return { increment, amount, affordable: amount <= cash };
  });
}

/**
 * When the minimum bid changes (someone else bid), reset the field to the new
 * minimum — unless the player is currently typing in it (field focused).
 */
export function syncBidAmount(prevAmount: number, prevMin: number, nextMin: number, fieldFocused: boolean): number {
  if (fieldFocused || prevMin === nextMin) return prevAmount;
  return nextMin;
}

export interface BidCheck {
  amount: number;
  min: number;
  cash: number;
  passed: boolean;
  isHighBidder: boolean;
  bankrupt?: boolean;
}

/**
 * Why this player cannot bid right now, or null when the bid is legal.
 * Mirrors the engine's BID validation order in reduce.ts.
 */
export function bidDisabledReason({ amount, min, cash, passed, isHighBidder, bankrupt = false }: BidCheck): string | null {
  if (bankrupt) return 'You are out of the game';
  if (passed) return 'You already passed on this auction';
  if (isHighBidder) return 'You are already the highest bidder';
  if (!Number.isInteger(amount)) return 'Enter a whole amount';
  if (amount < min) return `Minimum bid is ${formatMoney(min)}`;
  if (amount > cash) return 'You cannot bid more than your cash';
  return null;
}
