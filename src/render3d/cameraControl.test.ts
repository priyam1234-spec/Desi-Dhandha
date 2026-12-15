import { describe, expect, it } from 'vitest';
import {
  ABSOLUTE_MAX_ZOOM,
  AZIMUTH_LIMIT_RAD,
  DEFAULT_CAMERA_VIEW,
  DEFAULT_ELEVATION_DEG,
  DPR_LEVELS,
  ELEVATION_PRESETS,
  FOLLOW_PAUSE_MS,
  MAX_ELEVATION_DEG,
  MIN_ELEVATION_DEG,
  MIN_MAX_ZOOM,
  PINCH_MIN_DISTANCE_CHANGE_PX,
  PINCH_TILT_MIN_VERTICAL_PX,
  SMALLEST_SIDE_FONT_UNITS,
  TARGET_MIN_FONT_PX,
  applyElevationPreset,
  azimuthOf,
  classifyDragAxis,
  classifyPinchGesture,
  clampElevationDeg,
  currentElevationPresetId,
  cycleElevationPreset,
  elevationOf,
  followTargetPoint,
  initialDprCap,
  isFollowPaused,
  isTap,
  isFitView,
  maxZoomForViewport,
  parseCameraSettings,
  rotateCameraView,
  shouldSnapCamera,
  shouldStepDownDpr,
  stepDownDpr,
  tiltCameraView,
  cameraPositionForView,
  clampCameraView,
  easeInOutCubic,
  focusCameraViewForTile,
  interpolateCameraView,
  moveTargetBy,
  pixelsPerUnit,
  recenterCameraView,
  screenDragTargetDelta,
  visibleHalfExtents,
  zoomAboutBoardPoint,
} from './cameraControl.ts';
import type { CameraViewport, CameraViewState } from './cameraControl.ts';
import { BOARD_CAMERA_ELEVATION_DEG, BOARD_CAMERA_FOV_DEG, BOARD_FIT_HALF_EXTENT, cameraPositionForAspect, fitCameraDistance } from './camera.ts';
import { tileIndexToPosition } from './layout.ts';

const SQUARE_390: CameraViewport = { widthPx: 390, heightPx: 390 };
const PORTRAIT_390x844: CameraViewport = { widthPx: 390, heightPx: 844 };
const WIDE_1920x1080: CameraViewport = { widthPx: 1920, heightPx: 1080 };
const VIEWPORTS = [SQUARE_390, PORTRAIT_390x844, WIDE_1920x1080];

/** Independent pinhole projection of a board-plane point for a view. */
function project(view: CameraViewState, viewport: CameraViewport, px: number, pz: number): { x: number; y: number } {
  const aspect = viewport.widthPx / viewport.heightPx;
  const distance = fitCameraDistance(aspect) / view.zoom;
  const elevation = (BOARD_CAMERA_ELEVATION_DEG * Math.PI) / 180;
  const tanVertical = Math.tan(((BOARD_CAMERA_FOV_DEG * Math.PI) / 180) / 2);
  const tanHorizontal = tanVertical * aspect;
  const vx = px - view.targetX;
  const vy = -distance * Math.sin(elevation);
  const vz = pz - view.targetZ - distance * Math.cos(elevation);
  const camY = vy * Math.cos(elevation) - vz * Math.sin(elevation);
  const depth = -vy * Math.sin(elevation) - vz * Math.cos(elevation);
  return { x: vx / (depth * tanHorizontal), y: camY / (depth * tanVertical) };
}

describe('maxZoomForViewport', () => {
  it('reaches ~12px for the smallest side font at 390px canvas width', () => {
    const fitDistance = fitCameraDistance(1);
    const tanH = Math.tan(((BOARD_CAMERA_FOV_DEG * Math.PI) / 180) / 2);
    const pxPerUnitAtFit = 390 / (2 * fitDistance * tanH);
    const fontAtFit = SMALLEST_SIDE_FONT_UNITS * pxPerUnitAtFit;
    expect(fontAtFit).toBeLessThan(6);
    const maxZoom = maxZoomForViewport(SQUARE_390);
    expect(maxZoom * fontAtFit).toBeGreaterThanOrEqual(TARGET_MIN_FONT_PX);
    expect(maxZoom).toBeGreaterThanOrEqual(MIN_MAX_ZOOM);
    expect(maxZoom).toBeLessThanOrEqual(ABSOLUTE_MAX_ZOOM);
  });

  it('floors at MIN_MAX_ZOOM on roomy viewports and caps on tiny ones', () => {
    expect(maxZoomForViewport({ widthPx: 4000, heightPx: 2000 })).toBe(MIN_MAX_ZOOM);
    expect(maxZoomForViewport({ widthPx: 160, heightPx: 160 })).toBe(ABSOLUTE_MAX_ZOOM);
  });

  it('rejects invalid inputs', () => {
    expect(() => maxZoomForViewport({ widthPx: 0, heightPx: 100 })).toThrow(RangeError);
    expect(() => maxZoomForViewport(SQUARE_390, { fontUnits: 0 })).toThrow(RangeError);
    expect(() => maxZoomForViewport(SQUARE_390, { targetFontPx: Number.NaN })).toThrow(RangeError);
  });
});

describe('clampCameraView', () => {
  it('pins the target to the centre at zoom 1 (whole board already fits)', () => {
    for (const vp of VIEWPORTS) {
      const clamped = clampCameraView({ targetX: 99, targetZ: -99, zoom: 1 }, vp);
      expect(clamped.targetX).toBe(0);
      expect(clamped.targetZ).toBe(0);
      expect(clamped.zoom).toBe(1);
    }
  });

  it('clamps zoom into [1, maxZoom] at every viewport', () => {
    for (const vp of VIEWPORTS) {
      expect(clampCameraView({ targetX: 0, targetZ: 0, zoom: 0.2 }, vp).zoom).toBe(1);
      expect(clampCameraView({ targetX: 0, targetZ: 0, zoom: 99 }, vp).zoom).toBe(
        maxZoomForViewport(vp),
      );
    }
  });

  it('keeps the target within slab-derived bounds at several zooms', () => {
    for (const vp of VIEWPORTS) {
      for (const zoom of [1.5, 2.5, 4]) {
        const clamped = clampCameraView({ targetX: 100, targetZ: 100, zoom }, vp);
        const ext = visibleHalfExtents(clamped, vp);
        const h = BOARD_FIT_HALF_EXTENT;
        const boundX = Math.max(0, h - ext.halfWidthX);
        const boundFar = Math.max(0, h - ext.halfFarZ);
        const boundNear = Math.max(0, h - ext.halfNearZ);
        expect(Math.abs(clamped.targetX)).toBeLessThanOrEqual(boundX + 1e-9);
        expect(clamped.targetZ - boundNear).toBeLessThanOrEqual(1e-9);
        expect(clamped.targetZ + boundFar).toBeGreaterThanOrEqual(-1e-9);
        if (ext.halfFarZ < h && ext.halfNearZ < h && ext.halfWidthX < h) {
          expect(clamped.targetZ - ext.halfFarZ).toBeGreaterThanOrEqual(-h - 1e-9);
          expect(clamped.targetZ + ext.halfNearZ).toBeLessThanOrEqual(h + 1e-9);
        }
        const clampedNeg = clampCameraView({ targetX: -100, targetZ: -100, zoom }, vp);
        expect(Math.abs(clampedNeg.targetX)).toBeLessThanOrEqual(boundX + 1e-9);
        expect(clampedNeg.targetZ + boundFar).toBeGreaterThanOrEqual(-1e-9);
      }
    }
  });

  it('respects explicit limits', () => {
    const clamped = clampCameraView({ targetX: 0, targetZ: 0, zoom: 9 }, SQUARE_390, { maxZoom: 2 });
    expect(clamped.zoom).toBe(2);
    expect(() => clampCameraView(DEFAULT_CAMERA_VIEW, SQUARE_390, { maxZoom: 0.5 })).toThrow(RangeError);
  });
});

describe('visibleHalfExtents', () => {
  it('scales inversely with zoom and far edge exceeds near edge', () => {
    const one = visibleHalfExtents({ targetX: 0, targetZ: 0, zoom: 1 }, SQUARE_390);
    const two = visibleHalfExtents({ targetX: 0, targetZ: 0, zoom: 2 }, SQUARE_390);
    expect(two.halfWidthX).toBeCloseTo(one.halfWidthX / 2, 9);
    expect(two.halfFarZ).toBeCloseTo(one.halfFarZ / 2, 9);
    expect(one.halfFarZ).toBeGreaterThan(one.halfNearZ);
    expect(one.halfWidthX).toBeGreaterThan(BOARD_FIT_HALF_EXTENT);
  });
});

describe('zoomAboutBoardPoint', () => {
  it('keeps an interior anchor fixed under the exact projection', () => {
    const cases: Array<{ view: CameraViewState; anchor: { x: number; z: number }; factor: number }> = [
      { view: { targetX: 0, targetZ: 0, zoom: 1 }, anchor: { x: 1, z: 0.5 }, factor: 1.6 },
      { view: { targetX: 0.5, targetZ: -0.5, zoom: 2 }, anchor: { x: -0.5, z: -1 }, factor: 1.3 },
      { view: { targetX: 1.5, targetZ: 1.5, zoom: 3 }, anchor: { x: 2, z: 2 }, factor: 0.7 },
      { view: { targetX: -1, targetZ: 0.5, zoom: 1.5 }, anchor: { x: -0.5, z: 0 }, factor: 1.3 },
    ];
    // Exactness is asserted at the app's square canvas aspect where the
    // clamp does not bind for these interior cases. At wide/portrait
    // aspects the fitter dimension pins the target near centre at low
    // zoom, so the clamp may legitimately drift the anchor — bounded
    // below. (The app's 3D canvas is square, `aspectRatio: 1/1`.)
    for (const { view, anchor, factor } of cases) {
      const before = project(view, SQUARE_390, anchor.x, anchor.z);
      const afterView = zoomAboutBoardPoint(view, anchor, factor, SQUARE_390);
      const after = project(afterView, SQUARE_390, anchor.x, anchor.z);
      expect(Math.abs(after.x - before.x), `factor ${factor} x`).toBeLessThan(1e-6);
      expect(Math.abs(after.y - before.y), `factor ${factor} y`).toBeLessThan(1e-6);
    }
    for (const vp of [PORTRAIT_390x844, WIDE_1920x1080]) {
      const before = project(cases[0].view, vp, cases[0].anchor.x, cases[0].anchor.z);
      const afterView = zoomAboutBoardPoint(cases[0].view, cases[0].anchor, cases[0].factor, vp);
      const after = project(afterView, vp, cases[0].anchor.x, cases[0].anchor.z);
      expect(Math.abs(after.x - before.x)).toBeLessThan(0.1);
      expect(Math.abs(after.y - before.y)).toBeLessThan(0.1);
    }
  });

  it('honours the zoom ceiling and rejects bad factors', () => {
    const zoomed = zoomAboutBoardPoint(DEFAULT_CAMERA_VIEW, { x: 0, z: 0 }, 100, SQUARE_390);
    expect(zoomed.zoom).toBe(maxZoomForViewport(SQUARE_390));
    expect(() => zoomAboutBoardPoint(DEFAULT_CAMERA_VIEW, { x: 0, z: 0 }, 0, SQUARE_390)).toThrow(RangeError);
    expect(() => zoomAboutBoardPoint(DEFAULT_CAMERA_VIEW, { x: 0, z: 0 }, -1, SQUARE_390)).toThrow(RangeError);
  });
});

describe('panning', () => {
  it('moveTargetBy moves and clamps', () => {
    const moved = moveTargetBy({ targetX: 0, targetZ: 0, zoom: 2 }, { x: 1, z: -1 }, SQUARE_390);
    expect(moved.targetX).toBeCloseTo(1, 9);
    expect(moved.targetZ).toBeCloseTo(-1, 9);
    const clamped = moveTargetBy(moved, { x: 100, z: 100 }, SQUARE_390);
    const ext = visibleHalfExtents(moved, SQUARE_390);
    expect(Math.abs(clamped.targetX)).toBeLessThanOrEqual(BOARD_FIT_HALF_EXTENT - ext.halfWidthX + 1e-9);
    expect(clamped.targetZ).toBeLessThanOrEqual(BOARD_FIT_HALF_EXTENT - ext.halfNearZ + 1e-9);
    expect(clamped.targetZ).toBeGreaterThanOrEqual(-(BOARD_FIT_HALF_EXTENT - ext.halfFarZ) - 1e-9);
  });

  it('screen drag right/down moves the target left/far (content follows finger)', () => {
    const view = { targetX: 0, targetZ: 0, zoom: 2.5 };
    const delta = screenDragTargetDelta(60, 80, view, SQUARE_390);
    expect(delta.x).toBeLessThan(0);
    expect(delta.z).toBeLessThan(0);
    const scale = pixelsPerUnit(view, SQUARE_390);
    expect(delta.x).toBeCloseTo(-60 / scale.x, 9);
    expect(delta.z).toBeCloseTo(-80 / scale.z, 9);
  });
});

describe('focusCameraViewForTile', () => {
  it('puts all 40 tile centres on screen at the readability zoom, corners included', () => {
    for (const vp of VIEWPORTS) {
      for (let id = 0; id < 40; id++) {
        const view = focusCameraViewForTile(id, vp);
        expect(view.zoom).toBe(maxZoomForViewport(vp));
        const pos = tileIndexToPosition(id);
        const ndc = project(view, vp, pos.x, pos.z);
        expect(Math.abs(ndc.x), `tile ${id} x ndc ${ndc.x}`).toBeLessThanOrEqual(1 + 1e-9);
        expect(Math.abs(ndc.y), `tile ${id} y ndc ${ndc.y}`).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
  });

  it('throws for out-of-range tiles (via layout)', () => {
    expect(() => focusCameraViewForTile(40, SQUARE_390)).toThrow(RangeError);
    expect(() => focusCameraViewForTile(-1, SQUARE_390)).toThrow(RangeError);
  });
});

describe('recenter + camera position', () => {
  it('recenterCameraView keeps zoom and clamps the point on screen', () => {
    const view = recenterCameraView({ targetX: 0, targetZ: 0, zoom: 2 }, { x: 5.25, z: 5.25 }, SQUARE_390);
    expect(view.zoom).toBe(2);
    const ndc = project(view, SQUARE_390, 5.25, 5.25);
    expect(Math.abs(ndc.x)).toBeLessThanOrEqual(1 + 1e-9);
    expect(Math.abs(ndc.y)).toBeLessThanOrEqual(1 + 1e-9);
  });

  it('cameraPositionForView matches the fitted position at DEFAULT view', () => {
    for (const vp of VIEWPORTS) {
      const aspect = vp.widthPx / vp.heightPx;
      const expected = cameraPositionForAspect(aspect);
      const actual = cameraPositionForView(DEFAULT_CAMERA_VIEW, vp);
      expect(actual[0]).toBeCloseTo(expected[0], 9);
      expect(actual[1]).toBeCloseTo(expected[1], 9);
      expect(actual[2]).toBeCloseTo(expected[2], 9);
    }
  });

  it('isFitView recognises only the resting view', () => {
    expect(isFitView(DEFAULT_CAMERA_VIEW)).toBe(true);
    expect(isFitView({ targetX: 0, targetZ: 0, zoom: 1.01 })).toBe(false);
    expect(isFitView({ targetX: 0.1, targetZ: 0, zoom: 1 })).toBe(false);
  });
});

describe('easing and interpolation', () => {
  it('easeInOutCubic clamps and hits endpoints/midpoint', () => {
    expect(easeInOutCubic(-1)).toBe(0);
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5, 12);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(2)).toBe(1);
    expect(() => easeInOutCubic(Number.NaN)).toThrow(RangeError);
  });

  it('interpolateCameraView hits endpoints and geometric-mean zoom at midpoint', () => {
    const from: CameraViewState = { targetX: -2, targetZ: 1, zoom: 1 };
    const to: CameraViewState = { targetX: 2, targetZ: -1, zoom: 4 };
    expect(interpolateCameraView(from, to, 0)).toEqual(from);
    expect(interpolateCameraView(from, to, 1)).toEqual(to);
    const mid = interpolateCameraView(from, to, 0.5);
    expect(mid.targetX).toBeCloseTo(0, 9);
    expect(mid.targetZ).toBeCloseTo(0, 9);
    expect(mid.zoom).toBeCloseTo(2, 9);
  });
});

describe('tap-vs-drag classifier (isTap)', () => {
  it('treats small, quick presses as taps', () => {
    expect(isTap(0, 0)).toBe(true);
    expect(isTap(6, 299)).toBe(true);
    expect(isTap(3, 150)).toBe(true);
  });

  it('rejects movement beyond 6px or duration at/after 300ms', () => {
    expect(isTap(6.01, 100)).toBe(false);
    expect(isTap(2, 300)).toBe(false);
    expect(isTap(2, 600)).toBe(false);
    expect(isTap(50, 50)).toBe(false);
  });

  it('rejects non-finite inputs', () => {
    expect(() => isTap(Number.NaN, 10)).toThrow(RangeError);
    expect(() => isTap(1, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe('reduced-motion snapping (shouldSnapCamera)', () => {
  it('snaps when reduced motion OR hidden; eases otherwise', () => {
    expect(shouldSnapCamera(true, false)).toBe(true);
    expect(shouldSnapCamera(false, true)).toBe(true);
    expect(shouldSnapCamera(true, true)).toBe(true);
    expect(shouldSnapCamera(false, false)).toBe(false);
  });
});

describe('dpr ceilings and step-down', () => {
  it('initial cap is 2 on desktop and 1.5 on phones', () => {
    expect(initialDprCap(false)).toBe(2);
    expect(initialDprCap(true)).toBe(1.5);
  });

  it('steps down one ladder level at a time and floors at 1', () => {
    expect([...DPR_LEVELS]).toEqual([1, 1.25, 1.5, 2]);
    expect(stepDownDpr(2)).toBe(1.5);
    expect(stepDownDpr(1.5)).toBe(1.25);
    expect(stepDownDpr(1.25)).toBe(1);
    expect(stepDownDpr(1)).toBe(1);
    // Off-ladder values snap to the next lower rung (never raises).
    expect(stepDownDpr(1.8)).toBe(1.5);
    expect(stepDownDpr(3)).toBe(2);
  });

  it('shouldStepDownDpr needs >24ms sustained for ≥2s', () => {
    expect(shouldStepDownDpr(25, 2000)).toBe(true);
    expect(shouldStepDownDpr(24, 5000)).toBe(false);
    expect(shouldStepDownDpr(40, 1999)).toBe(false);
    expect(shouldStepDownDpr(10, 2000)).toBe(false);
  });
});

describe('parseCameraSettings (localStorage)', () => {
  it('defaults on null/invalid JSON', () => {
    expect(parseCameraSettings(null)).toEqual({ follow: false, preset: null });
    expect(parseCameraSettings('not json{')).toEqual({ follow: false, preset: null });
  });

  it('reads a valid follow flag and preset, clamping zoom', () => {
    const good = parseCameraSettings(
      JSON.stringify({ follow: true, preset: { targetX: 1, targetZ: -2, zoom: 2.5 } }),
    );
    expect(good.follow).toBe(true);
    expect(good.preset).toEqual({ targetX: 1, targetZ: -2, zoom: 2.5 });
    const clamped = parseCameraSettings(
      JSON.stringify({ follow: false, preset: { targetX: 0, targetZ: 0, zoom: 99 } }),
    );
    expect(clamped.preset?.zoom).toBe(ABSOLUTE_MAX_ZOOM);
  });

  it('drops malformed presets but keeps a valid follow flag', () => {
    const bad = parseCameraSettings(JSON.stringify({ follow: true, preset: { targetX: 'x' } }));
    expect(bad.follow).toBe(true);
    expect(bad.preset).toBeNull();
    const nonBool = parseCameraSettings(JSON.stringify({ follow: 'yes' }));
    expect(nonBool.follow).toBe(false);
  });
});

describe('follow target selection', () => {
  const players = [
    { position: 0, bankrupt: false },
    { position: 5, bankrupt: false },
    { position: 20, bankrupt: true },
  ];

  it('targets the current player token tile', () => {
    const p0 = tileIndexToPosition(0);
    const p1 = tileIndexToPosition(5);
    expect(followTargetPoint(players, 0)).toEqual({ x: p0.x, z: p0.z });
    expect(followTargetPoint(players, 1)).toEqual({ x: p1.x, z: p1.z });
  });

  it('returns null for bankrupt or out-of-range current player', () => {
    expect(followTargetPoint(players, 2)).toBeNull();
    expect(followTargetPoint(players, 3)).toBeNull();
    expect(followTargetPoint(players, -1)).toBeNull();
    expect(followTargetPoint([], 0)).toBeNull();
  });

  it('pause window: paused until pausedUntil, then resumes after ~4s', () => {
    expect(FOLLOW_PAUSE_MS).toBe(4000);
    const until = 10_000 + FOLLOW_PAUSE_MS;
    expect(isFollowPaused(until, 10_000)).toBe(true);
    expect(isFollowPaused(until, until - 1)).toBe(true);
    expect(isFollowPaused(until, until)).toBe(false);
    expect(isFollowPaused(until, until + 1)).toBe(false);
  });
});

describe('azimuth rotation (±35°)', () => {
  it('default view is due south (azimuth 0)', () => {
    expect(azimuthOf(DEFAULT_CAMERA_VIEW)).toBe(0);
    expect(isFitView(DEFAULT_CAMERA_VIEW)).toBe(true);
    expect(isFitView({ targetX: 0, targetZ: 0, zoom: 1, azimuthRad: 0.2 })).toBe(false);
  });

  it('clampCameraView clamps azimuth to ±35°', () => {
    expect(AZIMUTH_LIMIT_RAD).toBeCloseTo((35 * Math.PI) / 180, 12);
    const pos = clampCameraView({ targetX: 0, targetZ: 0, zoom: 1, azimuthRad: 5 }, SQUARE_390);
    expect(pos.azimuthRad).toBeCloseTo(AZIMUTH_LIMIT_RAD, 12);
    const neg = clampCameraView({ targetX: 0, targetZ: 0, zoom: 1, azimuthRad: -5 }, SQUARE_390);
    expect(neg.azimuthRad).toBeCloseTo(-AZIMUTH_LIMIT_RAD, 12);
    const inside = clampCameraView({ targetX: 0, targetZ: 0, zoom: 1, azimuthRad: 0.3 }, SQUARE_390);
    expect(inside.azimuthRad).toBeCloseTo(0.3, 12);
  });

  it('rotateCameraView rotates then clamps, keeping target/zoom', () => {
    const rotated = rotateCameraView({ targetX: 0, targetZ: 0, zoom: 2, azimuthRad: 0 }, 0.2, SQUARE_390);
    expect(rotated.azimuthRad).toBeCloseTo(0.2, 12);
    expect(rotated.zoom).toBe(2);
    const clamped = rotateCameraView(rotated, 10, SQUARE_390);
    expect(clamped.azimuthRad).toBeCloseTo(AZIMUTH_LIMIT_RAD, 12);
    const back = rotateCameraView(clamped, -10, SQUARE_390);
    expect(back.azimuthRad).toBeCloseTo(-AZIMUTH_LIMIT_RAD, 12);
  });

  it('cameraPositionForView swings the camera sideways with azimuth', () => {
    const south = cameraPositionForView({ targetX: 0, targetZ: 0, zoom: 1, azimuthRad: 0 }, SQUARE_390);
    expect(south[0]).toBeCloseTo(0, 9);
    const east = cameraPositionForView(
      { targetX: 0, targetZ: 0, zoom: 1, azimuthRad: AZIMUTH_LIMIT_RAD },
      SQUARE_390,
    );
    // Rotated toward +X: x grows, z shrinks, height unchanged.
    expect(east[0]).toBeGreaterThan(0);
    expect(east[2]).toBeLessThan(south[2]);
    expect(east[1]).toBeCloseTo(south[1], 9);
  });

  it('focus resets azimuth to 0 for readability', () => {
    const focused = focusCameraViewForTile(5, SQUARE_390);
    expect(focused.azimuthRad).toBe(0);
  });
});

/** Elevation-aware pinhole projection (azimuth 0) for board-corner checks. */
function projectAtElevation(
  elevationDeg: number,
  viewport: CameraViewport,
  px: number,
  pz: number,
): { x: number; y: number } {
  const aspect = viewport.widthPx / viewport.heightPx;
  const distance = fitCameraDistance(aspect, BOARD_CAMERA_FOV_DEG, elevationDeg);
  const elevation = (elevationDeg * Math.PI) / 180;
  const tanVertical = Math.tan(((BOARD_CAMERA_FOV_DEG * Math.PI) / 180) / 2);
  const tanHorizontal = tanVertical * aspect;
  const depth = distance - pz * Math.cos(elevation);
  return {
    x: px / (depth * tanHorizontal),
    y: (-pz * Math.sin(elevation)) / (depth * tanVertical),
  };
}

describe('elevation (tilt) model', () => {
  it('defaults to 65 and clamps to 40–88', () => {
    expect(DEFAULT_ELEVATION_DEG).toBe(65);
    expect(elevationOf(DEFAULT_CAMERA_VIEW)).toBe(65);
    expect(elevationOf({ targetX: 0, targetZ: 0, zoom: 1, elevationDeg: 10 })).toBe(MIN_ELEVATION_DEG);
    expect(elevationOf({ targetX: 0, targetZ: 0, zoom: 1, elevationDeg: 120 })).toBe(MAX_ELEVATION_DEG);
    expect(clampElevationDeg(Number.NaN)).toBe(65);
    expect(clampElevationDeg(45)).toBe(45);
  });

  it('keeps every board-slab corner inside the frustum at 40, 65 and 88 degrees', () => {
    const h = BOARD_FIT_HALF_EXTENT;
    const corners = [
      [-h, -h],
      [h, -h],
      [-h, h],
      [h, h],
    ] as const;
    for (const vp of VIEWPORTS) {
      for (const elev of [MIN_ELEVATION_DEG, 65, MAX_ELEVATION_DEG]) {
        for (const [px, pz] of corners) {
          const ndc = projectAtElevation(elev, vp, px, pz);
          expect(Math.abs(ndc.x), `elev ${elev} corner ${px},${pz} x`).toBeLessThanOrEqual(1 + 1e-9);
          expect(Math.abs(ndc.y), `elev ${elev} corner ${px},${pz} y`).toBeLessThanOrEqual(1 + 1e-9);
        }
        // The clamped view itself must agree: zoom-1 target pinned centre.
        const view = clampCameraView({ targetX: 5, targetZ: 5, zoom: 1, elevationDeg: elev }, vp);
        expect(view.elevationDeg).toBe(elev);
        expect(view.targetX).toBe(0);
        expect(view.targetZ).toBe(0);
      }
    }
  });

  it('pan slab clamp respects elevation-specific extents at several zooms', () => {
    for (const elev of [MIN_ELEVATION_DEG, 55, 65, MAX_ELEVATION_DEG]) {
      for (const zoom of [1.5, 3]) {
        const clamped = clampCameraView({ targetX: 100, targetZ: 100, zoom, elevationDeg: elev }, SQUARE_390);
        const ext = visibleHalfExtents(clamped, SQUARE_390);
        const h = BOARD_FIT_HALF_EXTENT;
        expect(Math.abs(clamped.targetX)).toBeLessThanOrEqual(Math.max(0, h - ext.halfWidthX * (1 + 0)) + 1e-9);
        expect(clamped.targetZ).toBeLessThanOrEqual(Math.max(0, h - ext.halfNearZ) + 1e-9);
        expect(clamped.targetZ).toBeGreaterThanOrEqual(-Math.max(0, h - ext.halfFarZ) - 1e-9);
      }
    }
  });

  it('tiltCameraView steps and clamps at both limits', () => {
    const base: CameraViewState = { targetX: 0, targetZ: 0, zoom: 1, elevationDeg: 65 };
    expect(tiltCameraView(base, 5, SQUARE_390).elevationDeg).toBe(70);
    expect(tiltCameraView(base, -5, SQUARE_390).elevationDeg).toBe(60);
    expect(tiltCameraView(base, 100, SQUARE_390).elevationDeg).toBe(MAX_ELEVATION_DEG);
    expect(tiltCameraView(base, -100, SQUARE_390).elevationDeg).toBe(MIN_ELEVATION_DEG);
    expect(() => tiltCameraView(base, Number.NaN, SQUARE_390)).toThrow(RangeError);
  });

  it('presets cycle Low → Default → Top → Low from the nearest preset', () => {
    expect(ELEVATION_PRESETS.map((p) => p.id)).toEqual(['low', 'default', 'top']);
    expect(ELEVATION_PRESETS.map((p) => p.elevationDeg)).toEqual([40, 65, 85]);
    const low: CameraViewState = { targetX: 0, targetZ: 0, zoom: 2, elevationDeg: 40 };
    expect(currentElevationPresetId(low)).toBe('low');
    expect(currentElevationPresetId({ ...low, elevationDeg: 55 })).toBe('default');
    expect(currentElevationPresetId({ ...low, elevationDeg: 80 })).toBe('top');
    expect(cycleElevationPreset(low, SQUARE_390).elevationDeg).toBe(65);
    expect(cycleElevationPreset({ ...low, elevationDeg: 65 }, SQUARE_390).elevationDeg).toBe(85);
    expect(cycleElevationPreset({ ...low, elevationDeg: 85 }, SQUARE_390).elevationDeg).toBe(40);
    // Presets keep zoom/target, and unknown ids are rejected.
    const applied = applyElevationPreset({ targetX: 0, targetZ: 0, zoom: 2, elevationDeg: 40 }, 'top', SQUARE_390);
    expect(applied.zoom).toBe(2);
    expect(applied.elevationDeg).toBe(85);
    expect(() => applyElevationPreset(low, 'sideways' as never, SQUARE_390)).toThrow(RangeError);
  });

  it('rotate/focus/interpolate preserve the chosen tilt', () => {
    const tilted: CameraViewState = { targetX: 0, targetZ: 0, zoom: 2, elevationDeg: 40 };
    expect(rotateCameraView(tilted, 0.2, SQUARE_390).elevationDeg).toBe(40);
    expect(moveTargetBy(tilted, { x: 0.5, z: 0.5 }, SQUARE_390).elevationDeg).toBe(40);
    expect(zoomAboutBoardPoint(tilted, { x: 0, z: 0 }, 1.2, SQUARE_390).elevationDeg).toBe(40);
    expect(recenterCameraView(tilted, { x: 1, z: 1 }, SQUARE_390).elevationDeg).toBe(40);
    const focused = focusCameraViewForTile(5, SQUARE_390, undefined, 40);
    expect(focused.elevationDeg).toBe(40);
    expect(focused.zoom).toBe(maxZoomForViewport(SQUARE_390, { elevationDeg: 40 }));
    const mid = interpolateCameraView(tilted, { ...tilted, elevationDeg: 80 }, 0.5);
    expect(mid.elevationDeg).toBeCloseTo(60, 9);
    // Absent on both endpoints stays absent (endpoint equality preserved).
    const plain: CameraViewState = { targetX: 0, targetZ: 0, zoom: 1 };
    expect(interpolateCameraView(plain, plain, 0.5).elevationDeg).toBeUndefined();
  });

  it('isFitView and the zoom ceiling account for elevation', () => {
    expect(isFitView({ targetX: 0, targetZ: 0, zoom: 1, elevationDeg: 40 })).toBe(false);
    expect(isFitView({ targetX: 0, targetZ: 0, zoom: 1, elevationDeg: 65 })).toBe(true);
    const atMin = maxZoomForViewport(SQUARE_390, { elevationDeg: MIN_ELEVATION_DEG });
    expect(atMin).toBeGreaterThanOrEqual(MIN_MAX_ZOOM);
    expect(atMin).toBeLessThanOrEqual(ABSOLUTE_MAX_ZOOM);
    // Camera height follows the elevation angle.
    const low = cameraPositionForView({ targetX: 0, targetZ: 0, zoom: 1, elevationDeg: MIN_ELEVATION_DEG }, SQUARE_390);
    const steep = cameraPositionForView({ targetX: 0, targetZ: 0, zoom: 1, elevationDeg: 88 }, SQUARE_390);
    expect(Math.atan2(low[1], low[2])).toBeCloseTo((MIN_ELEVATION_DEG * Math.PI) / 180, 9);
    expect(Math.atan2(steep[1], steep[2])).toBeCloseTo((88 * Math.PI) / 180, 9);
  });

  it('persists elevationDeg clamped, dropping invalid values', () => {
    const saved = parseCameraSettings(
      JSON.stringify({ follow: false, preset: { targetX: 0, targetZ: 0, zoom: 1, elevationDeg: 45 } }),
    );
    expect(saved.preset?.elevationDeg).toBe(45);
    const over = parseCameraSettings(
      JSON.stringify({ follow: false, preset: { targetX: 0, targetZ: 0, zoom: 1, elevationDeg: 200 } }),
    );
    expect(over.preset?.elevationDeg).toBe(MAX_ELEVATION_DEG);
    const invalid = parseCameraSettings(
      JSON.stringify({ follow: false, preset: { targetX: 0, targetZ: 0, zoom: 1, elevationDeg: 'high' } }),
    );
    expect(invalid.preset?.elevationDeg).toBeUndefined();
  });
});

describe('gesture classifiers (drag axis, pinch vs tilt)', () => {
  it('classifyDragAxis honours the deadzone and picks the dominant axis', () => {
    expect(classifyDragAxis(0, 0)).toBeNull();
    expect(classifyDragAxis(8, 0)).toBeNull();
    expect(classifyDragAxis(0, 8)).toBeNull();
    expect(classifyDragAxis(30, 4)).toBe('x');
    expect(classifyDragAxis(4, -30)).toBe('y');
    expect(classifyDragAxis(-20, -20)).toBe('x');
    expect(() => classifyDragAxis(Number.NaN, 0)).toThrow(RangeError);
  });

  it('classifyPinchGesture locks tilt only on dominant vertical travel', () => {
    const vertMin = PINCH_TILT_MIN_VERTICAL_PX;
    const distMin = PINCH_MIN_DISTANCE_CHANGE_PX;
    expect(classifyPinchGesture({ pinchChangePx: 0, midpointVerticalPx: 0 })).toBe('undecided');
    expect(classifyPinchGesture({ pinchChangePx: 60, midpointVerticalPx: 10 })).toBe('pinch');
    expect(classifyPinchGesture({ pinchChangePx: distMin, midpointVerticalPx: 0 })).toBe('pinch');
    expect(classifyPinchGesture({ pinchChangePx: 4, midpointVerticalPx: -vertMin })).toBe('tilt');
    // Vertical travel not dominating 1.5× the pinch change stays undecided.
    expect(classifyPinchGesture({ pinchChangePx: 40, midpointVerticalPx: 50 })).toBe('undecided');
    // A locked kind never flips for the rest of the gesture.
    expect(classifyPinchGesture({ pinchChangePx: 200, midpointVerticalPx: 0, locked: 'tilt' })).toBe('tilt');
    expect(classifyPinchGesture({ pinchChangePx: 0, midpointVerticalPx: 300, locked: 'pinch' })).toBe('pinch');
    expect(() => classifyPinchGesture({ pinchChangePx: Number.NaN, midpointVerticalPx: 0 })).toThrow(RangeError);
  });
});
