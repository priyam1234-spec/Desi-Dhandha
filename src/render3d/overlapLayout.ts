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
import { azimuthOf, elevationOf } from './cameraControl.ts';
import type { CameraViewState } from './cameraControl.ts';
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
 * Project a board-plane point to canvas fractions under a camera view
 * (target/zoom/azimuth/elevation — the live 3D camera, so the centre
 * panel tracks tilt and rotation). `dx`/`dz` are absolute board-plane
 * coordinates (board centre = 0,0); the view defaults to the resting fit
 * (target centred, zoom 1, azimuth 0, elevation 65°), which reproduces
 * the original fixed-camera projection exactly. Pure pinhole math built
 * from the same camera basis as `cameraControl` — no THREE/DOM — so
 * overlay insets can be unit-tested headless.
 */
export function projectBoardPointToScreenFraction(
  dx: number,
  dz: number,
  aspect: number = 1,
  view?: CameraViewState,
): ScreenFraction {
  if (!Number.isFinite(dx) || !Number.isFinite(dz)) throw new RangeError(`Invalid board point: ${dx},${dz}`);
  if (!Number.isFinite(aspect) || aspect <= 0) throw new RangeError(`Invalid aspect: ${aspect}`);
  const targetX = view?.targetX ?? 0;
  const targetZ = view?.targetZ ?? 0;
  const zoom = view?.zoom ?? 1;
  if (!Number.isFinite(targetX) || !Number.isFinite(targetZ)) throw new RangeError(`Invalid view target: ${targetX},${targetZ}`);
  if (!Number.isFinite(zoom) || zoom <= 0) throw new RangeError(`Invalid view zoom: ${zoom}`);
  const elevationDeg = view ? elevationOf(view) : BOARD_CAMERA_ELEVATION_DEG;
  const azimuthRad = view ? azimuthOf(view) : 0;
  if (!Number.isFinite(azimuthRad)) throw new RangeError(`Invalid azimuth: ${azimuthRad}`);

  const distance = fitCameraDistance(aspect, BOARD_CAMERA_FOV_DEG, elevationDeg) / zoom;
  const elevation = toRad(elevationDeg);
  const sinE = Math.sin(elevation);
  const cosE = Math.cos(elevation);
  const sinA = Math.sin(azimuthRad);
  const cosA = Math.cos(azimuthRad);
  // Camera basis (matches cameraPositionForView): backward zCam points
  // from the target to the camera; xCam is horizontal-right; yCam = z×x.
  const camX = targetX + distance * sinA * cosE;
  const camY = distance * sinE;
  const camZ = targetZ + distance * cosA * cosE;
  const vx = dx - camX;
  const vy = -camY;
  const vz = dz - camZ;
  // xCam = (cosA, 0, -sinA); zCam = (sinA*cosE, sinE, cosA*cosE)
  const xCam = vx * cosA - vz * sinA;
  const zCam = vx * sinA * cosE + vy * sinE + vz * cosA * cosE;
  // yCam = (-sinA*sinE, cosE, -cosA*sinE) · v  (zCam × xCam)
  const yCam = -vx * sinA * sinE + vy * cosE - vz * cosA * sinE;
  const depth = -zCam;
  if (!(depth > 1e-9)) throw new RangeError(`Board point behind camera: ${dx},${dz}`);
  const tanVertical = Math.tan(toRad(BOARD_CAMERA_FOV_DEG / 2));
  const tanHorizontal = tanVertical * aspect;
  const ndcX = xCam / (depth * tanHorizontal);
  const ndcY = yCam / (depth * tanVertical);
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

/** Smallest centre-panel size (% of canvas) before falling back to fit-view insets. */
const MIN_PANEL_WIDTH_PCT = 30;
const MIN_PANEL_HEIGHT_PCT = 18;

/**
 * Horizontal cross-section [minX, maxX] of the felt quad at screen-fraction
 * height `y`, or null when the scanline misses the quad entirely.
 */
function quadIntervalAtY(
  corners: readonly ScreenFraction[],
  y: number,
): { minX: number; maxX: number } | null {
  const xs: number[] = [];
  for (let i = 0; i < corners.length; i++) {
    const p = corners[i]!;
    const q = corners[(i + 1) % corners.length]!;
    if ((p.y <= y && q.y >= y) || (q.y <= y && p.y >= y)) {
      if (Math.abs(q.y - p.y) < 1e-12) {
        xs.push(p.x, q.x);
      } else {
        xs.push(p.x + ((y - p.y) / (q.y - p.y)) * (q.x - p.x));
      }
    }
  }
  if (xs.length === 0) return null;
  return { minX: Math.min(...xs), maxX: Math.max(...xs) };
}

function computeCentrePanelInsets(
  aspect: number,
  safetyPct: number,
  view?: CameraViewState,
): CentrePanelInsets {
  const h = FELT_HALF_EXTENT;
  const corners = [
    projectBoardPointToScreenFraction(-h, -h, aspect, view),
    projectBoardPointToScreenFraction(h, -h, aspect, view),
    projectBoardPointToScreenFraction(h, h, aspect, view),
    projectBoardPointToScreenFraction(-h, h, aspect, view),
  ];
  const [farLeft, , , nearLeft] = corners as [ScreenFraction, ScreenFraction, ScreenFraction, ScreenFraction];

  const minY = Math.min(...corners.map((c) => c.y));
  const maxY = Math.max(...corners.map((c) => c.y));
  const safety = safetyPct / 100;
  const minMargin = Math.max(1, safetyPct) / 100;
  const minHeight = MIN_PANEL_HEIGHT_PCT / 100;
  const clamp01 = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

  // Panel span inside both the felt (safety clearance) and the canvas
  // (zoomed views push felt corners off-screen; clamping to the canvas
  // margin only shrinks the rect, keeping it inside the intersection).
  const top0 = clamp01(minY + safety, minMargin, 1 - minMargin);
  const bottom0 = clamp01(maxY - safety, minMargin, 1 - minMargin);
  const span0 = bottom0 - top0;
  if (!(span0 >= minHeight)) throw new RangeError('Degenerate centre panel');
  const midY = (top0 + bottom0) / 2;

  // Worst-case quad cross-sections over a vertical span [topY, bottomY]:
  // the piecewise-linear side boundaries bend only at corner heights, so
  // sampling the endpoints plus every clamped corner height is exact.
  // Throws when a scanline misses the quad (felt off-screen there).
  const spanBounds = (topY: number, bottomY: number): { leftBound: number; rightBound: number } => {
    const samples = [topY, bottomY, ...corners.map((c) => clamp01(c.y, topY, bottomY))];
    let leftBound = -Infinity;
    let rightBound = Infinity;
    for (const y of samples) {
      const interval = quadIntervalAtY(corners, y);
      if (!interval) throw new RangeError('Centre panel scanline misses the felt');
      leftBound = Math.max(leftBound, interval.minX);
      rightBound = Math.min(rightBound, interval.maxX);
    }
    return { leftBound, rightBound };
  };
  const spanAt = (t: number): { topY: number; bottomY: number } => ({
    topY: top0 + t * (midY - top0),
    bottomY: bottom0 - t * (bottom0 - midY),
  });
  const spanWidthPct = (t: number): number => {
    const { topY, bottomY } = spanAt(t);
    const { leftBound, rightBound } = spanBounds(topY, bottomY);
    return (rightBound - leftBound) * 100 - safetyPct * 2;
  };

  // Panel span: the full felt span (t=0) unless its top/bottom are single
  // vertices (azimuth extremes) leaving only slivers at the ends — then
  // shrink the span symmetrically toward its midpoint until the worst
  // cross-section reaches the minimum width. Width grows monotonically
  // with t while height (span0·(1−t)) shrinks, so bisection on t finds
  // the largest span that still fits. At azimuth 0 the far/near edges are
  // wide, t stays 0, and the result is the original fixed-camera rect.
  let t = 0;
  if (spanWidthPct(0) < MIN_PANEL_WIDTH_PCT) {
    const tMax = 1 - minHeight / span0;
    if (!(tMax > 0) || spanWidthPct(tMax) < MIN_PANEL_WIDTH_PCT) {
      throw new RangeError('Centre panel below minimum width');
    }
    let lo = 0;
    let hi = tMax;
    for (let i = 0; i < 48; i++) {
      const mid = (lo + hi) / 2;
      if (spanWidthPct(mid) >= MIN_PANEL_WIDTH_PCT) hi = mid;
      else lo = mid;
    }
    t = hi;
  }
  const { topY, bottomY } = spanAt(t);

  const { leftBound, rightBound } = spanBounds(topY, bottomY);
  // Clamping an inset UP to the canvas margin only shrinks the panel.
  const leftPct = Math.max(leftBound * 100 + safetyPct, minMargin * 100);
  const rightPct = Math.max((1 - rightBound) * 100 + safetyPct, minMargin * 100);
  const topPct = topY * 100;
  const bottomPct = (1 - bottomY) * 100;
  const widthPct = 100 - leftPct - rightPct;
  const heightPct = 100 - topPct - bottomPct;
  if (!(widthPct >= MIN_PANEL_WIDTH_PCT) || !(heightPct >= MIN_PANEL_HEIGHT_PCT)) {
    throw new RangeError('Centre panel below minimum size');
  }
  return {
    leftPct,
    rightPct,
    topPct,
    bottomPct,
    widthPct,
    feltTopPct: minY * 100,
    feltBottomPct: (1 - maxY) * 100,
    feltFarLeftPct: farLeft.x * 100,
    feltNearLeftPct: nearLeft.x * 100,
  };
}

/**
 * Overlay insets (percent of the square board wrapper) for the 3D centre
 * panel, derived from the projected felt trapezoid at the given camera
 * view — not fixed margins. The felt's far edge is narrower on screen than
 * its near edge (perspective), so the panel rect is the largest
 * axis-aligned rect inside the projected felt quad (plus `safetyPct` of
 * extra clearance from the tile ring on every side), clamped to the
 * canvas. At the square canvas aspect (the 3D board wrapper is always
 * square) the percentages are size-independent: the same insets keep the
 * panel inside the felt at 1366×768 and 1920×1080 alike. With no view
 * (or a view whose felt is mostly off-screen, e.g. zoomed into a corner)
 * the resting-fit insets are used so the buttons always stay reachable.
 */
export function centrePanelInsets(
  aspect: number = 1,
  safetyPct: number = 1.5,
  view?: CameraViewState,
): CentrePanelInsets {
  if (!Number.isFinite(aspect) || aspect <= 0) throw new RangeError(`Invalid aspect: ${aspect}`);
  if (!Number.isFinite(safetyPct) || safetyPct < 0) throw new RangeError(`Invalid safetyPct: ${safetyPct}`);
  try {
    return computeCentrePanelInsets(aspect, safetyPct, view);
  } catch {
    if (!view) throw new RangeError('Invalid centre panel geometry');
    return computeCentrePanelInsets(aspect, safetyPct, undefined);
  }
}

/**
 * Expand centre-panel insets outward around their centre until the panel
 * is at least `minWidthPct` × `minHeightPct` (percent of canvas), clamped
 * to `marginPct` from every canvas edge. Used by popups that must fit
 * everything at once (the auction panel: deed rent table + bidder list +
 * pinned bid row) and may therefore be larger than the felt-derived rect.
 * Insets already meeting the minimums are returned unchanged.
 */
export function expandedCentrePanelInsets(
  insets: CentrePanelInsets,
  minWidthPct: number,
  minHeightPct: number,
  marginPct: number = 3,
): CentrePanelInsets {
  if (!Number.isFinite(minWidthPct) || minWidthPct <= 0) throw new RangeError(`Invalid min width: ${minWidthPct}`);
  if (!Number.isFinite(minHeightPct) || minHeightPct <= 0) throw new RangeError(`Invalid min height: ${minHeightPct}`);
  if (!Number.isFinite(marginPct) || marginPct < 0 || marginPct >= 50) throw new RangeError(`Invalid margin: ${marginPct}`);
  const width = Math.min(Math.max(insets.widthPct, minWidthPct), 100 - marginPct * 2);
  const height = Math.min(Math.max(100 - insets.topPct - insets.bottomPct, minHeightPct), 100 - marginPct * 2);
  const centreX = (insets.leftPct + (100 - insets.rightPct)) / 2;
  const centreY = (insets.topPct + (100 - insets.bottomPct)) / 2;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const leftPct = clamp(centreX - width / 2, marginPct, 100 - marginPct - width);
  const topPct = clamp(centreY - height / 2, marginPct, 100 - marginPct - height);
  return {
    ...insets,
    leftPct,
    rightPct: 100 - leftPct - width,
    topPct,
    bottomPct: 100 - topPct - height,
    widthPct: width,
  };
}

/**
 * Shrink-to-fit scale for the compact (roll/buy/end) centre column, whose
 * natural size is ~285px across (~270–295px tall: title, turn pill, dice
 * slot, status line, button row — plus the docked buy deed when shown).
 * The width terms keep it inside the panel width; the height term mirrors
 * them for the panel height so a flattened felt (low camera elevation,
 * azimuth extremes, zoomed-out views) shrinks the column instead of
 * clipping the button row at the panel's bottom edge. `panelHeightPct` is
 * the live panel height as a percentage of the (square) board wrapper.
 * The 0.42 floor keeps the buttons tappable on tiny boards; 1 is the
 * resting-fit default at 65° where the felt-derived panel is tallest.
 */
export function centreOverlayScale(boardWidthPx: number, panelHeightPct: number): number {
  if (!Number.isFinite(boardWidthPx) || boardWidthPx <= 0) return 1;
  const heightPct = Number.isFinite(panelHeightPct) ? Math.min(100, Math.max(0, panelHeightPct)) : 100;
  const widthScale = Math.min(boardWidthPx / 640, (boardWidthPx * 0.52 - 34) / 285);
  const heightScale = ((boardWidthPx * heightPct) / 100 - 20) / 285;
  return Math.min(1, Math.max(0.42, Math.min(widthScale, heightScale)));
}
