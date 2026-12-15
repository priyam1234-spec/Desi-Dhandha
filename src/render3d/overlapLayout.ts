/**
 * Pure overlap rules for 3D mode: the single z-index scale, the camera
 * toolbar placement rule, and rectangle intersection for hover-card
 * collision checks. DOM/WebGL-free so the rules are unit-testable.
 */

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
