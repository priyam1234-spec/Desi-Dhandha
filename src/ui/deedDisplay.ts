import type { GameState } from '../engine/types.ts';

/**
 * Which deed (if any) the current phase should show, and where it may be
 * shown in 3D. Pure and DOM-free so the buy-vs-auction rule and the
 * wide/narrow placement rule are unit-testable without WebGL.
 *
 * 2D never calls the placement helpers with `use3D: false` to change its
 * behaviour: they return `'default'`, and the existing 2D container-query
 * CSS (`.buy-deed-card`) keeps deciding what 2D shows.
 */

export type DeedPhase = Pick<GameState, 'phase' | 'auction'>;

/** Tile whose deed is on show for the buy prompt / running auction, else null. */
export function activeDeedTileId(state: DeedPhase): number | null {
  if (state.phase.kind === 'AWAIT_BUY') return state.phase.tileId;
  if (state.phase.kind === 'AUCTION') return state.auction?.tileId ?? null;
  return null;
}

export type DeedPlacement = 'card' | 'modal' | 'default';

export const DEED_CARD_MIN_VIEWPORT_PX = 520;
export const DEED_WIDE_VIEWPORT_PX = 1024;

/**
 * 3D placement: narrow boards (<520px canvas) use the existing buy modal /
 * bottom sheet; at or above the 520px card threshold (which includes wide
 * >=1024px screens) the deed renders as a forced-visible card. Anything
 * else (2D, or an unmeasured canvas width) keeps the default behaviour.
 */
export function deedPlacement(input: {
  use3D: boolean;
  viewportWidthPx: number;
  boardWidthPx: number;
}): DeedPlacement {
  if (!input.use3D) return 'default';
  if (input.boardWidthPx > 0 && input.boardWidthPx < DEED_CARD_MIN_VIEWPORT_PX) return 'modal';
  if (input.viewportWidthPx >= DEED_CARD_MIN_VIEWPORT_PX) return 'card';
  return 'default';
}

/**
 * True when a forced-visible deed card may be shown in 3D: card placement
 * (above) plus the 3D dice/token animation queue is idle, so the card never
 * covers a tumbling die or a moving token.
 */
export function shouldShow3DDeedCard(input: {
  use3D: boolean;
  viewportWidthPx: number;
  boardWidthPx: number;
  queueIdle: boolean;
}): boolean {
  return (
    input.queueIdle &&
    deedPlacement(input) === 'card'
  );
}
