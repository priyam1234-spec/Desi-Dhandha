import type { CSSProperties } from 'react';
import { DESI_TOKENS, RAILWAY_RENT, UTILITY_MULTIPLIERS, formatMoney, getTile, isOwnable } from '../data/boardData.ts';
import { colorName } from '../data/colorNames.ts';
import type { BoardTile } from '../data/boardData.ts';
import type { GameState } from '../engine/types.ts';
import { tileColor } from './DeedPreview.tsx';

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

// Text sizes (all scale with the board width)
const NAME_FS = 'clamp(8px, 1.5cqw, 17px)';
const PRICE_FS = 'clamp(8px, 1.45cqw, 16px)';
const ICON_FS = 'clamp(11px, 1.9cqw, 22px)';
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
  const label = SHORT_NAMES[tileId] ?? tile.name;
  const bg = heatmap && owner ? `${owner.color}55` : 'rgba(14,14,17,0.92)';

  // Where the color band sits (always on the inner edge, facing the board center):
  //   top row: band at the bottom   bottom row: band at the top
  //   left column: band on the right   right column: band on the left
  const wrapClass =
    side === 'top' ? 'flex-col' : side === 'bottom' ? 'flex-col-reverse' : side === 'left' ? 'flex-row' : 'flex-row-reverse';

  const priceEl = isOwnable(tile) ? (
    <span className="tile-price text-center font-semibold leading-none text-gold" style={{ fontSize: PRICE_FS }}>
      {formatMoney(tile.price)}
    </span>
  ) : null;

  return (
    <div className="group relative h-full w-full hover:z-40">
      <button
        type="button"
        onClick={() => onSelect(tileId)}
        aria-label={tile.name}
        style={{ ...style, background: bg, borderColor: owner ? owner.color : 'rgba(255,255,255,0.1)' }}
        className={`relative block h-full w-full overflow-hidden rounded-[5px] text-left transition duration-150 hover:brightness-125 active:scale-[0.97] ${
          owner ? 'border-2' : 'border'
        } ${tile.isHomeTurf ? 'ring-1 ring-gold' : ''}`}
      >
        {side === 'corner' ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-[2px] text-center">
            {tile.icon && (
              <span className="leading-none" style={{ fontSize: CORNER_ICON_FS }}>
                {ICONS[tile.icon]}
              </span>
            )}
            <span className="font-display font-extrabold uppercase leading-[1.05] text-ink" style={{ fontSize: CORNER_FS }}>
              {CORNER_LABEL[tileId].map((l) => (
                <span key={l} className="block">
                  {l}
                </span>
              ))}
            </span>
          </div>
        ) : (
          <div className={`absolute inset-0 flex ${wrapClass}`}>
            {/* top/bottom tiles: price sits on the outer edge */}
            {!sideways && priceEl && <div className="shrink-0 py-[3px] text-center">{priceEl}</div>}

            <div className="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-[2px] px-[3px] py-[1px] text-center">
              {tile.icon && (
                <span className="leading-none" style={{ fontSize: ICON_FS }}>
                  {ICONS[tile.icon] ?? '•'}
                </span>
              )}
              <span
                className="font-bold leading-[1.1] text-ink"
                style={{ fontSize: NAME_FS, overflowWrap: 'normal', hyphens: 'manual' }}
              >
                {label}
              </span>
              {/* left/right tiles: price goes under the name */}
              {sideways && priceEl}
            </div>

            {color && (
              <div
                className={`relative flex shrink-0 items-center justify-center ${sideways ? 'flex-col' : 'flex-row'}`}
                style={{
                  flex: ps?.buildings ? '0 0 clamp(7px, 2.2cqw, 18px)' : '0 0 clamp(6px, 1.4cqw, 16px)',
                  background: color,
                }}
              >
                {ps?.buildings ? (
                  ps.buildings === 5 ? (
                    <span
                      key={ps.buildings}
                      role="img"
                      aria-label="1 hotel"
                      className="animate-pop"
                      style={{
                        width: 'clamp(7px, 1.9cqw, 16px)',
                        height: 'clamp(8px, 2.2cqw, 19px)',
                        background: '#ef4444',
                        clipPath: 'polygon(50% 0, 100% 22%, 100% 100%, 0 100%, 0 22%)',
                        filter: 'drop-shadow(0 0 1px rgba(0,0,0,0.9))',
                      }}
                    />
                  ) : (
                    <span
                      key={ps.buildings}
                      role="img"
                      aria-label={`${ps.buildings} ${ps.buildings === 1 ? 'house' : 'houses'}`}
                      className={`animate-pop ${sideways ? 'grid' : 'flex flex-row'}`}
                      style={{
                        gridTemplateColumns: sideways ? 'repeat(2, auto)' : undefined,
                        gap: 'clamp(1px, 0.3cqw, 3px)',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {Array.from({ length: ps.buildings }, (_, i) => (
                        <span
                          key={i}
                          style={{
                            width: 'clamp(4px, 1.15cqw, 10px)',
                            height: 'clamp(4px, 1.15cqw, 10px)',
                            background: '#22c55e',
                            clipPath: 'polygon(50% 0, 100% 40%, 100% 100%, 0 100%, 0 40%)',
                            filter: 'drop-shadow(0 0 1px rgba(0,0,0,0.85))',
                          }}
                        />
                      ))}
                    </span>
                  )
                ) : null}
              </div>
            )}
          </div>
        )}

        {ps?.mortgaged && (
          <div
            className="pointer-events-none absolute inset-0 opacity-60"
            style={{ backgroundImage: 'repeating-linear-gradient(45deg, rgba(0,0,0,0.55) 0 4px, transparent 4px 8px)' }}
          />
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