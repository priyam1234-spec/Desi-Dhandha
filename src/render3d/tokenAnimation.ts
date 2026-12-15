/**
 * Pure per-player token animation queue for the 3D board. No three.js and no
 * DOM here: the tracker only turns engine events into queued tile-to-tile
 * segments (hops along a path, or one direct arc for teleports) and advances
 * them by elapsed milliseconds. Board3D feeds it from useFrame and maps the
 * render state to world positions.
 *
 * Invariants:
 * - Animations for one player play strictly in event order.
 * - After the queue drains, the token snaps to the latest game-state position
 *   (`targetTile`), so a dropped event can never leave a token stranded.
 * - If a MOVED event starts somewhere other than the token's queued
 *   destination (an earlier event was missed), pending work is discarded and
 *   the token restarts from the event's `from` tile.
 */
import type { GameEvent } from '../engine/types.ts';
import { getPath } from './path.ts';
import type { MoveDirection } from './path.ts';

export interface TrackedPlayer {
  id: string;
  position: number;
  bankrupt?: boolean;
}

export type SegmentKind = 'hop' | 'arc';

export interface TokenSegment {
  fromTile: number;
  toTile: number;
  kind: SegmentKind;
  durationMs: number;
}

export interface TokenRenderState {
  kind: SegmentKind | 'idle';
  fromTile: number;
  toTile: number;
  /** 0..1 progress through the current segment (0 when idle). */
  progress: number;
}

const BOARD_SIZE = 40;
const JAIL_TILE = 10;

/** Hop duration per tile: ~200ms, sped up so a whole move stays under ~2.5s. */
export const HOP_MS = 200;
export const MAX_MOVE_MS = 2500;
const MIN_HOP_MS = 80;

export function hopDurationMs(pathLength: number): number {
  if (pathLength <= 0) return 0;
  return Math.max(MIN_HOP_MS, Math.min(HOP_MS, MAX_MOVE_MS / pathLength));
}

/** One direct arc for teleports (jail / card moves): longer for longer jumps. */
export function arcDurationMs(fromTile: number, toTile: number): number {
  const forward = (toTile - fromTile + BOARD_SIZE) % BOARD_SIZE;
  const backward = (fromTile - toTile + BOARD_SIZE) % BOARD_SIZE;
  const distance = Math.min(forward, backward);
  return Math.min(900, Math.max(350, 300 + distance * 25));
}

interface PlayerAnim {
  /** Last completed tile (where an idle token sits). */
  currentTile: number;
  /** Tile the queued segments end at. */
  endTile: number;
  /** Latest authoritative game-state tile; snapped to once the queue drains. */
  targetTile: number;
  queue: TokenSegment[];
  active: TokenSegment | null;
  elapsedMs: number;
}

export class TokenTracker {
  private readonly players = new Map<string, PlayerAnim>();

  constructor(initial: Iterable<TrackedPlayer> = []) {
    this.snapToState(initial);
  }

  private ensure(playerId: string, position: number): PlayerAnim {
    let anim = this.players.get(playerId);
    if (!anim) {
      anim = { currentTile: position, endTile: position, targetTile: position, queue: [], active: null, elapsedMs: 0 };
      this.players.set(playerId, anim);
    }
    return anim;
  }

  /** Hard-set every token to its state position, discarding queued animation. */
  snapToState(players: Iterable<TrackedPlayer>): void {
    const seen = new Set<string>();
    for (const p of players) {
      seen.add(p.id);
      const anim = this.ensure(p.id, p.position);
      anim.currentTile = p.position;
      anim.endTile = p.position;
      anim.targetTile = p.position;
      anim.queue = [];
      anim.active = null;
      anim.elapsedMs = 0;
    }
    for (const id of [...this.players.keys()]) {
      if (!seen.has(id)) this.players.delete(id);
    }
  }

  /**
   * Reconcile with the latest game state. Idle tokens that disagree with the
   * state snap immediately (mount / reconnect / dropped event); busy tokens
   * keep animating and snap to the target as soon as their queue drains.
   */
  syncToState(players: Iterable<TrackedPlayer>): void {
    for (const p of players) {
      const anim = this.ensure(p.id, p.position);
      anim.targetTile = p.position;
      if (!anim.active && anim.queue.length === 0) {
        anim.currentTile = p.position;
        anim.endTile = p.position;
      }
    }
  }

  /**
   * Queue animations for one raw event batch. `cards` (id -> card) lets card
   * moves be recognised: MOVE_BACK walks backward tile by tile, while
   * MOVE_TO / MOVE_TO_NEAREST are one direct arc. Without a card lookup, a
   * short backward hop right after a CARD_DRAWN is treated as MOVE_BACK.
   */
  applyEvents(events: readonly GameEvent[], cards?: Readonly<Record<string, { action: string }>>): void {
    const cardActionByPlayer = new Map<string, string | undefined>();
    for (const event of events) {
      if (event.type === 'CARD_DRAWN') {
        cardActionByPlayer.set(event.playerId, cards?.[event.cardId]?.action);
      } else if (event.type === 'SENT_TO_JAIL') {
        this.enqueueArc(event.playerId, JAIL_TILE);
      } else if (event.type === 'MOVED') {
        this.enqueueMoved(event.playerId, event.from, event.to, cardActionByPlayer);
      } else if (event.type === 'CHAOS_INSTANT' && event.eventId === 'wrong-platform') {
        // Position swap only: arc each token to its swapped tile (converges via syncToState).
        for (const result of event.results) {
          if (result.toPosition !== undefined) this.enqueueArc(result.playerId, result.toPosition);
        }
      }
    }
  }

  private enqueueMoved(
    playerId: string,
    from: number,
    to: number,
    cardActionByPlayer: Map<string, string | undefined>,
  ): void {
    const anim = this.ensure(playerId, from);
    if (anim.endTile !== from) {
      // Missed an earlier move: restart from this event's origin.
      anim.queue = [];
      anim.active = null;
      anim.elapsedMs = 0;
      anim.currentTile = from;
      anim.endTile = from;
    }

    const hadCard = cardActionByPlayer.has(playerId);
    const cardAction = cardActionByPlayer.get(playerId);
    if (hadCard) cardActionByPlayer.delete(playerId);

    const forwardSteps = (to - from + BOARD_SIZE) % BOARD_SIZE;
    const backwardSteps = (from - to + BOARD_SIZE) % BOARD_SIZE;

    let mode: 'forward' | 'backward' | 'arc';
    if (cardAction === 'MOVE_BACK') mode = 'backward';
    else if (cardAction === 'MOVE_TO' || cardAction === 'MOVE_TO_NEAREST') mode = 'arc';
    else if (hadCard) mode = backwardSteps > 0 && backwardSteps <= 3 && forwardSteps >= BOARD_SIZE - 3 ? 'backward' : 'arc';
    else mode = 'forward';

    if (mode === 'arc') {
      this.enqueueArc(playerId, to);
    } else {
      this.enqueuePath(anim, getPath(from, to, mode as MoveDirection));
    }
  }

  private enqueuePath(anim: PlayerAnim, path: number[]): void {
    if (path.length === 0) return;
    const durationMs = hopDurationMs(path.length);
    let prev = anim.endTile;
    for (const tile of path) {
      anim.queue.push({ fromTile: prev, toTile: tile, kind: 'hop', durationMs });
      prev = tile;
    }
    anim.endTile = path[path.length - 1];
    anim.targetTile = anim.endTile;
  }

  private enqueueArc(playerId: string, toTile: number): void {
    const anim = this.ensure(playerId, toTile);
    if (anim.endTile === toTile) return;
    anim.queue.push({ fromTile: anim.endTile, toTile, kind: 'arc', durationMs: arcDurationMs(anim.endTile, toTile) });
    anim.endTile = toTile;
    anim.targetTile = toTile;
  }

  /** Advance every token by `deltaMs`. Returns true while anything is animating. */
  advance(deltaMs: number): boolean {
    if (deltaMs <= 0) return this.hasActiveAnimations();
    for (const anim of this.players.values()) {
      let remaining = deltaMs;
      while (remaining > 0 && (anim.active || anim.queue.length > 0)) {
        if (!anim.active) {
          anim.active = anim.queue.shift()!;
          anim.elapsedMs = 0;
          anim.currentTile = anim.active.fromTile;
        }
        const leftMs = anim.active.durationMs - anim.elapsedMs;
        if (remaining < leftMs) {
          anim.elapsedMs += remaining;
          remaining = 0;
        } else {
          remaining -= leftMs;
          anim.currentTile = anim.active.toTile;
          anim.active = null;
          anim.elapsedMs = 0;
        }
      }
      if (!anim.active && anim.queue.length === 0 && anim.currentTile !== anim.targetTile) {
        anim.currentTile = anim.targetTile;
        anim.endTile = anim.targetTile;
      }
    }
    return this.hasActiveAnimations();
  }

  hasActiveAnimations(playerId?: string): boolean {
    if (playerId !== undefined) {
      const anim = this.players.get(playerId);
      return !!anim && (!!anim.active || anim.queue.length > 0);
    }
    for (const anim of this.players.values()) {
      if (anim.active || anim.queue.length > 0) return true;
    }
    return false;
  }

  /** Last completed tile for a token. */
  getCurrentTile(playerId: string): number | undefined {
    return this.players.get(playerId)?.currentTile;
  }

  /** Tile the token will end on once its queue drains. */
  getDestinationTile(playerId: string): number | undefined {
    return this.players.get(playerId)?.endTile;
  }

  getRenderState(playerId: string): TokenRenderState | undefined {
    const anim = this.players.get(playerId);
    if (!anim) return undefined;
    if (anim.active) {
      return {
        kind: anim.active.kind,
        fromTile: anim.active.fromTile,
        toTile: anim.active.toTile,
        progress: Math.min(1, anim.elapsedMs / anim.active.durationMs),
      };
    }
    const next = anim.queue[0];
    if (next) return { kind: next.kind, fromTile: anim.currentTile, toTile: next.toTile, progress: 0 };
    return { kind: 'idle', fromTile: anim.currentTile, toTile: anim.currentTile, progress: 0 };
  }

  clear(): void {
    this.players.clear();
  }
}
