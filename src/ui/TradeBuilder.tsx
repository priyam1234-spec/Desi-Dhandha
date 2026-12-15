import { useMemo, useState } from 'react';
import { COLOR_GROUPS, DESI_TOKENS, MORTGAGE_INTEREST_RATE, formatMoney, getTile, isOwnable } from '../data/boardData.ts';
import { OWNABLE_TILE_IDS } from '../engine/rent.ts';
import { tradeCompletesSet } from '../engine/tradeSets.ts';
import type { Action, GameState, PlayerId, TradeOffer, TradeProposal } from '../engine/types.ts';

const TOKEN_EMOJI: Record<string, string> = Object.fromEntries(DESI_TOKENS.map((t) => [t.id, t.emoji]));

function tradable(s: GameState, playerId: PlayerId): number[] {
  return OWNABLE_TILE_IDS.filter((id) => {
    if (s.props[id].ownerId !== playerId) return false;
    const tile = getTile(id);
    if (tile.type === 'PROPERTY' && COLOR_GROUPS[tile.colorGroup].tileIds.some((g) => s.props[g].buildings > 0)) return false;
    return true;
  });
}

function PropertyPick({
  state,
  ids,
  selected,
  onToggle,
}: {
  state: GameState;
  ids: number[];
  selected: number[];
  onToggle: (id: number) => void;
}) {
  return (
    <div className="max-h-32 space-y-1 overflow-y-auto pr-1">
      {ids.length === 0 && <div className="text-[11px] text-white/40">Nothing tradable.</div>}
      {ids.map((id) => {
        const tile = getTile(id);
        const ps = state.props[id];
        return (
          <label key={id} className="flex cursor-pointer items-center gap-2 rounded-lg bg-white/5 px-2 py-1 text-xs">
            <input type="checkbox" checked={selected.includes(id)} onChange={() => onToggle(id)} className="accent-yellow-400" />
            <span className="flex-1 truncate">{tile.name}</span>
            <span className="text-white/50">{formatMoney(isOwnable(tile) ? tile.price : 0)}</span>
            {ps.mortgaged && <span className="text-amber-300">M</span>}
          </label>
        );
      })}
    </div>
  );
}

export function TradeBuilder({
  state,
  viewerId,
  partnerId,
  dispatch,
  onClose,
  initialOffer,
  mode = 'PROPOSE',
}: {
  state: GameState;
  viewerId: PlayerId;
  partnerId: PlayerId;
  dispatch: (a: Action) => void;
  onClose: () => void;
  /** Pre-filled terms (counter-offer: the open offer mirrored from the responder's side). */
  initialOffer?: TradeProposal;
  mode?: 'PROPOSE' | 'COUNTER';
}) {
  const me = state.players.find((p) => p.id === viewerId)!;
  const partner = state.players.find((p) => p.id === partnerId)!;
  const mine = useMemo(() => tradable(state, viewerId), [state, viewerId]);
  const theirs = useMemo(() => tradable(state, partnerId), [state, partnerId]);
  const [give, setGive] = useState<number[]>(initialOffer?.giveTileIds ?? []);
  const [get, setGet] = useState<number[]>(initialOffer?.getTileIds ?? []);
  const [giveCash, setGiveCash] = useState(initialOffer?.giveCash ?? 0);
  const [getCash, setGetCash] = useState(initialOffer?.getCash ?? 0);
  const [giveCards, setGiveCards] = useState<string[]>(initialOffer?.giveJailCardIds ?? []);
  const [getCards, setGetCards] = useState<string[]>(initialOffer?.getJailCardIds ?? []);
  const [clearMortgages, setClearMortgages] = useState(initialOffer?.clearMortgages ?? false);

  const toggle = (list: number[], setList: (v: number[]) => void, id: number) =>
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const toggleCard = (list: string[], setList: (v: string[]) => void, id: string) =>
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const giveCashClamped = Math.max(0, Math.min(me.cash, Math.floor(giveCash) || 0));
  const getCashClamped = Math.max(0, Math.min(partner.cash, Math.floor(getCash) || 0));
  const isEmpty =
    give.length === 0 &&
    get.length === 0 &&
    giveCards.length === 0 &&
    getCards.length === 0 &&
    giveCashClamped === 0 &&
    getCashClamped === 0;

  const submit = () => {
    if (isEmpty) return;
    const offer: TradeProposal = {
      toId: partnerId,
      giveTileIds: give,
      getTileIds: get,
      giveCash: giveCashClamped,
      getCash: getCashClamped,
      giveJailCardIds: giveCards,
      getJailCardIds: getCards,
      clearMortgages,
    };
    dispatch(
      mode === 'COUNTER'
        ? { type: 'COUNTER_TRADE', playerId: viewerId, offer }
        : { type: 'PROPOSE_TRADE', playerId: viewerId, offer },
    );
    onClose();
  };

  const hypothetical: TradeOffer = {
    id: 0,
    fromId: viewerId,
    toId: partnerId,
    giveTileIds: give,
    getTileIds: get,
    giveCash: giveCashClamped,
    getCash: getCashClamped,
    giveJailCardIds: giveCards,
    getJailCardIds: getCards,
    clearMortgages,
  };
  const myImpact = tradeCompletesSet(state, hypothetical, viewerId);
  const partnerImpact = tradeCompletesSet(state, hypothetical, partnerId);
  const fmtSet = (c: { kind: string; label: string }) => (c.kind === 'COLOUR' ? `${c.label} set` : c.label);
  const impactLine = (name: string, impact: typeof myImpact) =>
    impact.completes.length > 0 || impact.unblocksBuilding.length > 0 ? (
      <div className="text-[11px] text-white/70">
        {impact.completes.length > 0 && (
          <span>✅ {name} completes: {impact.completes.map(fmtSet).join(', ')}. </span>
        )}
        {impact.unblocksBuilding.length > 0 && (
          <span>🏠 Building unblocked: {impact.unblocksBuilding.map(fmtSet).join(', ')}.</span>
        )}
      </div>
    ) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3" onClick={onClose}>
        <div className="animate-modal-in panel max-h-[90vh] w-full max-w-2xl overflow-y-auto p-4" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-lg font-bold text-gold">{mode === 'COUNTER' ? 'Counter-offer' : 'Trade builder'}</h3>
          <button className="text-white/50 hover:text-white" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <div className="mb-1 text-xs font-bold text-white/70">
              {TOKEN_EMOJI[me.tokenId]} You give · {formatMoney(me.cash)}
            </div>
            <PropertyPick state={state} ids={mine} selected={give} onToggle={(id) => toggle(give, setGive, id)} />
            <label className="mt-2 block text-[11px] text-white/50">Cash you pay</label>
            <input
              type="number"
              min={0}
              max={me.cash}
              value={giveCash}
              onChange={(e) => setGiveCash(Number(e.target.value))}
              className="w-full rounded-lg border border-white/20 bg-black/40 px-2 py-1 text-sm"
            />
            {me.jailCards.length > 0 && (
              <div className="mt-2 text-[11px] text-white/60">
                Thana cards:
                {me.jailCards.map((id) => (
                  <label key={id} className="ml-2 inline-flex items-center gap-1">
                    <input type="checkbox" checked={giveCards.includes(id)} onChange={() => toggleCard(giveCards, setGiveCards, id)} className="accent-yellow-400" />
                    🎟️
                  </label>
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="mb-1 text-xs font-bold text-white/70">
              {TOKEN_EMOJI[partner.tokenId]} {partner.name} gives · {formatMoney(partner.cash)}
            </div>
            <PropertyPick state={state} ids={theirs} selected={get} onToggle={(id) => toggle(get, setGet, id)} />
            <label className="mt-2 block text-[11px] text-white/50">Cash they pay</label>
            <input
              type="number"
              min={0}
              max={partner.cash}
              value={getCash}
              onChange={(e) => setGetCash(Number(e.target.value))}
              className="w-full rounded-lg border border-white/20 bg-black/40 px-2 py-1 text-sm"
            />
            {partner.jailCards.length > 0 && (
              <div className="mt-2 text-[11px] text-white/60">
                Thana cards:
                {partner.jailCards.map((id) => (
                  <label key={id} className="ml-2 inline-flex items-center gap-1">
                    <input type="checkbox" checked={getCards.includes(id)} onChange={() => toggleCard(getCards, setGetCards, id)} className="accent-yellow-400" />
                    🎟️
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>

        <label className="mt-3 flex items-center gap-2 text-xs text-white/70">
          <input type="checkbox" checked={clearMortgages} onChange={(e) => setClearMortgages(e.target.checked)} className="accent-yellow-400" />
          Clear received mortgages now (pay full unmortgage cost instead of {Math.round(MORTGAGE_INTEREST_RATE * 100)}% interest)
        </label>

        {impactLine('You', myImpact)}
        {impactLine(partner.name, partnerImpact)}
        {isEmpty && (
          <div className="mt-2 text-[11px] text-white/50">
            Choose at least one property, Thana card or cash amount to send {mode === 'COUNTER' ? 'a counter-offer' : 'an offer'}.
          </div>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" disabled={isEmpty} onClick={submit}>
            {mode === 'COUNTER' ? 'Send counter-offer' : 'Send offer'}
          </button>
        </div>
      </div>
    </div>
  );
}
