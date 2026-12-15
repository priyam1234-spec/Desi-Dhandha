import { COLOR_GROUPS, RAILWAY_RENT, UTILITY_MULTIPLIERS, formatMoney, getTile, isOwnable, unmortgageCost } from '../data/boardData.ts';
import type { BoardTile, OwnableTile, PropertyTile } from '../data/boardData.ts';
import { chaosRentNote } from '../engine/chaos.ts';
import { mutatorRentNotes } from '../engine/mutators.ts';
import { applyAllRentMultipliers, totalRentMultiplier } from '../engine/rent.ts';
import type { GameState } from '../engine/types.ts';
import { groupColors, tokens } from '../theme/tokens.ts';

const RENT_LABELS = ['Base Rent', '1 house', '2 houses', '3 houses', '4 houses', 'Hotel'];

function money(n: number): string {
  return formatMoney(n);
}

export function DeedPreview({ tileId, state, onClose }: { tileId: number; state: GameState; onClose?: () => void }) {
  const tile = getTile(tileId);
  if (!isOwnable(tile)) return null;
  const ownable = tile as OwnableTile;
  const ps = state.props[tileId];
  const owner = ps.ownerId ? state.players.find((p) => p.id === ps.ownerId) : null;
  const rentNote = chaosRentNote(state, tileId, tile.type === 'PROPERTY' ? 1 : undefined);
  const extraNotes = mutatorRentNotes(state, tileId);

  return (
    <div className="panel w-full max-w-xs overflow-hidden text-sm">
      <div className="flex items-start justify-between gap-2 bg-black/30 px-3 py-2">
        <div>
          <div className="text-[10px] uppercase tracking-widest text-white/50">
            {tile.type === 'PROPERTY' ? COLOR_GROUPS[tile.colorGroup].label : tile.type}
          </div>
          <div className="font-bold leading-tight">{tile.name}</div>
        </div>
        {onClose && (
          <button
            className="-mr-2 grid h-11 w-11 shrink-0 place-items-center rounded-lg text-white/50 hover:text-white"
            onClick={onClose}
            aria-label="Close deed"
          >
            ✕
          </button>
        )}
      </div>

      <div className="space-y-1 px-3 py-2">
        {tile.type === 'PROPERTY' && (
          <>
            {RENT_LABELS.map((label, i) => (
              <div key={label} className="flex justify-between gap-2 border-b border-white/5 pb-0.5">
                <span className="text-white/60">{label}</span>
                <span className="font-semibold">{money(applyAllRentMultipliers(state, tileId, (tile as PropertyTile).rent[i], i))}</span>
              </div>
            ))}
            <div className="flex justify-between pt-1 text-white/60">
              <span>House cost</span>
              <span className="font-semibold text-white">{money((tile as PropertyTile).houseCost)}</span>
            </div>
            <div className="text-[11px] text-white/40">
              Hotel = {money((tile as PropertyTile).houseCost)} + 4 houses
            </div>
          </>
        )}
        {tile.type === 'RAILWAY' && <div className="text-white/60">Rent: {RAILWAY_RENT.map((r) => money(applyAllRentMultipliers(state, tileId, r))).join(' / ')} for 1–4 stations.</div>}
        {tile.type === 'UTILITY' && <div className="text-white/60">Rent: {UTILITY_MULTIPLIERS.map((m) => `${Math.round(m * totalRentMultiplier(state, tileId) * 100) / 100}× dice`).join(' (one owned) / ')} (both).</div>}
        {rentNote && <div className="mt-1 rounded-lg bg-gold/15 px-2 py-1 text-[11px] text-gold">{rentNote}</div>}
        {extraNotes.map((note) => (
          <div key={note} className="mt-1 rounded-lg bg-gold/15 px-2 py-1 text-[11px] text-gold">{note}</div>
        ))}

        <div className="mt-1 flex justify-between border-t border-white/10 pt-1">
          <span className="text-white/60">Price</span>
          <span className="font-semibold">{money(ownable.price)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-white/60">Mortgage</span>
          <span>{money(ownable.mortgageValue)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-white/60">Unmortgage</span>
          <span>{money(unmortgageCost(ownable.mortgageValue))}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-white/60">Status</span>
          <span className={ps.mortgaged ? 'text-amber-300' : 'text-emerald-300'}>
            {ps.ownerId ? (ps.mortgaged ? 'Mortgaged' : 'Owned') : 'Unowned'}
            {ps.buildings > 0 ? ` · ${ps.buildings === 5 ? 'Hotel' : `${ps.buildings} house(s)`}` : ''}
          </span>
        </div>
        {owner && (
          <div className="flex items-center gap-1 text-white/70">
            <span className="inline-block h-2 w-2 rounded-full" style={{ background: owner.color }} />
            {owner.name}
          </div>
        )}
        {tile.isHomeTurf && <div className="mt-1 rounded-lg bg-gold/15 px-2 py-1 text-[11px] text-gold">🏠 Home Turf — golden highlight</div>}
      </div>
    </div>
  );
}

export function tileColor(tile: BoardTile): string | undefined {
  if (tile.type === 'PROPERTY') return groupColors[tile.colorGroup];
  if (tile.type === 'RAILWAY') return tokens.texture.railwayStrip;
  if (tile.type === 'UTILITY') return tokens.texture.utilityStrip;
  if (tile.type === 'CHANCE') return tokens.texture.chanceStrip;
  if (tile.type === 'COMMUNITY_CHEST') return tokens.texture.chestStrip;
  return undefined;
}
