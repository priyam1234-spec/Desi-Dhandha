/**
 * Pure camera-control math for the 3D board (Phase 5): zoom-about-point,
 * pan clamping, readability-based zoom limits, tile focus and easing.
 * Framework-free and DOM-free like `camera.ts` — no THREE imports — so it
 * runs headless in unit tests. `Board3D` is the only consumer and stays a
 * read-only view; this module only moves the camera.
 *
 * Camera model (unchanged from `camera.ts`): fixed 65° elevation from the
 * south (+Z), 32° vertical FOV, looking at the view target on the board
 * plane. Zoom 1 is the aspect-fitted distance that shows the whole board;
 * zoom `z` is that distance divided by `z`. There is deliberately no
 * rotation/elevation control.
 *
 * Pan clamping keeps the visible rectangle on the board plane inside the
 * base slab (half-extent `BOARD_FIT_HALF_EXTENT`), so the camera centre can
 * never be panned into the void. At zoom 1 the whole board already fits, so
 * the only legal target is the centre (no pan). Focused corner tiles stay
 * fully visible because the clamp bound is the slab edge minus the visible
 * half-extent, which still covers every tile centre.
 */
import {
  BOARD_CAMERA_ELEVATION_DEG,
  BOARD_CAMERA_FOV_DEG,
  BOARD_FIT_HALF_EXTENT,
  fitCameraDistance,
} from './camera.ts';
import { tileIndexToPosition } from './layout.ts';

/** A point on the board plane (XZ, board units). */
export interface BoardPoint {
  x: number;
  z: number;
}

export interface CameraViewState {
  /** Camera target (look-at point) on the board plane, board units. */
  targetX: number;
  targetZ: number;
  /** 1 = whole board fitted; >1 zoomed in. Distance = fit distance / zoom. */
  zoom: number;
  /** Azimuth rotation around the target, radians (0 = due south). Clamped to ±35°. */
  azimuthRad?: number;
}

export interface CameraViewport {
  widthPx: number;
  heightPx: number;
}

export interface CameraLimits {
  /** Hard zoom ceiling for this viewport (see `maxZoomForViewport`). */
  maxZoom: number;
}

/** The resting view: whole board fitted, centred, due south. */
export const DEFAULT_CAMERA_VIEW: CameraViewState = { targetX: 0, targetZ: 0, zoom: 1, azimuthRad: 0 };

/** Azimuth limit (radians): rotation is clamped to ±35° from due south. */
export const AZIMUTH_LIMIT_RAD = (35 * Math.PI) / 180;
/** Drag distance → azimuth: radians per horizontal pixel at fit view. */
export const AZIMUTH_PER_PX = 0.005;

/** Azimuth of a view in radians (absent ⇒ 0, due south). */
export function azimuthOf(view: CameraViewState): number {
  return view.azimuthRad ?? 0;
}

/**
 * Smallest side-tile name font, in board units. The rotated side-text
 * budget (`rotatedSideTextLayout`) caps icon+price side tiles
 * (12/15/35/38) at ~0.182 units, and the building strip beside the band
 * shrinks those to ~0.114 units — the measured worst case (Step 6
 * verification, 390px square canvas: 0.114 units ≈ 3.1px at fit view).
 * The zoom ceiling is computed from this worst case so every side-tile
 * name reaches the 12px target at max zoom on phone-sized canvases.
 */
export const SMALLEST_SIDE_FONT_UNITS = 0.114;
/** Minimum acceptable projected name height on screen, CSS px. */
export const TARGET_MIN_FONT_PX = 12;
/** Zoom floor: even roomy viewports may always zoom to at least this. */
export const MIN_MAX_ZOOM = 4;
/** Absolute zoom ceiling regardless of viewport (texture/perf guardrail). */
export const ABSOLUTE_MAX_ZOOM = 5;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value)) + 0;
}

function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) throw new RangeError(`Invalid ${name}: ${value}`);
}

function assertViewport(viewport: CameraViewport): void {
  assertFinite('viewport width', viewport.widthPx);
  assertFinite('viewport height', viewport.heightPx);
  if (viewport.widthPx <= 0 || viewport.heightPx <= 0) {
    throw new RangeError(`Invalid viewport: ${viewport.widthPx}x${viewport.heightPx}`);
  }
}

function assertView(view: CameraViewState): void {
  assertFinite('targetX', view.targetX);
  assertFinite('targetZ', view.targetZ);
  assertFinite('zoom', view.zoom);
  if (view.zoom <= 0) throw new RangeError(`Invalid zoom: ${view.zoom}`);
  if (view.azimuthRad !== undefined) assertFinite('azimuthRad', view.azimuthRad);
}

function tanHalfFov(): number {
  return Math.tan(toRad(BOARD_CAMERA_FOV_DEG / 2));
}

function elevationRad(): number {
  return toRad(BOARD_CAMERA_ELEVATION_DEG);
}

/** Camera distance (target to camera) at the view's zoom for this viewport. */
export function cameraDistanceForView(view: CameraViewState, viewport: CameraViewport): number {
  assertView(view);
  assertViewport(viewport);
  return fitCameraDistance(viewport.widthPx / viewport.heightPx) / view.zoom;
}

/** World position of the camera for a view (target + fixed-elevation offset, rotated by azimuth). */
export function cameraPositionForView(
  view: CameraViewState,
  viewport: CameraViewport,
): [number, number, number] {
  const distance = cameraDistanceForView(view, viewport);
  const elevation = elevationRad();
  const az = azimuthOf(view);
  const cosEl = Math.cos(elevation);
  return [
    view.targetX + distance * Math.sin(az) * cosEl,
    distance * Math.sin(elevation),
    view.targetZ + distance * Math.cos(az) * cosEl,
  ];
}

/**
 * Zoom ceiling for a viewport: the zoom at which the smallest side-tile
 * name font projects to `targetFontPx` (default 12px), floored at
 * `MIN_MAX_ZOOM` and capped at `ABSOLUTE_MAX_ZOOM`. At the fitted distance
 * the horizontal scale is `widthPx / (2 * fitDistance * tanHalfFov)` CSS px
 * per board unit (side-tile letter height runs along X, so it is not
 * foreshortened), and zooming scales that linearly.
 */
export function maxZoomForViewport(
  viewport: CameraViewport,
  options?: { targetFontPx?: number; fontUnits?: number },
): number {
  assertViewport(viewport);
  const targetFontPx = options?.targetFontPx ?? TARGET_MIN_FONT_PX;
  const fontUnits = options?.fontUnits ?? SMALLEST_SIDE_FONT_UNITS;
  assertFinite('targetFontPx', targetFontPx);
  assertFinite('fontUnits', fontUnits);
  if (targetFontPx <= 0) throw new RangeError(`Invalid targetFontPx: ${targetFontPx}`);
  if (fontUnits <= 0) throw new RangeError(`Invalid fontUnits: ${fontUnits}`);
  const fitDistance = fitCameraDistance(viewport.widthPx / viewport.heightPx);
  const pxPerUnitAtFit = viewport.widthPx / (2 * fitDistance * tanHalfFov());
  const readableZoom = targetFontPx / (fontUnits * pxPerUnitAtFit);
  return clamp(readableZoom, MIN_MAX_ZOOM, ABSOLUTE_MAX_ZOOM);
}

export interface VisibleHalfExtents {
  /** Distance target→camera at this zoom. */
  distance: number;
  /**
   * Half-width of the visible board-plane rect along X, worst case over
   * the visible depth range (depth grows toward the far edge, so the
   * far corners are the widest — using the target-depth width would let
   * far corners leave the slab/screen).
   */
  halfWidthX: number;
  /** Half-depth toward the far edge (−Z): larger, perspective stretches it. */
  halfFarZ: number;
  /** Half-depth toward the near edge (+Z). */
  halfNearZ: number;
}

/**
 * Half-extents of the board-plane rectangle visible through this viewport,
 * solved exactly from the pinhole model at the target column: for a point
 * at board-plane offset (dx, dz) from the target, NDC is
 * `(dx, −dz·sinE) / ((distance − dz·cosE) · tan)`, so the screen edges
 * (|NDC| = 1) give the extents below.
 */
export function visibleHalfExtents(view: CameraViewState, viewport: CameraViewport): VisibleHalfExtents {
  const distance = cameraDistanceForView(view, viewport);
  const tan = tanHalfFov();
  const sinE = Math.sin(elevationRad());
  const cosE = Math.cos(elevationRad());
  const aspect = viewport.widthPx / viewport.heightPx;
  const halfFarZ = (distance * tan) / (sinE - cosE * tan);
  const halfNearZ = (distance * tan) / (sinE + cosE * tan);
  const depthAtFarEdge = distance + halfFarZ * cosE;
  return {
    distance,
    halfWidthX: depthAtFarEdge * tan * aspect,
    halfFarZ,
    halfNearZ,
  };
}

/**
 * Clamp a view to legal values: zoom within `[1, maxZoom]` (defaulting to
 * the readability ceiling for the viewport) and target such that the whole
 * visible rectangle stays inside the base slab. When the visible rectangle
 * is larger than the slab (zoom 1), the target is pinned to the centre.
 */
export function clampCameraView(
  view: CameraViewState,
  viewport: CameraViewport,
  limits?: CameraLimits,
): CameraViewState {
  assertView(view);
  assertViewport(viewport);
  const maxZoom = limits?.maxZoom ?? maxZoomForViewport(viewport);
  assertFinite('maxZoom', maxZoom);
  if (maxZoom < 1) throw new RangeError(`Invalid maxZoom: ${maxZoom}`);
  const zoom = clamp(view.zoom, 1, maxZoom);
  const azimuthRad = clamp(azimuthOf(view), -AZIMUTH_LIMIT_RAD, AZIMUTH_LIMIT_RAD);
  const { halfWidthX, halfFarZ, halfNearZ } = visibleHalfExtents({ ...view, zoom, azimuthRad }, viewport);
  // Rotating the camera swings the visible rect; inflate the extents
  // conservatively (by |sin az|) so the clamped target still keeps the
  // whole visible rect inside the slab at any legal azimuth.
  const inflate = 1 + Math.abs(Math.sin(azimuthRad));
  const boundX = Math.max(0, BOARD_FIT_HALF_EXTENT - halfWidthX * inflate);
  const boundFarZ = Math.max(0, BOARD_FIT_HALF_EXTENT - halfFarZ * inflate);
  const boundNearZ = Math.max(0, BOARD_FIT_HALF_EXTENT - halfNearZ * inflate);
  return {
    targetX: clamp(view.targetX, -boundX, boundX),
    targetZ: clamp(view.targetZ, -boundFarZ, boundNearZ),
    zoom,
    azimuthRad,
  };
}

/**
 * Zoom by `factor` (>1 in, <1 out) keeping the board-plane point `anchor`
 * under the same screen position. Solved exactly from the pinhole model:
 * the anchor's NDC ratios `dx/depth` and `dz/depth` are preserved, giving
 * the new target offset directly. The result is clamped, so at the pan
 * bounds the anchor may drift — that is the clamp winning, by design.
 */
export function zoomAboutBoardPoint(
  view: CameraViewState,
  anchor: BoardPoint,
  factor: number,
  viewport: CameraViewport,
  limits?: CameraLimits,
): CameraViewState {
  assertView(view);
  assertViewport(viewport);
  assertFinite('anchor.x', anchor.x);
  assertFinite('anchor.z', anchor.z);
  assertFinite('factor', factor);
  if (factor <= 0) throw new RangeError(`Invalid zoom factor: ${factor}`);
  const maxZoom = limits?.maxZoom ?? maxZoomForViewport(viewport);
  const zoom = clamp(view.zoom * factor, 1, maxZoom);
  if (zoom === view.zoom) return clampCameraView(view, viewport, limits);
  const elevation = elevationRad();
  const cosE = Math.cos(elevation);
  const aspect = viewport.widthPx / viewport.heightPx;
  const fitDistance = fitCameraDistance(aspect);
  const oldDistance = fitDistance / view.zoom;
  const newDistance = fitDistance / zoom;
  const dx = anchor.x - view.targetX;
  const dz = anchor.z - view.targetZ;
  const oldDepth = oldDistance - dz * cosE;
  const ratioX = dx / oldDepth;
  const ratioZ = dz / oldDepth;
  const newDepth = newDistance / (1 + ratioZ * cosE);
  const newTargetX = anchor.x - ratioX * newDepth;
  const newTargetZ = anchor.z - ratioZ * newDepth;
  return clampCameraView(
    { targetX: newTargetX, targetZ: newTargetZ, zoom, azimuthRad: view.azimuthRad },
    viewport,
    limits,
  );
}

/** Move the target by a world delta (board units), clamped. */
export function moveTargetBy(
  view: CameraViewState,
  delta: BoardPoint,
  viewport: CameraViewport,
  limits?: CameraLimits,
): CameraViewState {
  assertView(view);
  assertFinite('delta.x', delta.x);
  assertFinite('delta.z', delta.z);
  return clampCameraView(
    { targetX: view.targetX + delta.x, targetZ: view.targetZ + delta.z, zoom: view.zoom, azimuthRad: view.azimuthRad },
    viewport,
    limits,
  );
}

/** Screen scale at the target depth: CSS px per board unit along X and Z. */
export function pixelsPerUnit(
  view: CameraViewState,
  viewport: CameraViewport,
): { x: number; z: number } {
  const distance = cameraDistanceForView(view, viewport);
  const tan = tanHalfFov();
  return {
    x: viewport.widthPx / (2 * distance * tan * (viewport.widthPx / viewport.heightPx)),
    z: (viewport.heightPx / (2 * distance * tan)) * Math.sin(elevationRad()),
  };
}

/**
 * Target delta for a content-follow screen drag: dragging right/down moves
 * the board with the finger, so the target moves the opposite way in X;
 * in Z a downward drag moves the target toward the far edge (−Z). Callers
 * pass the delta to `moveTargetBy`.
 */
export function screenDragTargetDelta(
  dxPx: number,
  dyPx: number,
  view: CameraViewState,
  viewport: CameraViewport,
): BoardPoint {
  assertFinite('dxPx', dxPx);
  assertFinite('dyPx', dyPx);
  const scale = pixelsPerUnit(view, viewport);
  return { x: -dxPx / scale.x, z: -dyPx / scale.z };
}

/**
 * View that centres a board point at the current zoom (used by follow
 * mode), clamped so the point is on screen whenever legally possible.
 */
export function recenterCameraView(
  view: CameraViewState,
  point: BoardPoint,
  viewport: CameraViewport,
  limits?: CameraLimits,
): CameraViewState {
  assertView(view);
  assertFinite('point.x', point.x);
  assertFinite('point.z', point.z);
  return clampCameraView(
    { targetX: point.x, targetZ: point.z, zoom: view.zoom, azimuthRad: view.azimuthRad },
    viewport,
    limits,
  );
}

/**
 * View focused on a tile: target on the tile centre (clamped into the slab)
 * at the readability zoom ceiling, so its name projects to ~12px+ on small
 * screens. Corner tiles sit near the screen edge after clamping but remain
 * fully visible.
 */
export function focusCameraViewForTile(
  tileId: number,
  viewport: CameraViewport,
  limits?: CameraLimits,
): CameraViewState {
  const pos = tileIndexToPosition(tileId);
  const maxZoom = limits?.maxZoom ?? maxZoomForViewport(viewport);
  // Azimuth 0 (due south) keeps the printed tile text upright/readable.
  return clampCameraView({ targetX: pos.x, targetZ: pos.z, zoom: maxZoom, azimuthRad: 0 }, viewport, limits);
}

/** Standard cubic ease-in-out on t clamped to [0, 1]. */
export function easeInOutCubic(t: number): number {
  assertFinite('t', t);
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/**
 * Interpolate between views at eased progress `t` (raw 0..1 in). Target is
 * linear; zoom is geometric (constant perceived speed). Endpoints are
 * returned unclamped-exact: t=0 → from, t=1 → to (clamping is the caller's
 * job via `clampCameraView`, keeping animation free of surprises).
 */
export function interpolateCameraView(
  from: CameraViewState,
  to: CameraViewState,
  t: number,
): CameraViewState {
  assertView(from);
  assertView(to);
  const e = easeInOutCubic(t);
  const result: CameraViewState = {
    targetX: from.targetX + (to.targetX - from.targetX) * e,
    targetZ: from.targetZ + (to.targetZ - from.targetZ) * e,
    zoom: from.zoom * Math.pow(to.zoom / from.zoom, e),
  };
  // Include azimuth only when an endpoint carries it, preserving the exact
  // shape of azimuth-less views (endpoint equality).
  if (from.azimuthRad !== undefined || to.azimuthRad !== undefined) {
    const fromAz = azimuthOf(from);
    result.azimuthRad = fromAz + (azimuthOf(to) - fromAz) * e;
  }
  return result;
}

/** Rotate the view by `deltaRad` of azimuth (clamped to ±35°), target/zoom kept. */
export function rotateCameraView(
  view: CameraViewState,
  deltaRad: number,
  viewport: CameraViewport,
  limits?: CameraLimits,
): CameraViewState {
  assertView(view);
  assertFinite('deltaRad', deltaRad);
  return clampCameraView(
    { targetX: view.targetX, targetZ: view.targetZ, zoom: view.zoom, azimuthRad: azimuthOf(view) + deltaRad },
    viewport,
    limits,
  );
}

/** True when the view is the resting whole-board fit (within epsilon). */
export function isFitView(view: CameraViewState): boolean {
  assertView(view);
  return (
    Math.abs(view.zoom - 1) < 1e-9 &&
    Math.abs(view.targetX) < 1e-9 &&
    Math.abs(view.targetZ) < 1e-9 &&
    Math.abs(azimuthOf(view)) < 1e-9
  );
}

/** Tap-vs-drag thresholds (Step 2): a tap is ≤6px movement in <300ms. */
export const TAP_MOVE_PX = 6;
export const TAP_TIME_MS = 300;

/** True when a press counts as a tap (not a camera drag). */
export function isTap(movedPx: number, elapsedMs: number): boolean {
  assertFinite('movedPx', movedPx);
  assertFinite('elapsedMs', elapsedMs);
  return movedPx <= TAP_MOVE_PX && elapsedMs < TAP_TIME_MS;
}

/** Reduced-motion (or hidden tab) ⇒ camera moves snap instead of easing. */
export function shouldSnapCamera(reducedMotion: boolean, hidden: boolean): boolean {
  return reducedMotion || hidden;
}

/** Ordered DPR ceilings, low → high. Phones start at 1.5, desktops at 2. */
export const DPR_LEVELS: readonly number[] = [1, 1.25, 1.5, 2];

/** Initial DPR ceiling for this device class. */
export function initialDprCap(isPhone: boolean): number {
  return isPhone ? 1.5 : 2;
}

/** One step down the DPR ladder (never below 1; never raises). */
export function stepDownDpr(current: number): number {
  assertFinite('current', current);
  let next = 1;
  for (const level of DPR_LEVELS) {
    if (level < current) next = level;
  }
  return next;
}

/** Step down when avg frame time stays above ~24ms for ~2s. */
export function shouldStepDownDpr(avgFrameMs: number, sustainedMs: number): boolean {
  assertFinite('avgFrameMs', avgFrameMs);
  assertFinite('sustainedMs', sustainedMs);
  return avgFrameMs > 24 && sustainedMs >= 2000;
}

/** Parsed camera settings persisted to localStorage ('dd-camera'). */
export interface CameraSettings {
  follow: boolean;
  preset: CameraViewState | null;
}

/** Parse/validate persisted settings; any invalid shape falls back to defaults. */
export function parseCameraSettings(raw: string | null): CameraSettings {
  if (!raw) return { follow: false, preset: null };
  try {
    const parsed = JSON.parse(raw) as { follow?: unknown; preset?: unknown };
    const follow = parsed.follow === true;
    const p = parsed.preset as Partial<CameraViewState> | undefined;
    let preset: CameraViewState | null = null;
    if (
      p &&
      typeof p.targetX === 'number' &&
      typeof p.targetZ === 'number' &&
      typeof p.zoom === 'number' &&
      Number.isFinite(p.targetX) &&
      Number.isFinite(p.targetZ) &&
      Number.isFinite(p.zoom) &&
      p.zoom > 0
    ) {
      preset = { targetX: p.targetX, targetZ: p.targetZ, zoom: Math.min(Math.max(p.zoom, 1), ABSOLUTE_MAX_ZOOM) };
    }
    return { follow, preset };
  } catch {
    return { follow: false, preset: null };
  }
}

/** How long a manual camera gesture pauses Follow before it resumes. */
export const FOLLOW_PAUSE_MS = 4000;

/** Minimal player shape needed to pick the follow target. */
export interface FollowPlayerLike {
  position: number;
  bankrupt: boolean;
}

/**
 * Board point Follow centres on: the current player's token tile, or `null`
 * when there is no current player / they are bankrupt (nothing to follow).
 */
export function followTargetPoint(
  players: ReadonlyArray<FollowPlayerLike>,
  currentIdx: number,
): BoardPoint | null {
  if (!Number.isInteger(currentIdx) || currentIdx < 0 || currentIdx >= players.length) return null;
  const player = players[currentIdx];
  if (!player || player.bankrupt) return null;
  const pos = tileIndexToPosition(player.position);
  return { x: pos.x, z: pos.z };
}

/** True while Follow is paused (manual gesture within the pause window). */
export function isFollowPaused(pausedUntilMs: number, nowMs: number): boolean {
  return nowMs < pausedUntilMs;
}
