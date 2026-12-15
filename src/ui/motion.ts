import { useEffect, useState } from 'react';
import type { GameState } from '../engine/types.ts';

/** Tumble duration for each die, in ms (index 0 = first die). */
export const DIE_TUMBLE_MS = [900, 1000] as const;
/** Time from a roll appearing until both dice have visually settled. */
export const DICE_SETTLE_MS = 1000;
/** How long a dice-caused token waits after the roll appears before its first hop. */
export const TOKEN_ROLL_WAIT_MS = 900;

/** Stable id for an actual dice roll. Turn changes produce 'none', so they are not rolls. */
export function diceKeyFor(state: GameState): string {
  const d = state.turn.lastDice;
  if (!d) return 'none';
  return `${state.turnNumber}-${state.currentIdx}-${state.turn.doubles}-${d[0]}-${d[1]}`;
}

export type MotionPreference = 'system' | 'reduce' | 'motion';

const MOTION_KEY = 'desi-dhandha-motion';
const MOTION_EVENT = 'desi-dhandha-motion-change';

export function getMotionPreference(): MotionPreference {
  try {
    const saved = localStorage.getItem(MOTION_KEY);
    return saved === 'reduce' || saved === 'motion' ? saved : 'system';
  } catch {
    return 'system';
  }
}

export function applyMotionPreference(preference: MotionPreference = getMotionPreference()): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.motion = preference;
}

export function loadMotionPreference(): void {
  applyMotionPreference();
}

export function setMotionPreference(preference: MotionPreference): void {
  try {
    if (preference === 'system') localStorage.removeItem(MOTION_KEY);
    else localStorage.setItem(MOTION_KEY, preference);
  } catch {
    /* ignore */
  }
  applyMotionPreference(preference);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(MOTION_EVENT));
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  const preference = getMotionPreference();
  if (preference === 'reduce') return true;
  if (preference === 'motion') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(prefersReducedMotion);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(prefersReducedMotion());
    query.addEventListener('change', onChange);
    window.addEventListener(MOTION_EVENT, onChange);
    window.addEventListener('storage', onChange);
    return () => {
      query.removeEventListener('change', onChange);
      window.removeEventListener(MOTION_EVENT, onChange);
      window.removeEventListener('storage', onChange);
    };
  }, []);
  return reduced;
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function debugEnabled(): boolean {
  if (!import.meta.env.DEV) return false;
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('debug') === '1';
  } catch {
    return false;
  }
}

interface RollTiming {
  rollAt: number;
  rollWall: number;
  settleAt: number | null;
  firstHopAt: number | null;
  logged: boolean;
}

const timings = new Map<string, RollTiming>();

export function markRollStart(key: string): void {
  if (!debugEnabled() || key === 'none' || timings.has(key)) return;
  if (timings.size >= 20) {
    const oldest = timings.keys().next().value;
    if (oldest !== undefined) timings.delete(oldest);
  }
  timings.set(key, {
    rollAt: now(),
    rollWall: Date.now(),
    settleAt: null,
    firstHopAt: null,
    logged: false,
  });
}

function report(key: string): void {
  const t = timings.get(key);
  if (!t || t.logged || t.settleAt === null || t.firstHopAt === null) return;
  t.logged = true;
  if (import.meta.env.DEV) {
    console.debug(
      `[token-timing] roll ${new Date(t.rollWall).toISOString()} · dice settle +${Math.round(
        t.settleAt - t.rollAt,
      )}ms · first hop +${Math.round(t.firstHopAt - t.rollAt)}ms`,
    );
  }
  timings.delete(key);
}

export function markDiceSettled(key: string): void {
  const t = timings.get(key);
  if (!t || t.settleAt !== null) return;
  t.settleAt = now();
  report(key);
}

export function markFirstHop(key: string): void {
  const t = timings.get(key);
  if (!t || t.firstHopAt !== null) return;
  t.firstHopAt = now();
  report(key);
}
