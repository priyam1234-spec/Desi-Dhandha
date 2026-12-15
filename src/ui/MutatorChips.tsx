import { useState } from 'react';
import { formatMoney, getTile } from '../data/boardData.ts';
import {
  MUTATOR_LIST,
  freeParkingPotOf,
  hasMutator,
  hotPropertyTileIdOf,
  isHotProperty,
  jackpotActive,
} from '../engine/mutators.ts';
import type { GameState } from '../engine/types.ts';
import { Modal } from './Modal.tsx';

const CHIP_CLASS =
  'inline-flex min-h-8 items-center gap-1 rounded-full border border-gold/35 bg-gold/10 px-2.5 py-1 text-[11px] font-semibold text-gold transition hover:bg-gold/20 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none';

/**
 * Active-mutator chips for the game HUD (plus the Free Parking pot when that
 * mutator is on). Tapping any chip opens a sheet listing the active mutators.
 */
export function MutatorChips({ state }: { state: GameState }) {
  const [open, setOpen] = useState(false);
  const active = MUTATOR_LIST.filter((def) => hasMutator(state.houseRules, def.id));
  const jackpot = jackpotActive(state.houseRules);
  const pot = freeParkingPotOf(state);
  const hotId = hotPropertyTileIdOf(state);
  const hotTile = hotId !== null && isHotProperty(state, hotId) ? getTile(hotId) : null;
  if (active.length === 0 && !jackpot) return null;

  return (
    <>
      <div className="mb-2 flex flex-wrap gap-1.5" aria-label="Active mutators">
        {active.map((def) => (
          <button key={def.id} type="button" className={CHIP_CLASS} onClick={() => setOpen(true)}>
            <span aria-hidden="true">{def.emoji}</span> {def.name}
          </button>
        ))}
        {jackpot ? (
          <button type="button" className={CHIP_CLASS} onClick={() => setOpen(true)}>
            <span aria-hidden="true">🅿️</span> Pot {formatMoney(pot)}
          </button>
        ) : null}
        {hotTile ? (
          <button type="button" className={CHIP_CLASS} onClick={() => setOpen(true)}>
            <span aria-hidden="true">🔥</span> Hot: {hotTile.name}
          </button>
        ) : null}
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Mutators">
        <ul className="space-y-3">
          {active.map((def) => (
            <li key={def.id} className="rounded-xl border border-white/10 bg-black/20 px-3 py-2">
              <p className="text-sm font-semibold text-ink">
                <span aria-hidden="true">{def.emoji} </span>
                {def.name}
              </p>
              <p className="mt-0.5 text-xs leading-5 text-ink/70">{def.description}</p>
              {def.id === 'free-parking-jackpot' ? (
                <p className="mt-1 text-xs font-semibold text-gold">Current pot: {formatMoney(pot)}</p>
              ) : null}
              {def.id === 'hot-property' ? (
                <p className="mt-1 text-xs font-semibold text-gold">
                  {hotTile ? `Hot this round: ${hotTile.name} (rent ×2)` : 'No hot property right now.'}
                </p>
              ) : null}
            </li>
          ))}
          {active.length === 0 && jackpot ? (
            <li className="rounded-xl border border-white/10 bg-black/20 px-3 py-2">
              <p className="text-sm font-semibold text-ink">🅿️ Free Parking Jackpot</p>
              <p className="mt-0.5 text-xs leading-5 text-ink/70">
                Taxes, card fines and jail fees fill a pot instead of the Bank. Land on Free Parking to collect it
                all.
              </p>
              <p className="mt-1 text-xs font-semibold text-gold">Current pot: {formatMoney(pot)}</p>
            </li>
          ) : null}
        </ul>
      </Modal>
    </>
  );
}
