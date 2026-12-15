/**
 * Pure overlap rules for 3D mode: the single z-index scale, the camera
 * toolbar placement rule, and rectangle intersection for hover-card
 * collision checks. DOM/WebGL-free so the rules are unit-testable.
 */

import {
  BOARD_CAMERA_ELEVATION_DEG,
  BOARD_CAMERA_FOV_DEG,
  fitCameraDistance,
} from './camera.ts';
import { BOARD_UNITS, CORNER_SIZE } from './layout.ts';

/** One z-order for every layer that can stack in 3D mode. */
export const Z_INDEX = {
  canvas: 0,
  toolbar: 10,
  centrePanel: 15,
  deedDock: 20,
  hoverCard: 30,
  modal: 40,
  toast: 50,
} as const;

export type ZLayer = keyof typeof Z_INDEX;

/** Viewport width at/above which toolbar buttons show text labels. */
export const TOOLBAR_LABEL_MIN_VIEWPORT_PX = 1280;
/** Below this width the toolbar is the slim phone row (icons only). */
export const TOOLBAR_PHONE_MAX_VIEWPORT_PX = 1024;

export interface ToolbarPlacement {
  /** The toolbar always sits directly below the canvas, outside its footprint. */
  position: 'below-canvas';
  /** Show short text labels next to the icons (>=1280px viewports). */
  labelled: boolean;
  /** Slim icon-only row for phones (<1024px viewports). */
  slim: boolean;
}

/** Toolbar placement rule by viewport width. */
export function toolbarPlacement(viewportWidthPx: number): ToolbarPlacement {
  return {
    position: 'below-canvas',
    labelled: viewportWidthPx >= TOOLBAR_LABEL_MIN_VIEWPORT_PX,
    slim: viewportWidthPx < TOOLBAR_PHONE_MAX_VIEWPORT_PX,
  };
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** True when two rects overlap with positive area (touching edges do not count). */
export function rectsIntersect(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

/** Half-extent of the centre felt on the board plane (12-unit board minus the 1.5-unit tile ring). */
export const FELT_HALF_EXTENT = BOARD_UNITS / 2 - CORNER_SIZE;

export interface ScreenFraction {
  /** Fraction of canvas width from the left edge (0..1 across the fitted board). */
  x: number;
  /** Fraction of canvas height from the top edge (0..1). */
  y: number;
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Project a board-plane point (dx, dz offsets from the board centre, board
 * units) to canvas fractions under the DEFAULT camera (azimuth 0, target at
 * the board centre, zoom 1) for a canvas of the given aspect. Same pinhole
 * model as cameraControl: NDC = (dx, −dz·sinE) / ((distance − dz·cosE)·tan).
 * Pure math — no THREE/DOM — so overlay insets can be unit-tested headless.
 */
export function projectBoardPointToScreenFraction(
  dx: number,
  dz: number,
  aspect: number = 1,
): ScreenFraction {
  if (!Number.isFinite(dx) || !Number.isFinite(dz)) throw new RangeError(`Invalid board point: ${dx},${dz}`);
  if (!Number.isFinite(aspect) || aspect <= 0) throw new RangeError(`Invalid aspect: ${aspect}`);
  const distance = fitCameraDistance(aspect);
  const elevation = toRad(BOARD_CAMERA_ELEVATION_DEG);
  const tanVertical = Math.tan(toRad(BOARD_CAMERA_FOV_DEG / 2));
  const tanHorizontal = tanVertical * aspect;
  const depth = distance - dz * Math.cos(elevation);
  const ndcX = dx / (depth * tanHorizontal);
  const ndcY = (-dz * Math.sin(elevation)) / (depth * tanVertical);
  return { x: (ndcX + 1) / 2, y: (1 - ndcY) / 2 };
}

export interface CentrePanelInsets {
  /** CSS left / right / top / bottom percentages keeping the rect inside the felt. */
  leftPct: number;
  rightPct: number;
  topPct: number;
  bottomPct: number;
  /** Resulting panel width as a percentage of the board width. */
  widthPct: number;
  /** Felt bounds (percentages of board width/height) the insets were derived from. */
  feltTopPct: number;
  feltBottomPct: number;
  feltFarLeftPct: number;
  feltNearLeftPct: number;
}

/**
 * Overlay insets (percent of the square board wrapper) for the 3D centre
 * panel, derived from the projected felt trapezoid at the default camera —
 * not fixed margins. The felt's far edge is narrower on screen than its
 * near edge (perspective), so the left/right insets are read off the felt's
 * side edges at the panel's top edge — the narrowest point the panel
 * touches — plus `safetyPct` of extra clearance from the tile ring on
 * every side. At the square canvas aspect (the 3D board wrapper is always
 * square) the percentages are size-independent: the same insets keep the
 * panel inside the felt at 1366×768 and 1920×1080 alike.
 */
export function centrePanelInsets(aspect: number = 1, safetyPct: number = 1.5): CentrePanelInsets {
  if (!Number.isFinite(aspect) || aspect <= 0) throw new RangeError(`Invalid aspect: ${aspect}`);
  if (!Number.isFinite(safetyPct) || safetyPct < 0) throw new RangeError(`Invalid safetyPct: ${safetyPct}`);
  const h = FELT_HALF_EXTENT;
  const farLeft = projectBoardPointToScreenFraction(-h, -h, aspect);
  const farRight = projectBoardPointToScreenFraction(h, -h, aspect);
  const nearLeft = projectBoardPointToScreenFraction(-h, h, aspect);
  const nearRight = projectBoardPointToScreenFraction(h, h, aspect);

  const feltTopPct = farLeft.y * 100;
  const feltBottomPct = (1 - nearLeft.y) * 100;
  const topPct = feltTopPct + safetyPct;
  const bottomPct = feltBottomPct + safetyPct;

  // Felt side edges are straight screen lines between the far/near corners;
  // interpolate them at the panel's top edge (their narrowest point).
  const panelTopY = topPct / 100;
  const t = (panelTopY - farLeft.y) / (nearLeft.y - farLeft.y);
  const leftAtTop = farLeft.x + (nearLeft.x - farLeft.x) * t;
  const rightAtTop = farRight.x + (nearRight.x - farRight.x) * t;
  const leftPct = leftAtTop * 100 + safetyPct;
  const rightPct = (1 - rightAtTop) * 100 + safetyPct;
  return {
    leftPct,
    rightPct,
    topPct,
    bottomPct,
    widthPct: 100 - leftPct - rightPct,
    feltTopPct,
    feltBottomPct,
    feltFarLeftPct: farLeft.x * 100,
    feltNearLeftPct: nearLeft.x * 100,
  };
}
