import { COLOR_GROUP_ORDER, COLOR_GROUPS, DESI_TOKENS, formatMoney, getTile, isOwnable } from '../data/boardData.ts';
import type { ColorGroup } from '../data/boardData.ts';
import { getLegalActions } from '../engine/legal.ts';
import { checkManagePhase, manageBlockReason } from '../engine/manage.ts';
import { OWNABLE_TILE_IDS } from '../engine/rent.ts';
import type { Action, GameState, PlayerId } from '../engine/types.ts';
import { AnimatedCash } from './AnimatedCash.tsx';
import { groupColors } from '../theme/tokens.ts';

const TOKEN_EMOJI: Record<string, string> = Object.fromEntries(DESI_TOKENS.map((t) => [t.id, t.emoji]));

function OwnedRow({
  tileId,
  state,
  viewerId,
  dispatch,
  onSelect,
}: {
  tileId: number;
  state: GameState;
  viewerId: PlayerId;
  dispatch: (a: Action) => void;
  onSelect: (id: number) => void;
}) {
  const tile = getTile(tileId);
  const ps = state.props[tileId];
  const legal = getLegalActions(state, viewerId);
  const can = (t: Action['type']) => legal.some((a) => a.type === t && 'tileId' in a && a.tileId === tileId);
  const buildings = ps.buildings === 5 ? '🏨' : ps.buildings > 0 ? `🏠×${ps.buildings}` : '';
  const buildingKey = ps.buildings;
  const buildReason =
    tile.type === 'PROPERTY' && !can('BUILD') && checkManagePhase(state, viewerId, 'BUILD') === null
      ? manageBlockReason(state, viewerId, tileId, 'BUILD')
      : null;
  const mortgageReason =
    !ps.mortgaged && !can('MORTGAGE') && checkManagePhase(state, viewerId, 'MORTGAGE') === null
      ? manageBlockReason(state, viewerId, tileId, 'MORTGAGE')
      : null;

  return (
    <div className="rounded-lg bg-white/5 px-2 py-1">
      <button className="flex w-full items-center justify-between gap-1 text-left text-xs" onClick={() => onSelect(tileId)}>
        <span className="truncate">
          {tile.name}{' '}
          {buildings && (
            <span key={buildingKey} className="animate-pop inline-block">
              {buildings}
            </span>
          )}
        </span>
        {ps.mortgaged && <span className="chip bg-amber-500/20 text-amber-200">M</span>}
      </button>
      <div className="mt-1 flex flex-wrap gap-1">
        {can('BUILD') ? (
          <button className="chip bg-emerald-600/80 text-white transition active:scale-90" onClick={() => dispatch({ type: 'BUILD', playerId: viewerId, tileId })}>
            Build
          </button>
        ) : buildReason ? (
          <button disabled className="chip bg-emerald-600/40 text-white/60">
            Build
          </button>
        ) : null}
        {can('SELL_BUILDING') && (
          <button className="chip bg-orange-600/80 text-white transition active:scale-90" onClick={() => dispatch({ type: 'SELL_BUILDING', playerId: viewerId, tileId })}>
            Sell
          </button>
        )}
        {can('MORTGAGE') ? (
          <button className="chip bg-amber-600/80 text-white transition active:scale-90" onClick={() => dispatch({ type: 'MORTGAGE', playerId: viewerId, tileId })}>
            Mortgage
          </button>
        ) : mortgageReason ? (
          <button disabled className="chip bg-amber-600/40 text-white/60">
            Mortgage
          </button>
        ) : null}
        {can('UNMORTGAGE') && (
          <button className="chip bg-sky-600/80 text-white transition active:scale-90" onClick={() => dispatch({ type: 'UNMORTGAGE', playerId: viewerId, tileId })}>
            Unmortgage
          </button>
        )}
        {buildReason ? <p className="basis-full text-[10px] leading-4 text-amber-200/90">{buildReason}</p> : null}
        {mortgageReason ? <p className="basis-full text-[10px] leading-4 text-amber-200/90">{mortgageReason}</p> : null}
      </div>
    </div>
  );
}

export function HUD({
  state,
  viewerId,
  dispatch,
  onSelect,
}: {
  state: GameState;
  viewerId: PlayerId;
  dispatch: (a: Action) => void;
  onSelect: (id: number) => void;
}) {
  const me = state.players.find((p) => p.id === viewerId);
  if (!me) return null;

  const owned = OWNABLE_TILE_IDS.filter((id) => state.props[id].ownerId === viewerId);
  const groups = COLOR_GROUP_ORDER.filter((g) => owned.some((id) => getTile(id).type === 'PROPERTY' && (getTile(id) as { colorGroup: ColorGroup }).colorGroup === g));
  const rails = owned.filter((id) => getTile(id).type === 'RAILWAY');
  const utils = owned.filter((id) => getTile(id).type === 'UTILITY');

  const netWorth =
    me.cash +
    owned.reduce((n, id) => {
      const tile = getTile(id);
      if (!isOwnable(tile)) return n;
      const ps = state.props[id];
      const buildings = ps.buildings === 5 ? 5 : ps.buildings;
      return n + (ps.mortgaged ? 0 : tile.mortgageValue * 2) + buildings * (tile.type === 'PROPERTY' ? tile.houseCost : 0);
    }, 0);

  return (
    <div className="panel flex h-full flex-col gap-2 overflow-hidden p-3">
      <div className="flex items-center gap-2">
        <span className="text-2xl">{TOKEN_EMOJI[me.tokenId] ?? '🔘'}</span>
        <div className="min-w-0">
          <div className="truncate font-bold" style={{ color: me.color }}>
            {me.name} {me.isBot ? '🤖' : ''}
          </div>
          <div className="text-[11px] text-white/50">
            {me.inJail ? 'In Jail' : 'Free'} · {me.jailCards.length} jail card(s)
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 text-center">
        <div className="rounded-xl bg-black/30 p-2">
          <div className="text-[10px] uppercase tracking-widest text-white/40">Cash</div>
          <AnimatedCash value={me.cash} className="text-lg font-extrabold text-gold" />
        </div>
        <div className="rounded-xl bg-black/30 p-2">
          <div className="text-[10px] uppercase tracking-widest text-white/40">Net worth</div>
          <div key={netWorth} className="animate-cash-flash text-lg font-extrabold text-emerald-300">
            {formatMoney(netWorth)}
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
        {owned.length === 0 && <div className="text-xs text-white/40">No properties yet. Roll and buy!</div>}
        {groups.map((g) => (
          <div key={g}>
            <div className="mb-1 flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-white/50">
              <span className="inline-block h-2 w-2 rounded-full" style={{ background: groupColors[g] }} />
              {COLOR_GROUPS[g].label}
            </div>
            <div className="space-y-1">
              {owned
                .filter((id) => getTile(id).type === 'PROPERTY' && (getTile(id) as { colorGroup: ColorGroup }).colorGroup === g)
                .map((id) => (
                  <OwnedRow key={id} tileId={id} state={state} viewerId={viewerId} dispatch={dispatch} onSelect={onSelect} />
                ))}
            </div>
          </div>
        ))}
        {rails.length > 0 && (
          <div>
            <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-white/50">🚆 Railways</div>
            {rails.map((id) => (
              <OwnedRow key={id} tileId={id} state={state} viewerId={viewerId} dispatch={dispatch} onSelect={onSelect} />
            ))}
          </div>
        )}
        {utils.length > 0 && (
          <div>
            <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-white/50">💡 Utilities</div>
            {utils.map((id) => (
              <OwnedRow key={id} tileId={id} state={state} viewerId={viewerId} dispatch={dispatch} onSelect={onSelect} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
