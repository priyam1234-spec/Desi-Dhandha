import { GO_SALARY, formatMoney } from '../data/boardData.ts';
import type { BoardTile } from '../data/boardData.ts';
import { goSalaryFor } from '../engine/chaos.ts';
import type { GameState } from '../engine/types.ts';
import { rectsIntersect } from './overlapLayout.ts';
import type { Rect } from './overlapLayout.ts';

/**
 * Pure placement + visibility rules for the 3D hover card. DOM-free so the
 * flip/clamp maths and the show/hide rules (dwell, dragging, camera easing,
 * dice/token animation, touch) are unit-testable without WebGL. Board3D
 * feeds it the pick-layer rect as the viewport bounds, so the card always
 * stays inside the board box (and therefore inside the window).
 */

export interface TipPlacementInput {
  pointerX: number;
  pointerY: number;
  tipWidth: number;
  tipHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  offset?: number;
  margin?: number;
  /** Rect the card must not cover (e.g. the camera toolbar), in viewport coords. */
  avoidRect?: Rect;
}

/** Place the card beside the pointer, flipped when it would overflow or collide. */
export function placeTip(input: TipPlacementInput): { left: number; top: number } {
  const offset = input.offset ?? 14;
  const margin = input.margin ?? 4;
  const tw = input.tipWidth;
  const th = input.tipHeight;
  const fits = (left: number, top: number) =>
    left >= margin &&
    top >= margin &&
    left + tw <= input.viewportWidth - margin &&
    top + th <= input.viewportHeight - margin;
  const clears = (left: number, top: number) =>
    !input.avoidRect || !rectsIntersect({ x: left, y: top, width: tw, height: th }, input.avoidRect);
  const candidates: Array<{ left: number; top: number }> = [
    { left: input.pointerX + offset, top: input.pointerY + offset },
    { left: input.pointerX - tw - offset, top: input.pointerY + offset },
    { left: input.pointerX + offset, top: input.pointerY - th - offset },
    { left: input.pointerX - tw - offset, top: input.pointerY - th - offset },
  ];
  for (const c of candidates) {
    if (fits(c.left, c.top) && clears(c.left, c.top)) return c;
  }
  // No candidate fits cleanly (huge card / blocked area): clamp the default
  // side-choice into the viewport, preferring a clamped spot that still
  // clears the avoid rect when one exists.
  const maxLeft = Math.max(margin, input.viewportWidth - tw - margin);
  const maxTop = Math.max(margin, input.viewportHeight - th - margin);
  const clamp = (v: number, max: number) => Math.min(Math.max(v, margin), max);
  const clamped = candidates.map((c) => ({ left: clamp(c.left, maxLeft), top: clamp(c.top, maxTop) }));
  const clearClamped = clamped.find((c) => clears(c.left, c.top));
  return clearClamped ?? clamped[0];
}

export const HOVER_DWELL_MS = 150;

export interface HoverVisibilityInput {
  pointerType: string;
  dragging: boolean;
  cameraAnimating: boolean;
  queueBusy: boolean;
  suspended: boolean;
  documentHidden: boolean;
  dwellMs: number;
  dwellRequiredMs?: number;
}

/** The hover card shows only for a resting mouse pointer over a calm board. */
export function shouldShowHoverTip(input: HoverVisibilityInput): boolean {
  return (
    input.pointerType === 'mouse' &&
    !input.dragging &&
    !input.cameraAnimating &&
    !input.queueBusy &&
    !input.suspended &&
    !input.documentHidden &&
    input.dwellMs >= (input.dwellRequiredMs ?? HOVER_DWELL_MS)
  );
}

/** Short description for corner/special tiles (ownable tiles return null). */
export function describeSpecialTile(tile: BoardTile, state?: GameState): string | null {
  switch (tile.type) {
    case 'GO':
      return `Pass GO to collect ${formatMoney(state ? goSalaryFor(state) : GO_SALARY)}.`;
    case 'CHANCE':
      return 'Draw a Chance card.';
    case 'COMMUNITY_CHEST':
      return 'Draw a Community Chest card.';
    case 'JAIL':
      return 'Just visiting — roll doubles or pay bail from inside Jail.';
    case 'GO_TO_JAIL':
      return 'Go directly to Jail.';
    case 'FREE_PARKING':
      return 'Rest stop — nothing happens.';
    default:
      return null;
  }
}
