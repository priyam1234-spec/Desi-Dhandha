import { useEffect, useRef, useState } from 'react';
import { chaosAffectedTilesForInstant, chaosEventById, chaosOf, getChaosAffectedTiles } from '../engine/chaos.ts';
import type { ChaosEventId, GameEvent, GameState } from '../engine/types.ts';

export interface ChaosHighlight {
  eventId: ChaosEventId;
  emoji: string;
  tileIds: number[];
}

export interface InstantChaosHighlight {
  eventId: ChaosEventId;
  tileIds: number[];
}

/** How long an instant event's tiles glow (timed events glow until they end). */
export const CHAOS_INSTANT_HIGHLIGHT_MS = 4000;

/**
 * Pure lifecycle: timed events highlight their affected tiles for as long as
 * they are active; instant events use the caller-tracked recent instant.
 * Nothing highlights in GAME_OVER or when the event touches no tile.
 */
export function chaosHighlightFor(state: GameState, instant: InstantChaosHighlight | null): ChaosHighlight | null {
  if (state.phase.kind === 'GAME_OVER') return null;
  const active = chaosOf(state).active;
  if (active) {
    const tileIds = getChaosAffectedTiles(state);
    return tileIds.length > 0 ? { eventId: active.eventId, emoji: chaosEventById(active.eventId).emoji, tileIds } : null;
  }
  if (instant && instant.tileIds.length > 0) {
    return { eventId: instant.eventId, emoji: chaosEventById(instant.eventId).emoji, tileIds: instant.tileIds };
  }
  return null;
}

/**
 * Tracks the latest CHAOS_INSTANT batch for CHAOS_INSTANT_HIGHLIGHT_MS.
 * Tile ids come from the event payload the engine sends; older events without
 * one fall back to the same pure engine function on current state.
 */
export function useChaosHighlight(state: GameState, events: GameEvent[], eventBatchId: number): ChaosHighlight | null {
  const [instant, setInstant] = useState<InstantChaosHighlight | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const seenBatchRef = useRef(eventBatchId);

  useEffect(() => {
    if (eventBatchId === seenBatchRef.current) return;
    seenBatchRef.current = eventBatchId;
    const ev = eventsRef.current.find((e) => e.type === 'CHAOS_INSTANT');
    if (!ev || ev.type !== 'CHAOS_INSTANT') return;
    const tileIds = ev.affectedTileIds ?? chaosAffectedTilesForInstant(stateRef.current, ev.eventId, ev.results);
    setInstant({ eventId: ev.eventId, tileIds });
    const timer = window.setTimeout(() => setInstant(null), CHAOS_INSTANT_HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [eventBatchId]);

  return chaosHighlightFor(state, instant);
}
