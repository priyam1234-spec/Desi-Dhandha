/**
 * Camera framing for the 3D board. Fixed steep look-down angle and narrow
 * FOV; the distance is computed from the canvas aspect ratio so the whole
 * board (including its base slab) always fits with a margin, at any window
 * shape. The nearest bottom corners are the limiting feature: their depth
 * is the camera distance minus the board's near-edge foreshortening.
 */

export const BOARD_CAMERA_FOV_DEG = 32;
export const BOARD_CAMERA_ELEVATION_DEG = 65;
/** Half-extent of the board base slab (12.5 units across). */
export const BOARD_FIT_HALF_EXTENT = 6.25;
/** Fraction of the half-FOV the board may fill (rest is margin). */
export const BOARD_FIT_FRACTION = 0.96;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function fitCameraDistance(
  aspect: number,
  fovDeg: number = BOARD_CAMERA_FOV_DEG,
  elevationDeg: number = BOARD_CAMERA_ELEVATION_DEG,
  halfExtent: number = BOARD_FIT_HALF_EXTENT,
  fitFraction: number = BOARD_FIT_FRACTION,
): number {
  if (!Number.isFinite(aspect) || aspect <= 0) throw new RangeError(`Invalid aspect ratio: ${aspect}`);
  if (!Number.isFinite(fovDeg) || fovDeg <= 0 || fovDeg >= 180) throw new RangeError(`Invalid FOV: ${fovDeg}`);
  if (!Number.isFinite(elevationDeg) || elevationDeg <= 0 || elevationDeg >= 90) {
    throw new RangeError(`Invalid elevation: ${elevationDeg}`);
  }
  if (!Number.isFinite(halfExtent) || halfExtent <= 0) throw new RangeError(`Invalid half extent: ${halfExtent}`);
  if (!Number.isFinite(fitFraction) || fitFraction <= 0 || fitFraction > 1) {
    throw new RangeError(`Invalid fit fraction: ${fitFraction}`);
  }

  const elevation = toRad(elevationDeg);
  const tanVertical = Math.tan(toRad(fovDeg / 2));
  const tanHorizontal = tanVertical * aspect;
  const nearDepthNeeded =
    (halfExtent * Math.max(1 / tanHorizontal, Math.sin(elevation) / tanVertical)) / fitFraction;
  return halfExtent * Math.cos(elevation) + nearDepthNeeded;
}

export function cameraPositionForAspect(aspect: number): [number, number, number] {
  const distance = fitCameraDistance(aspect);
  const elevation = toRad(BOARD_CAMERA_ELEVATION_DEG);
  return [0, distance * Math.sin(elevation), distance * Math.cos(elevation)];
}
