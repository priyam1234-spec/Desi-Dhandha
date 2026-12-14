import { useState } from 'react';
import { COLOR_GROUP_ORDER, COLOR_GROUPS, DESI_TOKENS, formatMoney, getTile } from '../data/boardData.ts';
import { colorName } from '../data/colorNames.ts';
import type { ColorGroup } from '../data/boardData.ts';
import { OWNABLE_TILE_IDS } from '../engine/rent.ts';
import type { Action, GameState, PlayerId } from '../engine/types.ts';
import { TradeBuilder } from './TradeBuilder.tsx';
import { groupColors } from '../theme/tokens.ts';

const TOKEN_EMOJI: Record<string, string> = Object.fromEntries(DESI_TOKENS.map((t) => [t.id, t.emoji]));

export function OpponentDrawer({
  state,
  viewerId,
  partnerId,
  dispatch,
  onClose,
}: {
  state: GameState;
  viewerId: PlayerId;
  partnerId: PlayerId;
  dispatch: (a: Action) => void;
  onClose: () => void;
}) {
  const [building, setBuilding] = useState(false);
  const partner = state.players.find((p) => p.id === partnerId);
  if (!partner) return null;

  const owned = OWNABLE_TILE_IDS.filter((id) => state.props[id].ownerId === partnerId);
  const canPropose =
    !partner.bankrupt &&
    !state.tradeOffer &&
    state.phase.kind !== 'AUCTION' &&
    state.phase.kind !== 'DEBT' &&
    state.phase.kind !== 'RESOLVING' &&
    (state.houseRules.tradingAnytime || state.players[state.currentIdx].id === viewerId);

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/50" onClick={onClose} />
      <aside className="animate-modal-in fixed right-0 top-0 z-40 flex h-full w-full max-w-sm flex-col gap-3 overflow-y-auto border-l border-white/10 bg-feltdark p-4 shadow-2xl">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-3xl">{TOKEN_EMOJI[partner.tokenId] ?? '🔘'}</div>
            <div className="text-lg font-bold" style={{ color: partner.color }} title={`${partner.name} (${colorName(partner.color)})`}>
              {partner.name} {partner.isBot ? '🤖' : ''}
            </div>
            <div className="text-xs text-white/50">
              {formatMoney(partner.cash)} · {owned.length} properties{partner.inJail ? ' · 🚔 In Thana' : ''}
            </div>
          </div>
          <button className="text-white/50 hover:text-white" onClick={onClose} aria-label="Close opponent panel">
            ✕
          </button>
        </div>

        <button className="btn-primary" disabled={!canPropose} onClick={() => setBuilding(true)}>
          Propose Trade
        </button>
        {!canPropose && (
          <div className="text-[11px] text-white/40">
            {state.tradeOffer ? 'Finish the open offer first.' : 'Trades can only be proposed on your own turn.'}
          </div>
        )}

        <div className="space-y-2">
          {owned.length === 0 && <div className="text-xs text-white/40">No properties.</div>}
          {COLOR_GROUP_ORDER.filter((g) => owned.some((id) => getTile(id).type === 'PROPERTY' && (getTile(id) as { colorGroup: ColorGroup }).colorGroup === g)).map((g) => (
            <div key={g}>
              <div className="mb-1 flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-white/50">
                <span className="inline-block h-2 w-2 rounded-full" style={{ background: groupColors[g] }} />
                {COLOR_GROUPS[g].label}
              </div>
              {owned
                .filter((id) => getTile(id).type === 'PROPERTY' && (getTile(id) as { colorGroup: ColorGroup }).colorGroup === g)
                .map((id) => (
                  <div key={id} className="flex items-center justify-between rounded-lg bg-white/5 px-2 py-1 text-xs">
                    <span className="truncate">{getTile(id).name}</span>
                    <span className="text-white/60">
                      {state.props[id].buildings === 5 ? '🏨' : state.props[id].buildings > 0 ? `🏠×${state.props[id].buildings}` : ''}
                      {state.props[id].mortgaged ? ' M' : ''}
                    </span>
                  </div>
                ))}
            </div>
          ))}
          {owned
            .filter((id) => getTile(id).type !== 'PROPERTY')
            .map((id) => (
              <div key={id} className="flex items-center justify-between rounded-lg bg-white/5 px-2 py-1 text-xs">
                <span className="truncate">
                  {getTile(id).type === 'RAILWAY' ? '🚆' : '💡'} {getTile(id).name}
                </span>
                <span className="text-white/60">{state.props[id].mortgaged ? 'M' : ''}</span>
              </div>
            ))}
        </div>
      </aside>

      {building && (
        <TradeBuilder
          state={state}
          viewerId={viewerId}
          partnerId={partnerId}
          dispatch={dispatch}
          onClose={() => setBuilding(false)}
        />
      )}
    </>
  );
}
