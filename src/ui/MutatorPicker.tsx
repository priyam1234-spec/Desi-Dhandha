import { MAX_MUTATORS } from '../engine/types.ts';
import type { MutatorId } from '../engine/types.ts';
import { MUTATOR_LIST } from '../engine/mutators.ts';
import { RuleSwitch } from './Switch.tsx';

/**
 * "Mutators (optional)" lobby section: one switch + one-line description
 * per mutator. Shared by the local and online lobbies; online games send the
 * selection through the host-only `lobby:rules` gate. Non-hosts see the real
 * state dimmed with a "Host controls this" hint (`disabled`).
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
            <RuleSwitch
              key={def.id}
              label={
                <>
                  <span aria-hidden="true">{def.emoji} </span>
                  {def.name}
                </>
              }
              description={def.description}
              checked={checked}
              onChange={(next) => toggle(def.id, next)}
              disabled={disabled || capped}
              hint={disabled ? 'Host controls this' : undefined}
            />
          );
        })}
      </div>
    </div>
  );
}
