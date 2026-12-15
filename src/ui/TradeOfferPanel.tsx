import { formatMoney, getTile } from '../data/boardData.ts';
import { evaluateBotTradeResponse } from '../engine/bots/tradeBot.ts';
import type { Action, GameState, PlayerId } from '../engine/types.ts';

function names(ids: number[]): string {
  return ids.length ? ids.map((id) => getTile(id).name).join(', ') : '—';
}

export function TradeOfferPanel({
  state,
  viewerId,
  allowAll,
  dispatch,
}: {
  state: GameState;
  viewerId: PlayerId;
  allowAll: boolean;
  dispatch: (a: Action) => void;
}) {
  const offer = state.tradeOffer;
  if (!offer) return null;
  const from = state.players.find((p) => p.id === offer.fromId);
  const to = state.players.find((p) => p.id === offer.toId);
  if (!from || !to) return null;

  const canRespond = allowAll || viewerId === offer.toId;
  const canCancel = allowAll || viewerId === offer.fromId;

  // Stingy-monopoly hint: shown only when even the most lenient bot (Casual)
  // would refuse this monopoly gift, so the reason is accurate at any level.
  const stingyHint =
    to.isBot && evaluateBotTradeResponse(state, offer, 'CASUAL').rejectReason === 'monopoly'
      ? 'Not enough for a full set'
      : null;

  return (
    <div className="panel-opaque flex min-h-0 flex-1 flex-col border-gold/40 p-3 text-xs">
      <div className="shrink-0 font-bold text-gold">Open trade offer</div>
      <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto py-1 text-white/80">
        <div>
          <b>{from.name}</b> gives: {names(offer.giveTileIds)}
          {offer.giveCash > 0 ? ` + ${formatMoney(offer.giveCash)}` : ''}
          {offer.giveJailCardIds.length ? ` + ${offer.giveJailCardIds.length} jail card(s)` : ''}
        </div>
        <div>
          <b>{to.name}</b> gives: {names(offer.getTileIds)}
          {offer.getCash > 0 ? ` + ${formatMoney(offer.getCash)}` : ''}
          {offer.getJailCardIds.length ? ` + ${offer.getJailCardIds.length} jail card(s)` : ''}
        </div>
        {offer.clearMortgages && <div className="text-white/50">Mortgages cleared on receipt.</div>}
        {stingyHint && <div className="font-semibold text-amber-200">{stingyHint}.</div>}
      </div>
      <div className="mt-2 flex shrink-0 gap-2 border-t border-white/10 pt-2">
        {canRespond && (
          <>
            <button className="btn-primary min-h-11 flex-1" onClick={() => dispatch({ type: 'ACCEPT_TRADE', playerId: offer.toId })}>
              Accept
            </button>
            <button className="btn-ghost min-h-11 flex-1" onClick={() => dispatch({ type: 'DECLINE_TRADE', playerId: offer.toId })}>
              Decline
            </button>
          </>
        )}
        {!canRespond && canCancel && (
          <button className="btn-ghost min-h-11 flex-1" onClick={() => dispatch({ type: 'CANCEL_TRADE', playerId: offer.fromId })}>
            Cancel offer
          </button>
        )}
      </div>
    </div>
  );
}
