import { COLOR_GROUPS, COLOR_GROUP_ORDER, RAILWAY_TILE_IDS, UTILITY_TILE_IDS, formatMoney, getTile } from '../data/boardData.ts';
import { chaosEventById, goSalaryFor } from '../engine/chaos.ts';
import type { DeckName, GameEvent, GameState, PaymentReason } from '../engine/types.ts';
import type { SoundName } from '../utils/soundEffects.ts';

export interface FeedEntry {
  id: number;
  text: string;
  tone: 'neutral' | 'good' | 'bad' | 'jail';
  /** Present for CARD_DRAWN events so the UI can pop the card up. */
  card?: { deck: DeckName; title: string; text: string };
  /** Sound to play when this entry appears. */
  sound?: SoundName;
  /** True when the turn timer auto-played the action behind this entry. */
  autoPlayed?: boolean;
  /** Set on turn-start entries so the UI can ping only the right player. */
  playerId?: string;
}

function amountZeroLabel(eventId: string, name: string): string {
  if (eventId === 'jailbreak' || eventId === 'raid') return name;
  return `${name} lost ${formatMoney(0)}`;
}

const nameOf = (s: GameState, id: string): string => s.players.find((p) => p.id === id)?.name ?? id;

/**
 * When a bot declines a trade that would have handed the proposer a completed
 * group, name that group in plain words ("the Red set" / "all four Railways" /
 * "both Utilities"). The decline event carries no offer terms, so this infers
 * the unique group split between the two players; anything ambiguous or
 * non-monopoly falls back to the generic line.
 */
export function monopolyDeclineGroupLabel(s: GameState, proposerId: string, declinerId: string): string | null {
  const groups: Array<{ tileIds: readonly number[]; label: string }> = [
    ...COLOR_GROUP_ORDER.map((g) => ({ tileIds: COLOR_GROUPS[g].tileIds, label: `the ${COLOR_GROUPS[g].label} set` })),
    { tileIds: RAILWAY_TILE_IDS, label: 'all four Railways' },
    { tileIds: UTILITY_TILE_IDS, label: 'both Utilities' },
  ];
  const matches = groups.filter(({ tileIds }) => {
    const owners = tileIds.map((id) => s.props[id]?.ownerId ?? null);
    if (owners.every((o) => o === proposerId)) return false; // already complete before the trade
    const declinerHolds = owners.includes(declinerId);
    const splitOnly = owners.every((o) => o === proposerId || o === declinerId);
    return declinerHolds && splitOnly;
  });
  return matches.length === 1 ? matches[0].label : null;
}

const PAYMENT_LABELS: Record<PaymentReason, string> = {
  RENT: 'rent',
  TAX: 'tax',
  CARD: 'card',
  BAIL: 'bail',
  INTEREST: 'mortgage interest',
  GO: 'GO salary',
  BUY: 'property purchase',
  AUCTION: 'auction',
  BUILD: 'building',
  SELL: 'building sale',
  MORTGAGE: 'mortgage',
  UNMORTGAGE: 'unmortgage',
  BANKRUPTCY: 'bankruptcy',
  CARD_COLLECT: 'card payout',
  CHAOS: 'chaos',
  TRADE: 'trade',
  JACKPOT: 'Chai Tapri jackpot',
  UNDERDOG: 'underdog boost',
};

// These payments already have their own sound (buy / build / auction), so skip the coin sound.
const SILENT_PAYMENTS = new Set<PaymentReason>(['BUY', 'BUILD', 'AUCTION']);

function paymentSound(reason: PaymentReason, to: string): SoundName | undefined {
  if (reason === 'GO') return 'go';
  if (SILENT_PAYMENTS.has(reason)) return undefined;
  return to === 'BANK' ? 'pay' : 'coin';
}

export function describeEvent(event: GameEvent, s: GameState, index: number): FeedEntry | null {
  const tone = 'neutral' as FeedEntry['tone'];
  switch (event.type) {
    case 'OPENING_ROLLS':
      return { id: index, text: 'Turn order decided by the opening rolls.', tone, sound: 'dice' };
    case 'TURN_STARTED': {
      const name = nameOf(s, event.playerId);
      return {
        id: index,
        text: name === 'You' ? 'Your turn.' : `${name}'s turn.`,
        tone,
        sound: 'turn',
        playerId: event.playerId,
      };
    }
    case 'DICE':
      return {
        id: index,
        text: `${nameOf(s, event.playerId)} rolled ${event.dice[0]} + ${event.dice[1]}${event.doubles ? ' (doubles!)' : ''}.`,
        tone,
        sound: event.purpose === 'UTILITY_RENT' ? 'dice' : undefined,
      };
    case 'MOVED':
      return {
        id: index,
        text: `${nameOf(s, event.playerId)} moved to ${getTile(event.to).name}${event.passedGo ? ' (passed GO, +' + formatMoney(goSalaryFor(s)) + ')' : ''}.`,
        tone,
      };
    case 'PAYMENT':
      if (event.reason === 'CHAOS') return null;
      return {
        id: index,
        text: `${event.from === 'BANK' ? 'Bank' : nameOf(s, event.from)} paid ${
          event.to === 'BANK' ? 'the Bank' : nameOf(s, event.to)
        } ${formatMoney(event.amount)} (${PAYMENT_LABELS[event.reason]}).`,
        tone: event.to === 'BANK' ? 'bad' : 'good',
        sound: paymentSound(event.reason, event.to),
      };
    case 'BOUGHT':
      return {
        id: index,
        text: `${nameOf(s, event.playerId)} bought ${getTile(event.tileId).name} for ${formatMoney(event.price)}.`,
        tone: 'good',
        sound: 'buy',
      };
    case 'AUCTION_STARTED':
      return { id: index, text: `Auction started for ${getTile(event.tileId).name}.`, tone, sound: 'auction' };
    case 'AUCTION_BID':
      return { id: index, text: `${nameOf(s, event.playerId)} bid ${formatMoney(event.amount)}.`, tone, sound: 'bid' };
    case 'AUCTION_WON':
      return {
        id: index,
        text: `${nameOf(s, event.playerId)} won ${getTile(event.tileId).name} for ${formatMoney(event.amount)}.`,
        tone: 'good',
        sound: 'buy',
      };
    case 'AUCTION_NO_SALE':
      return { id: index, text: `No bids for ${getTile(event.tileId).name}; it stays with the Bank.`, tone, sound: 'decline' };
    case 'CARD_DRAWN':
      return {
        id: index,
        text: `${nameOf(s, event.playerId)} drew “${event.title}”.`,
        tone,
        card: { deck: event.deck, title: event.title, text: event.text },
        sound: 'card',
      };
    case 'SENT_TO_JAIL': {
      const name = nameOf(s, event.playerId);
      return {
        id: index,
        text: name === 'You' ? 'You were sent to Thana.' : `${name} was sent to Thana.`,
        tone: 'jail',
        sound: 'jail',
      };
    }
    case 'LEFT_JAIL':
      return { id: index, text: `${nameOf(s, event.playerId)} left Thana (${event.how.toLowerCase()}).`, tone: 'good', sound: 'free' };
    case 'BUILT':
      return {
        id: index,
        text: `${nameOf(s, event.playerId)} built ${event.level === 5 ? 'a hotel' : 'a house'} on ${getTile(event.tileId).name}.`,
        tone: 'good',
        sound: 'build',
      };
    case 'SOLD_BUILDING':
      return { id: index, text: `${nameOf(s, event.playerId)} sold a building on ${getTile(event.tileId).name}.`, tone, sound: 'sell' };
    case 'MORTGAGED':
      return { id: index, text: `${nameOf(s, event.playerId)} mortgaged ${getTile(event.tileId).name}.`, tone, sound: 'mortgage' };
    case 'UNMORTGAGED':
      return {
        id: index,
        text: `${nameOf(s, event.playerId)} cleared the mortgage on ${getTile(event.tileId).name}.`,
        tone: 'good',
        sound: 'free',
      };
    case 'TRADE_PROPOSED':
      return {
        id: index,
        text: `${nameOf(s, event.fromId)} proposed a trade to ${nameOf(s, event.toId)}.`,
        tone,
        sound: 'trade',
      };
    case 'TRADE_EXECUTED':
      return {
        id: index,
        text: `${nameOf(s, event.toId)} accepted ${nameOf(s, event.fromId)}'s trade.`,
        tone: 'good',
        sound: 'trade',
      };
    case 'TRADE_COUNTERED':
      return {
        id: index,
        text: `${nameOf(s, event.fromId)} countered ${nameOf(s, event.toId)}'s trade offer.`,
        tone,
        sound: 'trade',
      };
    case 'TRADE_DECLINED': {
      const declinerId = event.by === 'RECIPIENT' ? event.toId : event.fromId;
      const declinerName = nameOf(s, declinerId);
      switch (event.reason) {
        case 'COUNTERED':
          return null; // the TRADE_COUNTERED line right after it says what happened
        case 'EXPIRED':
          return { id: index, text: `${nameOf(s, event.toId)} didn't respond — the trade offer expired.`, tone: 'bad', sound: 'decline' };
        case 'ASSET_NO_LONGER_VALID':
          return {
            id: index,
            text: `Trade offer withdrawn — a property or cash amount is no longer valid${event.reasonText ? ` (${event.reasonText})` : ''}.`,
            tone: 'bad',
            sound: 'decline',
          };
        case 'BANKRUPTCY':
          return { id: index, text: `${declinerName} went bankrupt — the trade offer was cancelled.`, tone: 'bad', sound: 'decline' };
        case 'PROPOSER_TURN_ENDED':
          return { id: index, text: `${nameOf(s, event.fromId)} ended their turn — the trade offer was withdrawn.`, tone: 'bad', sound: 'decline' };
        case 'PROPOSER_CANCELLED':
          return { id: index, text: `${nameOf(s, event.fromId)} withdrew the trade offer.`, tone: 'bad', sound: 'decline' };
        case 'BOT_DECLINED':
          if (event.reasonText) {
            return { id: index, text: `${declinerName} declined: ${event.reasonText}.`, tone: 'bad', sound: 'decline' };
          }
          break;
        default:
          break;
      }
      if (event.by === 'RECIPIENT' && s.players.find((p) => p.id === declinerId)?.isBot) {
        const groupLabel = monopolyDeclineGroupLabel(s, event.fromId, declinerId);
        if (groupLabel) {
          return {
            id: index,
            text: `${nameOf(s, declinerId)} declined: that would give ${nameOf(s, event.fromId)} ${groupLabel}`,
            tone: 'bad',
            sound: 'decline',
          };
        }
      }
      return {
        id: index,
        text: `${nameOf(s, declinerId)} declined the trade.`,
        tone: 'bad',
        sound: 'decline',
      };
    }
    case 'CHAOS_STARTED': {
      const def = chaosEventById(event.eventId);
      const group = event.eventId === 'festival-rush' && event.groupId ? ` (${COLOR_GROUPS[event.groupId].label})` : '';
      return {
        id: index,
        text: `${def.emoji} ${def.name}${group}: ${def.description} (${event.durationRounds} round${event.durationRounds === 1 ? '' : 's'})`,
        tone,
        sound: 'card',
      };
    }
    case 'CHAOS_ENDED': {
      const def = chaosEventById(event.eventId);
      return { id: index, text: `${def.emoji} ${def.name} has ended.`, tone, sound: 'free' };
    }
    case 'CHAOS_INSTANT': {
      const def = chaosEventById(event.eventId);
      if (event.eventId === 'jugaad-fix' && event.results[0]?.tileId !== undefined) {
        const result = event.results[0];
        const tileId = result.tileId as number;
        return {
          id: index,
          text: `${def.emoji} ${def.name}: ${nameOf(s, result.playerId)}'s ${getTile(tileId).name} is unmortgaged, free!`,
          tone: 'good',
          sound: 'card',
        };
      }
      if (event.eventId === 'wrong-platform' && event.results.length === 2) {
        const [a, b] = event.results;
        const tileOf = (id: string) => getTile(s.players.find((p) => p.id === id)?.position ?? 0).name;
        return {
          id: index,
          text: `${def.emoji} ${def.name}: ${nameOf(s, a.playerId)} and ${nameOf(s, b.playerId)} swapped places (${tileOf(a.playerId)} ↔ ${tileOf(b.playerId)}).`,
          tone: 'neutral',
          sound: 'card',
        };
      }
      if (event.eventId === 'kitty-party') {
        const winner = event.results.find((r) => r.amount > 0);
        const pot = event.results.filter((r) => r.amount > 0).reduce((sum, r) => sum + r.amount, 0);
        return {
          id: index,
          text: winner
            ? `${def.emoji} ${def.name}: everyone chipped in and ${nameOf(s, winner.playerId)} takes the ${formatMoney(pot)} pot!`
            : `${def.emoji} ${def.name}: ${def.description}`,
          tone: winner ? 'good' : 'neutral',
          sound: 'card',
        };
      }
      const parts = event.results.map((result) => {
        const name = nameOf(s, result.playerId);
        if (event.eventId === 'jailbreak' || event.eventId === 'raid' || result.amount === 0)
          return amountZeroLabel(event.eventId, name);
        return result.amount > 0
          ? `${name} +${formatMoney(result.amount)}`
          : `${name} −${formatMoney(-result.amount)}`;
      });
      const suffix =
        event.eventId === 'jailbreak'
          ? ' left Thana.'
          : event.eventId === 'raid'
            ? ' was raided to Thana.'
            : '.';
      const resultTone: FeedEntry['tone'] =
        event.eventId === 'raid'
          ? 'jail'
          : event.eventId === 'jailbreak' || event.results.every((r) => r.amount >= 0)
            ? 'good'
            : event.results.every((r) => r.amount <= 0)
              ? 'bad'
              : 'neutral';
      return {
        id: index,
        text: parts.length > 0 ? `${def.emoji} ${def.name}: ${parts.join(', ')}${suffix}` : `${def.emoji} ${def.name}: ${def.description}`,
        tone: resultTone,
        sound: event.eventId === 'raid' ? 'jail' : 'card',
      };
    }
    case 'DEBT_STARTED':
      return { id: index, text: `${nameOf(s, event.debtorId)} must raise ${formatMoney(event.total)}.`, tone: 'bad', sound: 'debt' };
    case 'BANKRUPT': {
      const name = nameOf(s, event.playerId);
      return { id: index, text: name === 'You' ? 'You are bankrupt!' : `${name} is bankrupt!`, tone: 'bad', sound: 'bankrupt' };
    }
    case 'GAME_OVER': {
      const ids = event.winnerIds ?? (event.winnerId ? [event.winnerId] : []);
      if (ids.length === 0) return { id: index, text: 'Game over!', tone: 'good', sound: 'win' };
      if (ids.length > 1) {
        return {
          id: index,
          text: `Game over — ${ids.map((id) => nameOf(s, id)).join(' & ')} tie!`,
          tone: 'good',
          sound: 'win',
        };
      }
      const name = nameOf(s, ids[0]);
      return { id: index, text: name === 'You' ? 'You win the game! 🎉' : `${name} wins the game! 🎉`, tone: 'good', sound: 'win' };
    }
    default:
      return null;
  }
}