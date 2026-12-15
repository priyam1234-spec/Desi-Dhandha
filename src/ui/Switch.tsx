import { useId } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

/**
 * The one shared switch for house rules, mutator cards and Settings.
 *
 * Accessibility notes: a real `<button role="switch">` (native Space/Enter
 * activation plus an explicit key handler so the toggle fires exactly once),
 * `aria-checked`, label/description association via `aria-labelledby` /
 * `aria-describedby`, a visible focus ring and a 44px minimum touch target.
 * The state is never colour alone: the knob slides left/right, the track
 * tints gold when on, and an "Off"/"On" text label sits beside the knob.
 *
 * OFF knob is solid `bg-ink` (not translucent) on a bordered `bg-ink/15`
 * track — the previous `bg-ink/50` over near-black was invisible. All class
 * strings are static literals (Tailwind purge-safe); reduced motion snaps
 * the knob instead of sliding it.
 */

const TRACK_ON = 'border-gold bg-gold/40';
const TRACK_OFF = 'border-ink/50 bg-ink/15';
const KNOB_ON = 'translate-x-5 border-amber-950/40 bg-gold';
const KNOB_OFF = 'border-black/30 bg-ink';
const STATE_ON = 'text-gold';
const STATE_OFF = 'text-ink/70';

const TRACK_BASE =
  'relative h-6 w-11 shrink-0 rounded-full border shadow-inner transition-colors motion-reduce:transition-none ';
const KNOB_BASE =
  'absolute left-0.5 top-0.5 h-4 w-4 rounded-full border shadow transition-transform motion-reduce:transition-none ';
const STATE_BASE = 'w-7 shrink-0 text-right text-xs font-bold ';

const CARD =
  'flex min-h-11 w-full items-start justify-between gap-3 rounded-xl border border-white/10 bg-black/20 p-3 text-left transition hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:ring-offset-feltdark';
const CARD_DISABLED =
  'flex min-h-11 w-full cursor-not-allowed items-start justify-between gap-3 rounded-xl border border-white/10 bg-black/20 p-3 text-left opacity-60';
const PILL =
  'flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:ring-offset-feltdark';
const PILL_DISABLED =
  'flex min-h-11 shrink-0 cursor-not-allowed items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 opacity-60';

function switchKeyDown(checked: boolean, onChange: (checked: boolean) => void, disabled: boolean) {
  return (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled || event.repeat) return;
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      onChange(!checked);
    }
  };
}

function SwitchIndicator({ checked }: { checked: boolean }) {
  return (
    <>
      <span aria-hidden="true" className={STATE_BASE + (checked ? STATE_ON : STATE_OFF)}>
        {checked ? 'On' : 'Off'}
      </span>
      <span aria-hidden="true" className={TRACK_BASE + (checked ? TRACK_ON : TRACK_OFF)}>
        <span className={KNOB_BASE + (checked ? KNOB_ON : KNOB_OFF)} />
      </span>
    </>
  );
}

/** Bare pill switch (Settings sound toggle). Prefer `RuleSwitch` for cards. */
export function Switch({
  checked,
  onChange,
  label,
  labelledBy,
  disabled = false,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Accessible name when `labelledBy` is not given. */
  label?: string;
  /** Id of the visible label element (wins over `label`). */
  labelledBy?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      onKeyDown={switchKeyDown(checked, onChange, disabled)}
      className={disabled ? PILL_DISABLED : PILL}
    >
      <SwitchIndicator checked={checked} />
    </button>
  );
}

/** Full-width rule card: label + description on the left, switch on the right. */
export function RuleSwitch({
  label,
  description,
  checked,
  onChange,
  disabled = false,
  hint,
}: {
  label: ReactNode;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Extra line under the description (e.g. "Host controls this"). */
  hint?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const labelId = `${uid}-switch-label`;
  const descriptionId = `${uid}-switch-description`;
  const hintId = `${uid}-switch-hint`;
  const describedBy =
    [description ? descriptionId : null, hint ? hintId : null].filter(Boolean).join(' ') || undefined;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      onKeyDown={switchKeyDown(checked, onChange, disabled)}
      className={disabled ? CARD_DISABLED : CARD}
    >
      <span className="min-w-0">
        <span id={labelId} className="block text-sm font-semibold text-ink">
          {label}
        </span>
        {description ? (
          <span id={descriptionId} className="mt-0.5 block text-xs leading-5 text-ink/65">
            {description}
          </span>
        ) : null}
        {hint ? (
          <span id={hintId} className="mt-1 block text-xs font-semibold text-ink/55">
            {hint}
          </span>
        ) : null}
      </span>
      <span className="mt-0.5 flex shrink-0 items-center gap-2">
        <SwitchIndicator checked={checked} />
      </span>
    </button>
  );
}
