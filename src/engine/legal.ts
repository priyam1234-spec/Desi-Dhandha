import { ZAMANAT_FEE, getTile } from '../data/boardData.ts';
import type { OwnableTile } from '../data/boardData.ts';
import { checkBuild, checkMortgage, checkSell, checkUnmortgage } from './manage.ts';
import { OWNABLE_TILE_IDS } from './rent.ts';
import { AUCTION_MIN_INCREMENT, AUCTION_START_BID } from '../data/boardData.ts';
import type { Action, GameState, PlayerId } from './types.ts';

/**
 * Every action `playerId` may legally take right now. Bots choose only from this list.
 * BID is listed once at the minimum legal amount; bots may bid higher (up to their cash).
 */
export function getLegalActions(s: GameState, playerId: PlayerId): Action[] {
  const player = s.players.find((p) => p.id === playerId);
  if (!player || player.bankrupt || s.phase.kind === 'GAME_OVER') return [];
  const out: Action[] = [];
  const isCur = s.players[s.currentIdx].id === playerId;
  const ph = s.phase;

  switch (ph.kind) {
    case 'AWAIT_ROLL':
      if (isCur) {
        out.push({ type: 'ROLL_DICE', playerId });
        if (player.inJail && player.cash >= ZAMANAT_FEE) out.push({ type: 'PAY_BAIL', playerId });
        if (player.inJail && player.jailCards.length > 0) out.push({ type: 'USE_JAIL_CARD', playerId });
      }
      break;
    case 'AWAIT_BUY':
      if (isCur) {
        if (player.cash >= (getTile(ph.tileId) as OwnableTile).price) out.push({ type: 'BUY', playerId });
        out.push({ type: 'PASS_BUY', playerId });
      }
      break;
    case 'AUCTION': {
      const au = s.auction;
      if (au && !au.passed.includes(playerId)) {
        const min = au.highBidderId ? au.highBid + AUCTION_MIN_INCREMENT : AUCTION_START_BID;
        if (au.highBidderId !== playerId && player.cash >= min) out.push({ type: 'BID', playerId, amount: min });
        out.push({ type: 'AUCTION_PASS', playerId });
      }
      break;
    }
    case 'DEBT':
      if (s.debtQueue[0]?.debtorId === playerId) out.push({ type: 'DECLARE_BANKRUPTCY', playerId });
      break;
    case 'AWAIT_END':
      if (isCur) out.push({ type: 'END_TURN', playerId });
      break;
    default:
      break;
  }

  for (const tileId of OWNABLE_TILE_IDS) {
    if (s.props[tileId].ownerId !== playerId) continue;
    if (!checkBuild(s, playerId, tileId)) out.push({ type: 'BUILD', playerId, tileId });
    if (!checkSell(s, playerId, tileId)) out.push({ type: 'SELL_BUILDING', playerId, tileId });
    if (!checkMortgage(s, playerId, tileId)) out.push({ type: 'MORTGAGE', playerId, tileId });
    if (!checkUnmortgage(s, playerId, tileId)) out.push({ type: 'UNMORTGAGE', playerId, tileId });
  }

  if (s.tradeOffer && (ph.kind === 'AWAIT_ROLL' || ph.kind === 'AWAIT_END' || ph.kind === 'AWAIT_BUY')) {
    if (s.tradeOffer.toId === playerId) {
      out.push({ type: 'ACCEPT_TRADE', playerId });
      out.push({ type: 'DECLINE_TRADE', playerId });
    }
    if (s.tradeOffer.fromId === playerId) out.push({ type: 'CANCEL_TRADE', playerId });
  }
  return out;
}
