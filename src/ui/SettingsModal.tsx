import { useEffect, useState } from 'react';
import { getMotionPreference, setMotionPreference } from './motion.ts';
import type { MotionPreference } from './motion.ts';
import { Modal } from './Modal.tsx';

const MOTION_OPTIONS: { value: MotionPreference; label: string; hint: string }[] = [
  { value: 'system', label: 'Follow system', hint: 'Match this device’s motion setting.' },
  {
    value: 'reduce',
    label: 'Reduce motion',
    hint: 'Tokens, dice, buildings and camera moves settle instantly; entrance animation plays once, without movement.',
  },
  {
    value: 'motion',
    label: 'Allow motion',
    hint: 'Play token hops, dice tumbles, building drops and eased camera moves.',
  },
];

export function SettingsModal({
  open,
  onClose,
  muted,
  onMutedChange,
}: {
  open: boolean;
  onClose: () => void;
  muted: boolean;
  onMutedChange: (muted: boolean) => void;
}) {
  const [motion, setMotion] = useState<MotionPreference>(getMotionPreference);

  useEffect(() => {
    if (open) setMotion(getMotionPreference());
  }, [open]);

  const chooseMotion = (preference: MotionPreference) => {
    setMotionPreference(preference);
    setMotion(preference);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Settings"
      footer={
        <button type="button" className="btn-primary min-h-11 w-full px-5 py-2.5" onClick={onClose}>
          Done
        </button>
      }
    >
      <div className="space-y-6">
        <section className="flex items-start justify-between gap-4">
          <div>
            <h3 id="settings-sound-label" className="text-sm font-bold text-ink">
              Sound effects
            </h3>
            <p className="mt-1 text-sm leading-6 text-ink/70">Clicks, dice and card cues.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={!muted}
            aria-labelledby="settings-sound-label"
            onClick={() => onMutedChange(!muted)}
            className="flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 text-xs font-bold text-ink/80 transition hover:bg-white/10"
          >
            <span>{muted ? 'Off' : 'On'}</span>
            <span
              aria-hidden="true"
              className={`relative h-6 w-11 rounded-full border transition ${
                muted ? 'border-white/15 bg-black/30' : 'border-gold/50 bg-gold/25'
              }`}
            >
              <span
                className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full shadow transition-transform ${
                  muted ? 'bg-ink/50' : 'translate-x-5 bg-gold'
                }`}
              />
            </span>
          </button>
        </section>

        <fieldset>
          <legend className="text-sm font-bold text-ink">Reduced motion</legend>
          <p className="mt-1 text-sm leading-6 text-ink/70">Choose how much movement the game uses.</p>
          <div className="mt-3 space-y-2">
            {MOTION_OPTIONS.map((option) => {
              const selected = motion === option.value;
              return (
                <label
                  key={option.value}
                  className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3 transition focus-within:ring-2 focus-within:ring-gold focus-within:ring-offset-2 focus-within:ring-offset-feltdark ${
                    selected ? 'border-gold/60 bg-gold/10' : 'border-white/10 bg-white/5 hover:bg-white/[0.08]'
                  }`}
                >
                  <input
                    type="radio"
                    name="motion-preference"
                    value={option.value}
                    checked={selected}
                    onChange={() => chooseMotion(option.value)}
                    className="sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                      selected ? 'border-gold' : 'border-white/30'
                    }`}
                  >
                    <span className={`h-2 w-2 rounded-full bg-gold ${selected ? 'opacity-100' : 'opacity-0'}`} />
                  </span>
                  <span>
                    <span className="block text-sm font-semibold text-ink">{option.label}</span>
                    <span className="mt-0.5 block text-xs leading-5 text-ink/70">{option.hint}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <p className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs leading-5 text-ink/70">
          Preferences are saved on this device.
        </p>
      </div>
    </Modal>
  );
}
