import { useEffect, useRef, useState } from 'react';
import { playSound } from '../utils/soundEffects.ts';
import { useReducedMotion } from './motion.ts';
import { TURN_TIMER_TICK_AT_MS, displayRemainingMs, isUrgent } from './turnTimer.ts';
import type { TurnTimerView } from './turnTimer.ts';

/**
 * Countdown bar for one player's pending decision, driven entirely by the
 * server-sent deadline (see turnTimer.ts for the skew correction). Urgency is
 * colour + ⏰ icon + bold text, never colour alone; no pulsing animation when
 * the user prefers reduced motion. `tickSound` instances (the viewer's own
 * ActionBar) play one tick at the 5s mark; playSound honours the persisted mute.
 */
export function TurnTimerCountdown({
  view,
  playerId,
  totalSec,
  tickSound = false,
}: {
  view: TurnTimerView | null | undefined;
  playerId: string;
  totalSec: number;
  tickSound?: boolean;
}) {
  const active = !!view && view.deadline.playerId === playerId;
  const paused = active && view.paused;
  const [now, setNow] = useState(() => Date.now());
  const reducedMotion = useReducedMotion();
  const prevRemainingRef = useRef<number | null>(null);

  useEffect(() => {
    if (!active || paused) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(t);
  }, [active, paused, view?.deadline.atMs, view?.receivedAt]);

  const remaining = view && active ? displayRemainingMs(view, now) : 0;

  useEffect(() => {
    if (!active || paused || !tickSound) return;
    const prev = prevRemainingRef.current;
    if (prev !== null && prev > TURN_TIMER_TICK_AT_MS && remaining <= TURN_TIMER_TICK_AT_MS && remaining > 0) {
      playSound('tick');
    }
    prevRemainingRef.current = remaining;
  }, [active, paused, tickSound, remaining]);

  if (!view || !active) return null;

  const secs = Math.max(0, Math.ceil(remaining / 1000));
  const totalMs = totalSec * 1000;
  const pct = totalMs > 0 ? Math.max(0, Math.min(100, (remaining / totalMs) * 100)) : 0;
  const urgent = !paused && isUrgent(remaining);

  return (
    <div
      role="timer"
      aria-label={paused ? `Turn timer paused, ${secs} seconds left` : `Time left to act: ${secs} seconds`}
      className={`flex w-full items-center gap-2 ${urgent ? 'font-bold text-red-300' : 'text-white/60'}`}
    >
      <span aria-hidden="true" className={`shrink-0 text-xs ${urgent && !reducedMotion ? 'animate-pulse' : ''}`}>
        {paused ? '⏸' : urgent ? '⏰' : '⏳'}
      </span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
        <div
          className={`h-full rounded-full ${urgent ? 'bg-red-400' : 'bg-gold'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="shrink-0 text-[11px] tabular-nums">
        {paused ? `⏸ Paused · ${secs}s` : urgent ? `Hurry — ${secs}s` : `${secs}s`}
      </span>
    </div>
  );
}
