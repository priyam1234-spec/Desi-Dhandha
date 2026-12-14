import type { CSSProperties } from 'react';
import { DESI_TOKENS, RAILWAY_RENT, UTILITY_MULTIPLIERS, formatMoney, getTile, isOwnable } from '../data/boardData.ts';
import { colorName } from '../data/colorNames.ts';
import type { BoardTile } from '../data/boardData.ts';
import type { GameState } from '../engine/types.ts';
import { tileColor } from './DeedPreview.tsx';
import { groupMarkers, tokens, withAlpha } from '../theme/tokens.ts';

const TOKEN_EMOJI: Record<string, string> = Object.fromEntries(DESI_TOKENS.map((t) => [t.id, t.emoji]));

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

// UI-only display names (board data is untouched).
// \u00AD is a "soft hyphen": the hyphen only appears if the name actually has to wrap.
const SHORT_NAMES: Record<number, string> = {
  2: 'Comm. Chest',
  17: 'Comm. Chest',
  33: 'Comm. Chest',
  3: 'Bhubanesh\u00ADwar',
  23: 'Chandi\u00ADgarh',
  27: 'Hyder\u00ADabad',
  29: 'Ahmeda\u00ADbad',
  34: 'Benga\u00ADluru',
  5: 'Chennai Central',
  15: 'Howrah Jn',
  25: 'New Delhi Stn',
  35: 'CST Mumbai',
  12: 'Electric Co.',
};

const CORNER_LABEL: Record<number, string[]> = {
  0: ['GO'],
  10: ['Just', 'Visiting'],
  20: ['Free', 'Parking'],
  30: ['Go To', 'Jail'],
};

const RENT_LABELS = ['Rent', '1 house', '2 houses', '3 houses', '4 houses', 'Hotel'];

// Band marker text is dark on the light groups, ivory on the dark ones.
const LIGHT_MARKER_GROUPS = new Set(['LIGHT_BLUE', 'YELLOW', 'ORANGE']);

// Text sizes (all scale with the board width)
const NAME_FS = 'clamp(8px, 1.5cqw, 17px)';
const PRICE_FS = 'clamp(8px, 1.45cqw, 16px)';
const ICON_FS = 'clamp(11px, 1.9cqw, 22px)';
const BIG_ICON_FS = 'clamp(18px, 4.5cqw, 42px)';
const CORNER_ICON_FS = 'clamp(22px, 5cqw, 54px)';
const CORNER_FS = 'clamp(12px, 2.5cqw, 27px)';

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

function TipBody({ tile }: { tile: BoardTile }) {
  if (tile.type === 'PROPERTY') {
    return (
      <>
        <div className="text-white/70">Price {formatMoney(tile.price)} · Mortgage {formatMoney(tile.mortgageValue)}</div>
        <div className="mt-1 grid grid-cols-[1fr_auto] gap-x-3">
          {tile.rent.map((r, i) => (
            <div key={i} className="contents">
              <span className="text-white/60">{RENT_LABELS[i]}</span>
              <span className="text-right font-semibold">{formatMoney(r)}</span>
            </div>
          ))}
        </div>
        <div className="mt-1 text-white/60">House cost {formatMoney(tile.houseCost)}</div>
      </>
    );
  }
  if (tile.type === 'RAILWAY') {
    return (
      <>
        <div className="text-white/70">Price {formatMoney(tile.price)}</div>
        {RAILWAY_RENT.map((r, i) => (
          <div key={i} className="text-white/80">
            {i + 1} owned: {formatMoney(r)}
          </div>
        ))}
      </>
    );
  }
  if (tile.type === 'UTILITY') {
    return (
      <>
        <div className="text-white/70">Price {formatMoney(tile.price)}</div>
        <div className="text-white/80">1 owned: {UTILITY_MULTIPLIERS[0]}× dice</div>
        <div className="text-white/80">Both owned: {UTILITY_MULTIPLIERS[1]}× dice</div>
      </>
    );
  }
  if (tile.type === 'TAX') return <div className="text-white/80">Pay {formatMoney(tile.amount)}</div>;
  return <div className="text-white/60">{tile.type.replaceAll('_', ' ')}</div>;
}

/** Ivory house with a dark outline (two layered pentagons), visible on every group color. */
function HouseIcon() {
  return (
    <svg viewBox="0 0 20 18" style={{ width: 'clamp(6px, 1.5cqw, 13px)', height: 'auto' }} aria-hidden="true">
      <polygon points="10,0 20,9 17.4,9 17.4,18 2.6,18 2.6,9 0,9" fill={tokens.texture.houseOutline} />
      <polygon points="10,2.8 16.8,9.6 15,9.6 15,16 5,16 5,9.6 3.2,9.6" fill={tokens.texture.house} />
    </svg>
  );
}

/** One wider hotel: dark body with a gold edge. */
function HotelIcon() {
  return (
    <svg viewBox="0 0 26 20" style={{ width: 'clamp(14px, 3.2cqw, 26px)', height: 'auto' }} aria-hidden="true">
      <polygon points="13,1 25,9 1,9" fill={tokens.texture.hotel} stroke={tokens.colors.goldTrim} strokeWidth="1.6" />
      <rect x="3" y="9" width="20" height="10" fill={tokens.texture.hotel} stroke={tokens.colors.goldTrim} strokeWidth="1.6" />
    </svg>
  );
}

export function Tile({
  tileId,
  state,
  heatmap,
  onSelect,
  style,
}: {
  tileId: number;
  state: GameState;
  heatmap: boolean;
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
  const label = SHORT_NAMES[tileId] ?? tile.name;

  const bg =
    heatmap && owner
      ? `${owner.color}55`
      : isCorner || tile.type === 'CHANCE' || tile.type === 'COMMUNITY_CHEST'
        ? tokens.texture.byType[tile.type]
        : 'var(--tile-base)';
  const textColor =
    heatmap && owner
      ? tokens.tile.textLight
      : isCorner
        ? tile.type === 'JAIL'
          ? tokens.tile.text
          : tokens.tile.textLight
        : tokens.tile.text;

  const priceChip = isOwnable(tile) ? (
    <span
      className="inline-block rounded-full border px-[6px] py-[1px] font-semibold leading-none"
      style={{
        fontSize: PRICE_FS,
        backgroundColor: withAlpha(tokens.tile.text, 0.08),
        borderColor: withAlpha(tokens.tile.text, 0.18),
        color: tokens.tile.text,
      }}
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
      className={`flex shrink-0 items-center justify-center ${sideways ? 'h-full flex-col border-x' : 'w-full flex-row border-y'}`}
      style={{
        flexBasis: 'clamp(9px, 2cqw, 17px)',
        background: tokens.tile.buildingStrip,
        borderColor: withAlpha(tokens.tile.text, 0.18),
      }}
    >
      {buildingsEl}
    </div>
  ) : null;

  const bandEl = color ? (
    <div
      className="relative flex shrink-0 items-center justify-center overflow-hidden"
      style={{
        flexBasis: 'clamp(11px, 2.4cqw, 22px)',
        background: color,
        boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.35), inset 0 -1px 0 rgba(0, 0, 0, 0.28)',
      }}
    >
      {tile.type === 'PROPERTY' && (
        <span
          className="font-extrabold leading-none"
          style={{
            fontSize: 'clamp(6px, 1.15cqw, 11px)',
            color: LIGHT_MARKER_GROUPS.has(tile.colorGroup) ? tokens.tile.text : tokens.tile.textLight,
          }}
        >
          {groupMarkers[tile.colorGroup]}
        </span>
      )}
    </div>
  ) : null;

  const bodyEl = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col px-[3px] py-[2px] text-center">
      <span className="font-bold leading-[1.1]" style={{ fontSize: NAME_FS, overflowWrap: 'normal', hyphens: 'manual' }}>
        {label}
      </span>
      {tile.icon && (
        <span
          className="flex flex-1 items-center justify-center leading-none"
          style={{ fontSize: tile.type === 'CHANCE' || tile.type === 'COMMUNITY_CHEST' ? BIG_ICON_FS : ICON_FS }}
        >
          {ICONS[tile.icon] ?? '•'}
        </span>
      )}
      {!tile.icon && <span className="flex-1" />}
      {priceChip && <span className="shrink-0 pb-[1px]">{priceChip}</span>}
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
          backgroundImage: `repeating-linear-gradient(135deg, ${withAlpha(tokens.tile.text, 0.035)} 0 1px, transparent 1px 3px)`,
          borderColor: owner ? owner.color : withAlpha(tokens.tile.text, 0.18),
          color: textColor,
          ...(isCorner ? { boxShadow: `inset 0 0 0 2px ${tokens.colors.goldTrim}` } : {}),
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
          <div className={`absolute inset-0 flex ${sideways ? 'flex-row' : 'flex-col'}`}>
            {(side === 'bottom' || side === 'right') && (
              <>
                {bandEl}
                {stripEl}
              </>
            )}
            {bodyEl}
            {(side === 'top' || side === 'left') && (
              <>
                {stripEl}
                {bandEl}
              </>
            )}
          </div>
        )}

        {ps?.mortgaged && (
          <>
            <div className="pointer-events-none absolute inset-0" style={{ background: tokens.texture.mortgagedDim }} />
            <span
              className="pointer-events-none absolute bottom-[2px] left-[2px] grid place-items-center rounded-full font-extrabold leading-none"
              style={{
                width: 'clamp(11px, 1.9cqw, 19px)',
                height: 'clamp(11px, 1.9cqw, 19px)',
                fontSize: 'clamp(7px, 1.25cqw, 11px)',
                background: tokens.texture.mortgagedBadge,
                color: tokens.texture.mortgagedBadgeText,
                border: `1px solid ${tokens.texture.mortgagedBadgeStroke}`,
              }}
            >
              M
            </span>
          </>
        )}

        {owner && (
          <span
            key={owner.id}
            className="animate-pop absolute right-0 top-0 flex items-center justify-center rounded-bl leading-none"
            style={{
              background: owner.color,
              width: 'clamp(13px, 2cqw, 22px)',
              height: 'clamp(13px, 2cqw, 22px)',
              fontSize: 'clamp(9px, 1.5cqw, 15px)',
            }}
            title={`${owner.name} (${colorName(owner.color)})`}
          >
            {TOKEN_EMOJI[owner.tokenId] ?? owner.name.charAt(0).toUpperCase()}
          </span>
        )}
      </button>

      <div role="tooltip" className={`tile-tooltip hidden lg:block ${tipPosition(tileId)}`}>
        <div className="font-display text-[13px] font-bold leading-tight text-gold">{tile.name}</div>
        <TipBody tile={tile} />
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
