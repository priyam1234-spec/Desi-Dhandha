import { chaosGuideEntries } from '../engine/chaos.ts';
import { Modal } from './Modal.tsx';

/**
 * The chaos events guide, generated from the engine's live event
 * definitions (`chaosGuideEntries`) so it can never drift from the game.
 * Used in the About modal and behind the "?" button on the chaos banner.
 */
export function ChaosGuideList() {
  const entries = chaosGuideEntries();
  return (
    <ul className="divide-y divide-white/10 rounded-xl border border-white/10 bg-black/20">
      {entries.map((entry) => (
        <li key={entry.id} className="flex items-start gap-3 px-3 py-2">
          <span aria-hidden="true" className="mt-0.5 shrink-0 text-base leading-none">
            {entry.emoji}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-semibold text-cream">{entry.name}</span>
              <span className="rounded-full border border-gold/40 bg-gold/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-gold">
                {entry.durationTag}
              </span>
            </span>
            <span className="mt-0.5 block text-ink/70">{entry.description}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ChaosGuideModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Chaos events">
      <div className="space-y-3 text-sm leading-6">
        <p className="text-ink/70">
          Random twists that shake up the table — one at a time, for a few rounds or in a single instant.
          Affected tiles glow while an event is live.
        </p>
        <ChaosGuideList />
      </div>
    </Modal>
  );
}
