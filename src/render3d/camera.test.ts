import { describe, expect, it } from 'vitest';
import {
  BOARD_CAMERA_ELEVATION_DEG,
  BOARD_CAMERA_FOV_DEG,
  BOARD_FIT_FRACTION,
  BOARD_FIT_HALF_EXTENT,
  cameraPositionForAspect,
  fitCameraDistance,
} from './camera.ts';

const VIEWPORT_ASPECTS = [
  ['390x844', 390 / 844],
  ['768x1024', 768 / 1024],
  ['1366x900', 1366 / 900],
  ['1920x1080', 1920 / 1080],
  ['square canvas', 1],
] as const;

/** Projects a board-plane point to NDC for the fitted camera (independent check). */
function projectToNdc(aspect: number, px: number, pz: number): { x: number; y: number } {
  const [cx, cy, cz] = cameraPositionForAspect(aspect);
  const elevation = (BOARD_CAMERA_ELEVATION_DEG * Math.PI) / 180;
  const tanVertical = Math.tan(((BOARD_CAMERA_FOV_DEG * Math.PI) / 180) / 2);
  const tanHorizontal = tanVertical * aspect;
  // Camera basis: right = +X, up = (0, cosEl, -sinEl), forward = (0, -sinEl, -cosEl).
  const vx = px - cx;
  const vy = 0 - cy;
  const vz = pz - cz;
  const camX = vx;
  const camY = vy * Math.cos(elevation) - vz * Math.sin(elevation);
  const depth = -vy * Math.sin(elevation) - vz * Math.cos(elevation);
  return { x: camX / (depth * tanHorizontal), y: camY / (depth * tanVertical) };
}

describe('camera constants', () => {
  it('uses a narrow FOV and a steep look-down angle', () => {
    expect(BOARD_CAMERA_FOV_DEG).toBeGreaterThanOrEqual(30);
    expect(BOARD_CAMERA_FOV_DEG).toBeLessThanOrEqual(35);
    expect(BOARD_CAMERA_ELEVATION_DEG).toBeGreaterThanOrEqual(60);
    expect(BOARD_CAMERA_ELEVATION_DEG).toBeLessThanOrEqual(65);
  });
});

describe('fitCameraDistance', () => {
  it('fits all four board corners with margin at common viewport aspects', () => {
    for (const [label, aspect] of VIEWPORT_ASPECTS) {
      const h = BOARD_FIT_HALF_EXTENT;
      for (const px of [-h, h]) {
        for (const pz of [-h, h]) {
          const ndc = projectToNdc(aspect, px, pz);
          expect(Math.abs(ndc.x), `${label} corner(${px},${pz}) x`).toBeLessThanOrEqual(BOARD_FIT_FRACTION + 1e-9);
          expect(Math.abs(ndc.y), `${label} corner(${px},${pz}) y`).toBeLessThanOrEqual(BOARD_FIT_FRACTION + 1e-9);
        }
      }
    }
  });

  it('pulls back further for narrower (portrait) aspects and sits at the elevation angle', () => {
    expect(fitCameraDistance(390 / 844)).toBeGreaterThan(fitCameraDistance(1));
    expect(fitCameraDistance(1)).toBeGreaterThan(fitCameraDistance(1920 / 1080));
    const [x, y, z] = cameraPositionForAspect(1);
    expect(x).toBe(0);
    expect(Math.atan2(y, z)).toBeCloseTo((BOARD_CAMERA_ELEVATION_DEG * Math.PI) / 180, 10);
    expect(Math.hypot(y, z)).toBeCloseTo(fitCameraDistance(1), 10);
  });

  it('rejects invalid inputs', () => {
    expect(() => fitCameraDistance(0)).toThrow(RangeError);
    expect(() => fitCameraDistance(Number.NaN)).toThrow(RangeError);
    expect(() => fitCameraDistance(1, 0)).toThrow(RangeError);
    expect(() => fitCameraDistance(1, 32, 90)).toThrow(RangeError);
  });
});
