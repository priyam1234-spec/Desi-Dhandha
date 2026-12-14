import { COLOR_GROUP_ORDER, COLOR_GROUPS, DESI_TOKENS, formatMoney, getTile, isOwnable } from '../data/boardData.ts';
import type { ColorGroup } from '../data/boardData.ts';
import { getLegalActions } from '../engine/legal.ts';
import { checkManagePhase, manageBlockReason } from '../engine/manage.ts';
import { OWNABLE_TILE_IDS } from '../engine/rent.ts';
import type { Action, GameState, PlayerId } from '../engine/types.ts';
import { AnimatedCash } from './AnimatedCash.tsx';
import { groupColors, tokens } from '../theme/tokens.ts';

const TOKEN_EMOJI: Record<string, string> = Object.fromEntries(DESI_TOKENS.map((t) => [t.id, t.emoji]));

/** How many tiles on the board belong to each color group (computed once). */
const GROUP_SIZE: Partial<Record<ColorGroup, number>> = {};
for (let i = 0; i < 40; i++) {
  const t = getTile(i);
  if (t.type === 'PROPERTY') {
    const g = (t as { colorGroup: ColorGroup }).colorGroup;
    GROUP_SIZE[g] = (GROUP_SIZE[g] ?? 0) + 1;
  }
}

function swatchColor(tileId: number): string {
  const tile = getTile(tileId);
  if (tile.type === 'PROPERTY') return groupColors[tile.colorGroup];
  if (tile.type === 'RAILWAY') return tokens.colors.swatchRailway;
  return tokens.colors.swatchUtility;
}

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
  onSelect?: (id: number) => void;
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
  const swatch = swatchColor(tileId);

  return (
    <div className="rounded-lg bg-white/5 py-1 pl-2 pr-2" style={{ borderLeft: `3px solid ${swatch}` }}>
      <button className="flex w-full items-center justify-between gap-1 text-left text-xs" onClick={() => onSelect?.(tileId)}>
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: swatch }} />
          <span className="truncate">
            {tile.name}{' '}
            {buildings && (
              <span key={buildingKey} className="animate-pop inline-block">
                {buildings}
              </span>
            )}
          </span>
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

function ColorGroupSection({
  group,
  tiles,
  state,
  viewerId,
  dispatch,
  onSelect,
}: {
  group: ColorGroup;
  tiles: number[];
  state: GameState;
  viewerId: PlayerId;
  dispatch: (a: Action) => void;
  onSelect?: (id: number) => void;
}) {
  const groupInfo = COLOR_GROUPS[group];
  const totalInGroup = GROUP_SIZE[group] ?? tiles.length;
  const ownedCount = tiles.length;
  const isFullSet = ownedCount === totalInGroup && totalInGroup > 0;

  const legal = getLegalActions(state, viewerId);
  const buildableId = tiles.find((id) => legal.some((a) => a.type === 'BUILD' && 'tileId' in a && a.tileId === id));

  return (
    <div className="space-y-2">
      <div className="sticky top-0 z-10 flex items-center justify-between rounded-md bg-[#14141a] px-1 py-0.5">
        <div className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-white/50">
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: groupColors[groupInfo.key] }} />
          {groupInfo.label}
          <span className={isFullSet ? 'text-emerald-300' : 'text-white/40'}>
            ({ownedCount}/{totalInGroup})
          </span>
        </div>
        {isFullSet && buildableId !== undefined && (
          <button
            className="chip bg-emerald-600/80 px-1.5 py-0.5 text-[10px] text-white transition active:scale-90"
            onClick={() => dispatch({ type: 'BUILD', playerId: viewerId, tileId: buildableId })}
          >
            Build set
          </button>
        )}
      </div>
      <div className="space-y-1">
        {tiles.map((id) => (
          <OwnedRow key={id} tileId={id} state={state} viewerId={viewerId} dispatch={dispatch} onSelect={onSelect} />
        ))}
      </div>
    </div>
  );
}

function SetsOverview({ state, viewerId }: { state: GameState; viewerId: PlayerId }) {
  const legal = getLegalActions(state, viewerId);
  const buildable = new Set<ColorGroup>();
  for (const a of legal) {
    if (a.type === 'BUILD' && 'tileId' in a) {
      const t = getTile(a.tileId);
      if (t.type === 'PROPERTY') buildable.add(t.colorGroup);
    }
  }

  return (
    <div className="grid grid-cols-2 gap-1">
      {COLOR_GROUP_ORDER.map((g) => {
        const info = COLOR_GROUPS[g];
        const owned = info.tileIds.filter((id) => state.props[id].ownerId === viewerId).length;
        const complete = owned === info.size;
        const canBuild = buildable.has(g);
        return (
          <div
            key={g}
            className={`flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] ${
              owned > 0 ? 'bg-white/10' : 'bg-white/5 opacity-45'
            } ${canBuild ? 'ring-1 ring-emerald-400' : ''}`}
            title={`${info.label}: ${owned}/${info.size}${canBuild ? ' · ready to build' : ''}`}
          >
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: groupColors[info.key] }} />
            <span className="truncate text-white/70">{info.label}</span>
            <span className={`ml-auto font-semibold ${complete ? 'text-emerald-300' : 'text-white/70'}`}>
              {owned}/{info.size}
            </span>
            {canBuild && <span aria-label="ready to build">🔨</span>}
          </div>
        );
      })}
    </div>
  );
}

export function MyProperties({
  state,
  viewerId,
  dispatch,
  onSelect,
}: {
  state: GameState;
  viewerId: PlayerId;
  dispatch: (a: Action) => void;
  onSelect?: (id: number) => void;
}) {
  const me = state.players.find((p) => p.id === viewerId);
  if (!me) return null;

  const owned = OWNABLE_TILE_IDS.filter((id) => state.props[id].ownerId === viewerId);

  const netWorth =
    me.cash +
    owned.reduce((n, id) => {
      const tile = getTile(id);
      if (!isOwnable(tile)) return n;
      const ps = state.props[id];
      const buildings = ps.buildings === 5 ? 5 : ps.buildings;
      return n + (ps.mortgaged ? 0 : tile.mortgageValue * 2) + buildings * (tile.type === 'PROPERTY' ? tile.houseCost : 0);
    }, 0);

  const colorOf = (id: number) => (getTile(id) as { colorGroup: ColorGroup }).colorGroup;
  const groups = COLOR_GROUP_ORDER.filter((g) => owned.some((id) => getTile(id).type === 'PROPERTY' && colorOf(id) === g));
  const rails = owned.filter((id) => getTile(id).type === 'RAILWAY');
  const utils = owned.filter((id) => getTile(id).type === 'UTILITY');

  return (
    <div className="panel flex min-h-0 flex-1 flex-col gap-2 overflow-hidden p-3">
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

      <div>
        <div className="mb-1 text-[10px] font-bold uppercase tracking-widest text-white/70">Sets</div>
        <SetsOverview state={state} viewerId={viewerId} />
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain pr-1 max-lg:max-h-[60dvh]">
        {owned.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center py-8 text-center text-white/70">
            <div className="mb-2 text-4xl">🏠</div>
            <div className="font-semibold text-white">No properties yet</div>
            <div className="mt-1 text-xs text-white/60">Roll the dice, land on a tile, and buy it!</div>
          </div>
        ) : (
          <>
            {groups.map((g) => (
              <ColorGroupSection
                key={g}
                group={g}
                tiles={owned.filter((id) => getTile(id).type === 'PROPERTY' && colorOf(id) === g)}
                state={state}
                viewerId={viewerId}
                dispatch={dispatch}
                onSelect={onSelect}
              />
            ))}
            {rails.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wide text-white/50">🚆 Railways ({rails.length}/4)</div>
                <div className="space-y-1">
                  {rails.map((id) => (
                    <OwnedRow key={id} tileId={id} state={state} viewerId={viewerId} dispatch={dispatch} onSelect={onSelect} />
                  ))}
                </div>
              </div>
            )}
            {utils.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wide text-white/50">💡 Utilities ({utils.length}/2)</div>
                <div className="space-y-1">
                  {utils.map((id) => (
                    <OwnedRow key={id} tileId={id} state={state} viewerId={viewerId} dispatch={dispatch} onSelect={onSelect} />
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}