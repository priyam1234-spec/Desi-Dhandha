import { GO_SALARY, formatMoney } from '../data/boardData.ts';
import type { BoardTile } from '../data/boardData.ts';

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
}

/** Place the card beside the pointer, flipped when it would overflow. */
export function placeTip(input: TipPlacementInput): { left: number; top: number } {
  const offset = input.offset ?? 14;
  const margin = input.margin ?? 4;
  const maxLeft = Math.max(margin, input.viewportWidth - input.tipWidth - margin);
  const maxTop = Math.max(margin, input.viewportHeight - input.tipHeight - margin);
  let left = input.pointerX + offset;
  if (left + input.tipWidth > input.viewportWidth - margin) {
    left = input.pointerX - input.tipWidth - offset;
  }
  let top = input.pointerY + offset;
  if (top + input.tipHeight > input.viewportHeight - margin) {
    top = input.pointerY - input.tipHeight - offset;
  }
  return {
    left: Math.min(Math.max(left, margin), maxLeft),
    top: Math.min(Math.max(top, margin), maxTop),
  };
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
export function describeSpecialTile(tile: BoardTile): string | null {
  switch (tile.type) {
    case 'GO':
      return `Pass GO to collect ${formatMoney(GO_SALARY)}.`;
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
