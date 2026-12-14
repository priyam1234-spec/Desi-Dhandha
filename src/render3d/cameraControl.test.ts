import { describe, expect, it } from 'vitest';
import {
  ABSOLUTE_MAX_ZOOM,
  DEFAULT_CAMERA_VIEW,
  MIN_MAX_ZOOM,
  SMALLEST_SIDE_FONT_UNITS,
  TARGET_MIN_FONT_PX,
  cameraPositionForView,
  clampCameraView,
  easeInOutCubic,
  focusCameraViewForTile,
  interpolateCameraView,
  isFitView,
  maxZoomForViewport,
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
