import {
  COLOR_GROUPS,
  RAILWAY_RENT,
  UTILITY_MULTIPLIERS,
  formatMoney,
  getTile,
  isOwnable,
} from '../data/boardData.ts';
import type { GameState, PlayerId } from '../engine/types.ts';
import { tileColor } from './DeedPreview.tsx';
import { tokens } from '../theme/tokens.ts';

const LOW_BALANCE = 100;
const FS = 'clamp(9px, 1.4cqw, 15px)';
const RENT_LABELS = ['Rent', '1 house', '2 houses', '3 houses', '4 houses', 'Hotel'];
const STATION_LABELS = ['1 station', '2 stations', '3 stations', '4 stations'];

interface BuyDeedCardProps {
  tileId: number;
  state: GameState;
  viewerId: PlayerId;
}

export function BuyDeedCard({ tileId, state, viewerId }: BuyDeedCardProps) {
  const tile = getTile(tileId);
  if (!isOwnable(tile)) return null;

  const me = state.players.find((p) => p.id === viewerId);
  if (!me) return null;

  const after = me.cash - tile.price;
  const low = after < 0 || after < LOW_BALANCE;
  const strip = tileColor(tile) ?? 'var(--gold)';

  const rows: Array<{ label: string; value: string }> = [];
  let setLine: string | null = null;

  if (tile.type === 'PROPERTY') {
    tile.rent.forEach((rent, i) => rows.push({ label: RENT_LABELS[i], value: formatMoney(rent) }));
    const info = COLOR_GROUPS[tile.colorGroup];
    const owned = info.tileIds.filter((id) => state.props[id].ownerId === viewerId).length;
    if (owned > 0) setLine = `You own ${owned} of ${info.tileIds.length} in this set`;
  } else if (tile.type === 'RAILWAY') {
    RAILWAY_RENT.forEach((rent, i) => rows.push({ label: STATION_LABELS[i], value: formatMoney(rent) }));
  } else {
    UTILITY_MULTIPLIERS.forEach((mult, i) =>
      rows.push({ label: i === 0 ? '1 owned' : 'Both owned', value: `${mult}× dice` }),
    );
  }

  return (
    <div
      className="buy-deed-card animate-pop w-full max-w-xs overflow-hidden rounded-xl border text-left"
      style={{
        fontSize: FS,
        lineHeight: 1.25,
        borderColor: 'var(--border-strong)',
        background: 'linear-gradient(160deg, rgba(28,28,33,0.92), rgba(8,8,10,0.96))',
        color: 'var(--ink)',
        boxShadow: 'var(--shadow-soft)',
      }}
    >
      <div style={{ height: 'clamp(4px, 0.9cqw, 9px)', background: strip }} />
      <div className="flex items-baseline justify-between gap-2 px-2 pt-1">
        <span className="min-w-0 truncate font-extrabold" style={{ color: 'var(--ink)' }}>
          {tile.name}
        </span>
        <span className="shrink-0 font-bold text-gold">{formatMoney(tile.price)}</span>
      </div>

      <div className="mt-1 space-y-0.5 px-2">
        {rows.map((r) => (
          <div key={r.label} className="flex items-baseline justify-between gap-2">
            <span style={{ color: 'var(--ink-muted)' }}>{r.label}</span>
            <span className="font-semibold" style={{ color: 'var(--ink)' }}>
              {r.value}
            </span>
          </div>
        ))}
      </div>

      <div className="mt-1 border-t px-2 py-1" style={{ borderColor: 'var(--border-soft)' }}>
        {tile.type === 'PROPERTY' && (
          <>
            <div className="flex items-baseline justify-between gap-2">
              <span style={{ color: 'var(--ink-muted)' }}>House cost</span>
              <span className="font-semibold" style={{ color: 'var(--ink)' }}>
                {formatMoney(tile.houseCost)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span style={{ color: 'var(--ink-muted)' }}>Mortgage</span>
              <span className="font-semibold" style={{ color: 'var(--ink)' }}>
                {formatMoney(tile.mortgageValue)}
              </span>
            </div>
          </>
        )}
        {setLine && <div className="mt-0.5 font-semibold text-gold">{setLine}</div>}
        <div
          className="mt-0.5 flex items-baseline justify-between gap-2 font-semibold"
          style={{ color: low ? tokens.colors.dangerLight : 'var(--ink)' }}
        >
          <span>Cash after buying</span>
          <span>{formatMoney(after)}</span>
        </div>
      </div>
    </div>
  );
}
