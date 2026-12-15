import type { CSSProperties } from 'react';
import { RAILWAY_RENT, UTILITY_MULTIPLIERS, formatMoney, getTile, isOwnable } from '../data/boardData.ts';
import type { BoardTile } from '../data/boardData.ts';
import { chaosRentNote } from '../engine/chaos.ts';
import { mutatorRentNotes } from '../engine/mutators.ts';
import { applyAllRentMultipliers, totalRentMultiplier } from '../engine/rent.ts';
import type { GameState } from '../engine/types.ts';
import { tileColor } from './DeedPreview.tsx';
import { groupMarkers, tokens } from '../theme/tokens.ts';
import { tileDisplayName } from '../utils/tileDisplayName.ts';

const ICONS: Record<string, string> = {
  go: '➡️',
  jail: '🚔',
  parking: '🅿️',
  police: '👮',
  chance: '❓',
  chest: '🎁',
  train: '🚆',
  bulb: '💡',
  tap: '🚰',
  tax: '🧾',
  luxury: '💎',
};

// Tile display names come from tileDisplayName (shared with the 3D board),
// keyed by tile id — never re-declare short names here.

const CORNER_LABEL: Record<number, string[]> = {
  0: ['GO'],
  10: ['Just', 'Visiting'],
  20: ['Free', 'Parking'],
  30: ['Go To', 'Jail'],
};

const RENT_LABELS = ['Rent', '1 house', '2 houses', '3 houses', '4 houses', 'Hotel'];

// Band marker text is dark on the light groups, ivory on the dark ones.
const LIGHT_MARKER_GROUPS = new Set(['LIGHT_BLUE', 'YELLOW', 'ORANGE']);

// Text sizes (all scale with the board width); at most two on a tile: name + price.
const NAME_FS = 'clamp(6px, 1.35cqw, 16px)';
const PRICE_FS = 'clamp(6.5px, 1.4cqw, 15px)';
const ICON_FS = 'clamp(7px, 1.8cqw, 20px)';
const BIG_ICON_FS = 'clamp(15px, 4cqw, 40px)';
const CORNER_ICON_FS = 'clamp(16px, 4.2cqw, 48px)';
const CORNER_FS = 'clamp(9px, 2.1cqw, 24px)';

type Side = 'corner' | 'bottom' | 'left' | 'top' | 'right';

function sideOf(id: number): Side {
  if (id % 10 === 0) return 'corner';
  if (id < 10) return 'bottom';
  if (id < 20) return 'left';
  if (id < 30) return 'top';
  return 'right';
}

/** Where the hover card appears, so it never runs off the board edge. */
function tipPosition(id: number): string {
  if (id === 0) return 'bottom-full right-0 mb-1';
  if (id < 10) return 'bottom-full left-1/2 -translate-x-1/2 mb-1';
  if (id === 10) return 'bottom-full left-0 mb-1';
  if (id < 20) return 'left-full top-1/2 -translate-y-1/2 ml-1';
  if (id === 20) return 'top-full left-0 mt-1';
  if (id < 30) return 'top-full left-1/2 -translate-x-1/2 mt-1';
  if (id === 30) return 'top-full right-0 mt-1';
  return 'right-full top-1/2 -translate-y-1/2 mr-1';
}

export function TipBody({ tile, state }: { tile: BoardTile; state?: GameState }) {
  const rentNote = state ? chaosRentNote(state, tile.id, tile.type === 'PROPERTY' ? 1 : undefined) : null;
  const extraNotes = state ? mutatorRentNotes(state, tile.id) : [];
  const notes = [
    ...(rentNote ? [rentNote] : []),
    ...extraNotes,
  ];
  if (tile.type === 'PROPERTY') {
    return (
      <>
        <div className="text-white/70">Price {formatMoney(tile.price)} · Mortgage {formatMoney(tile.mortgageValue)}</div>
        <div className="mt-1 grid grid-cols-[1fr_auto] gap-x-3">
          {tile.rent.map((r, i) => (
            <div key={i} className="contents">
              <span className="text-white/60">{RENT_LABELS[i]}</span>
              <span className="text-right font-semibold">{formatMoney(state ? applyAllRentMultipliers(state, tile.id, r, i) : r)}</span>
            </div>
          ))}
        </div>
        <div className="mt-1 text-white/60">House cost {formatMoney(tile.houseCost)}</div>
        {notes.map((note) => (
          <div key={note} className="mt-1 rounded-lg bg-gold/15 px-2 py-1 text-[11px] text-gold">{note}</div>
        ))}
      </>
    );
  }
  if (tile.type === 'RAILWAY') {
    return (
      <>
        <div className="text-white/70">Price {formatMoney(tile.price)}</div>
        {RAILWAY_RENT.map((r, i) => (
          <div key={i} className="text-white/80">
            {i + 1} owned: {formatMoney(state ? applyAllRentMultipliers(state, tile.id, r) : r)}
          </div>
        ))}
        {notes.map((note) => (
          <div key={note} className="mt-1 rounded-lg bg-gold/15 px-2 py-1 text-[11px] text-gold">{note}</div>
        ))}
      </>
    );
  }
  if (tile.type === 'UTILITY') {
    const totalMultiplier = state ? totalRentMultiplier(state, tile.id) : 1;
    const fmt = (n: number) => Math.round(n * 100) / 100;
    return (
      <>
        <div className="text-white/70">Price {formatMoney(tile.price)}</div>
        <div className="text-white/80">1 owned: {fmt(UTILITY_MULTIPLIERS[0] * totalMultiplier)}× dice</div>
        <div className="text-white/80">Both owned: {fmt(UTILITY_MULTIPLIERS[1] * totalMultiplier)}× dice</div>
        {notes.map((note) => (
          <div key={note} className="mt-1 rounded-lg bg-gold/15 px-2 py-1 text-[11px] text-gold">{note}</div>
        ))}
      </>
    );
  }
  if (tile.type === 'TAX') return <div className="text-white/80">Pay {formatMoney(tile.amount)}</div>;
  return <div className="text-white/60">{tile.type.replaceAll('_', ' ')}</div>;
}

/** Plain ivory house (single pentagon; reads clearly on the dark tile body). */
function HouseIcon() {
  return (
    <svg viewBox="0 0 20 18" style={{ width: 'clamp(6px, 1.5cqw, 13px)', height: 'auto' }} aria-hidden="true">
      <polygon points="10,0 20,9 17.4,9 17.4,18 2.6,18 2.6,9 0,9" fill={tokens.texture.house} />
    </svg>
  );
}

/** One wider gold hotel block. */
function HotelIcon() {
  return (
    <svg viewBox="0 0 26 20" style={{ width: 'clamp(14px, 3.2cqw, 26px)', height: 'auto' }} aria-hidden="true">
      <polygon points="13,1 25,9 1,9" fill={tokens.texture.hotel} />
      <rect x="3" y="9" width="20" height="10" fill={tokens.texture.hotel} />
    </svg>
  );
}

export function Tile({
  tileId,
  state,
  heatmap,
  showGroupLabels = false,
  onSelect,
  style,
}: {
  tileId: number;
  state: GameState;
  heatmap: boolean;
  showGroupLabels?: boolean;
  onSelect: (tileId: number) => void;
  style?: CSSProperties;
}) {
  const tile: BoardTile = getTile(tileId);
  const ps = state.props[tileId];
  const owner = ps?.ownerId ? state.players.find((p) => p.id === ps.ownerId) : null;
  const color = tileColor(tile);
  const side = sideOf(tileId);
  const sideways = side === 'left' || side === 'right';
  const isCorner = side === 'corner';
  const label = tileDisplayName(tileId);

  const bg = heatmap && owner ? `${owner.color}55` : tokens.tile.base;
  const textColor = tokens.tile.text;

  const priceEl = isOwnable(tile) ? (
    <span
      className="font-semibold leading-none"
      style={{ fontSize: PRICE_FS, color: tokens.colors.goldTrim }}
    >
      {formatMoney(tile.price)}
    </span>
  ) : null;

  const buildingsEl = ps?.buildings ? (
    ps.buildings === 5 ? (
      <span role="img" aria-label="1 hotel" className="animate-pop grid h-full place-items-center">
        <HotelIcon />
      </span>
    ) : (
      <span
        role="img"
        aria-label={`${ps.buildings} ${ps.buildings === 1 ? 'house' : 'houses'}`}
        className={`animate-pop h-full ${
          sideways ? 'grid grid-cols-2 content-center items-center justify-items-center gap-[2px]' : 'flex flex-row items-center justify-center gap-[2px]'
        }`}
      >
        {Array.from({ length: ps.buildings }, (_, i) => (
          <HouseIcon key={i} />
        ))}
      </span>
    )
  ) : null;

  const stripEl = buildingsEl ? (
    <div
      className={`flex shrink-0 items-center justify-center ${sideways ? 'h-full flex-col' : 'w-full flex-row'}`}
      style={{
        flexBasis: 'clamp(9px, 2cqw, 17px)',
        background: tokens.tile.buildingStrip,
      }}
    >
      {buildingsEl}
    </div>
  ) : null;

  const bandEl = color ? (
    <div
      className="relative flex shrink-0 items-center justify-center overflow-hidden"
      style={{
        flexBasis: 'clamp(7px, 1.7cqw, 15px)',
        background: color,
      }}
    >
      {showGroupLabels && tile.type === 'PROPERTY' && (
        <span
          className="font-extrabold leading-none"
          style={{
            fontSize: PRICE_FS,
            color: LIGHT_MARKER_GROUPS.has(tile.colorGroup) ? '#141414' : tokens.tile.textLight,
          }}
        >
          {groupMarkers[tile.colorGroup]}
        </span>
      )}
    </div>
  ) : null;

  // Band/strip sit on the inner edge (baseline wrap trick): DOM order is
  // price(outer) → body → building strip → band(inner), reversed per side.
  const wrapClass =
    side === 'top' ? 'flex-col' : side === 'bottom' ? 'flex-col-reverse' : side === 'left' ? 'flex-row' : 'flex-row-reverse';

  const bodyEl = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col items-center px-[2px] text-center">
      {tile.icon && (
        <span
          className="shrink-0 leading-none"
          style={{ fontSize: !sideways && (tile.type === 'CHANCE' || tile.type === 'COMMUNITY_CHEST') ? BIG_ICON_FS : ICON_FS }}
        >
          {ICONS[tile.icon] ?? '•'}
        </span>
      )}
      {/* Name gets the remaining body height (flex-1, min-h-0) so a 2-line wrap
          can never spill into the band or price rows. */}
      <span
        className="flex min-h-0 w-full flex-1 items-center justify-center font-bold leading-[1.05]"
        style={{ fontSize: NAME_FS, overflowWrap: 'anywhere', hyphens: 'manual' }}
      >
        {label}
      </span>
      {sideways && priceEl && (
        <span className="shrink-0 pb-[2px] leading-none" style={{ fontSize: PRICE_FS }}>
          {priceEl}
        </span>
      )}
    </div>
  );

  return (
    <div className="group relative h-full w-full hover:z-40">
      <button
        type="button"
        onClick={() => onSelect(tileId)}
        aria-label={tile.name}
        style={{
          ...style,
          background: bg,
          borderColor: owner ? owner.color : 'rgba(255,255,255,0.1)',
          color: textColor,
        }}
        className={`relative block h-full w-full overflow-hidden rounded-[5px] text-left transition duration-150 hover:brightness-125 active:scale-[0.97] ${
          owner ? 'border-2' : 'border'
        } ${tile.isHomeTurf ? 'ring-1 ring-gold' : ''}`}
      >
        {isCorner ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-[2px] text-center">
            {tile.icon && (
              <span className="leading-none" style={{ fontSize: CORNER_ICON_FS }}>
                {ICONS[tile.icon]}
              </span>
            )}
            <span className="font-display font-extrabold uppercase leading-[1.05]" style={{ fontSize: CORNER_FS }}>
              {CORNER_LABEL[tileId].map((l) => (
                <span key={l} className="block">
                  {l}
                </span>
              ))}
            </span>
          </div>
        ) : (
          <div className={`absolute inset-0 flex ${wrapClass}`}>
            {!sideways && priceEl && <div className="shrink-0 py-[2px] text-center">{priceEl}</div>}
            {bodyEl}
            {stripEl}
            {bandEl}
          </div>
        )}

        {ps?.mortgaged && (
          <>
            <div className="pointer-events-none absolute inset-0" style={{ background: tokens.texture.mortgagedDim }} />
            <span
              role="img"
              aria-label="Mortgaged"
              className="pointer-events-none absolute bottom-[2px] left-[2px] grid place-items-center rounded-full leading-none"
              style={{
                width: 'clamp(11px, 1.9cqw, 19px)',
                height: 'clamp(11px, 1.9cqw, 19px)',
                fontSize: 'clamp(6px, 1.1cqw, 10px)',
                background: tokens.texture.mortgagedBadge,
                border: `1px solid ${tokens.texture.mortgagedBadgeStroke}`,
              }}
            >
              🔒
            </span>
          </>
        )}

        {/* Owner signal is the colored border edge only (see button borderColor). */}
      </button>

      <div role="tooltip" className={`tile-tooltip hidden lg:block ${tipPosition(tileId)}`}>
        <div className="font-display text-[13px] font-bold leading-tight text-gold">{tile.name}</div>
        <TipBody tile={tile} state={state} />
        {isOwnable(tile) && (
          <div className="mt-1 border-t border-white/10 pt-1 text-white/80">
            {owner ? `Owner: ${owner.name}` : 'Unowned'}
            {ps?.mortgaged ? ' · Mortgaged' : ''}
          </div>
        )}
      </div>
    </div>
  );
}
