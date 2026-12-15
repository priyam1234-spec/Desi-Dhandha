import { MAX_MUTATORS } from '../engine/types.ts';
import type { MutatorId } from '../engine/types.ts';
import { MUTATOR_LIST } from '../engine/mutators.ts';

/**
 * "Mutators (optional)" lobby section: one checkbox + one-line description
 * per mutator. Shared by the local and online lobbies; online games send the
 * selection through the host-only `lobby:rules` gate.
 */
export function MutatorPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: readonly MutatorId[];
  onChange: (next: MutatorId[]) => void;
  disabled?: boolean;
}) {
  const toggle = (id: MutatorId, checked: boolean) => {
    if (checked) {
      if (value.includes(id) || value.length >= MAX_MUTATORS) return;
      onChange([...value, id]);
    } else {
      onChange(value.filter((entry) => entry !== id));
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold text-ink">Mutators (optional)</h3>
        <span className="text-xs text-ink/55">
          {value.length}/{MAX_MUTATORS} on · apply to the whole game
        </span>
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {MUTATOR_LIST.map((def) => {
          const checked = value.includes(def.id);
          const capped = !checked && value.length >= MAX_MUTATORS;
          return (
            <label
              key={def.id}
              className="flex min-h-11 cursor-pointer items-start justify-between gap-3 rounded-xl border border-white/10 bg-black/20 p-3 transition hover:bg-white/[0.04] focus-within:ring-2 focus-within:ring-gold focus-within:ring-offset-2 focus-within:ring-offset-feltdark"
            >
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-ink">
                  <span aria-hidden="true">{def.emoji} </span>
                  {def.name}
                </span>
                <span className="mt-0.5 block text-xs leading-5 text-ink/65">{def.description}</span>
              </span>
              <span className="relative mt-1 h-6 w-11 shrink-0">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled || capped}
                  onChange={(event) => toggle(def.id, event.target.checked)}
                  aria-label={def.name}
                  className="sr-only"
                />
                <span
                  aria-hidden="true"
                  className={`absolute inset-0 rounded-full border transition ${
                    checked ? 'border-gold/60 bg-gold/25' : 'border-white/15 bg-black/30'
                  }`}
                />
                <span
                  aria-hidden="true"
                  className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full transition-transform ${
                    checked ? 'translate-x-5 bg-gold' : 'bg-ink/50'
                  }`}
                />
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
