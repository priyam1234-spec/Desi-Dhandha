import { describe, expect, it } from 'vitest';
import {
  FELT_HALF_EXTENT,
  TOOLBAR_LABEL_MIN_VIEWPORT_PX,
  TOOLBAR_PHONE_MAX_VIEWPORT_PX,
  Z_INDEX,
  centreOverlayScale,
  centrePanelInsets,
  expandedCentrePanelInsets,
  projectBoardPointToScreenFraction,
  rectsIntersect,
  toolbarPlacement,
} from './overlapLayout.ts';
import type { ScreenFraction } from './overlapLayout.ts';
import { clampCameraView } from './cameraControl.ts';
import type { CameraViewState } from './cameraControl.ts';

describe('Z_INDEX scale', () => {
  it('orders canvas < toolbar < centre panel < deed dock < hover card < modal < toast', () => {
    expect(Z_INDEX.canvas).toBe(0);
    expect(Z_INDEX.toolbar).toBe(10);
    expect(Z_INDEX.centrePanel).toBe(15);
    expect(Z_INDEX.deedDock).toBe(20);
    expect(Z_INDEX.hoverCard).toBe(30);
    expect(Z_INDEX.modal).toBe(40);
    expect(Z_INDEX.toast).toBe(50);
    const order: Array<keyof typeof Z_INDEX> = [
      'canvas',
      'toolbar',
      'centrePanel',
      'deedDock',
      'hoverCard',
      'modal',
      'toast',
    ];
    for (let i = 1; i < order.length; i++) {
      expect(Z_INDEX[order[i]]).toBeGreaterThan(Z_INDEX[order[i - 1]]);
    }
  });

  it('keeps hover/deed/modals above the toolbar', () => {
    expect(Z_INDEX.hoverCard).toBeGreaterThan(Z_INDEX.toolbar);
    expect(Z_INDEX.deedDock).toBeGreaterThan(Z_INDEX.toolbar);
    expect(Z_INDEX.modal).toBeGreaterThan(Z_INDEX.toolbar);
    expect(Z_INDEX.toast).toBeGreaterThan(Z_INDEX.modal);
  });
});

describe('toolbarPlacement', () => {
  it('is always below the canvas (outside the board footprint)', () => {
    for (const w of [320, 390, 768, 1024, 1280, 1366, 1920]) {
      expect(toolbarPlacement(w).position).toBe('below-canvas');
    }
  });

  it('labels buttons only at >=1280px', () => {
    expect(TOOLBAR_LABEL_MIN_VIEWPORT_PX).toBe(1280);
    expect(toolbarPlacement(1279).labelled).toBe(false);
    expect(toolbarPlacement(1280).labelled).toBe(true);
    expect(toolbarPlacement(1366).labelled).toBe(true);
  });

  it('uses the slim phone row below 1024px and the compact row at/above it', () => {
    expect(TOOLBAR_PHONE_MAX_VIEWPORT_PX).toBe(1024);
    expect(toolbarPlacement(390)).toEqual({ position: 'below-canvas', labelled: false, slim: true });
    expect(toolbarPlacement(1023).slim).toBe(true);
    expect(toolbarPlacement(1024).slim).toBe(false);
    expect(toolbarPlacement(1024).labelled).toBe(false);
    expect(toolbarPlacement(1366).slim).toBe(false);
  });
});

describe('rectsIntersect', () => {
  const a = { x: 0, y: 0, width: 100, height: 50 };

  it('detects overlapping rects', () => {
    expect(rectsIntersect(a, { x: 50, y: 25, width: 100, height: 50 })).toBe(true);
    expect(rectsIntersect(a, a)).toBe(true);
  });

  it('does not count touching edges or disjoint rects', () => {
    expect(rectsIntersect(a, { x: 100, y: 0, width: 50, height: 50 })).toBe(false);
    expect(rectsIntersect(a, { x: 0, y: 50, width: 100, height: 50 })).toBe(false);
    expect(rectsIntersect(a, { x: 200, y: 200, width: 10, height: 10 })).toBe(false);
  });
});

describe('centrePanelInsets (felt-projected, default camera)', () => {
  it('projects the board centre to the canvas centre and far edge above near edge', () => {
    expect(projectBoardPointToScreenFraction(0, 0, 1)).toEqual({ x: 0.5, y: 0.5 });
    const far = projectBoardPointToScreenFraction(0, -4.5, 1);
    const near = projectBoardPointToScreenFraction(0, 4.5, 1);
    expect(far.y).toBeLessThan(0.5);
    expect(near.y).toBeGreaterThan(0.5);
    // Perspective: the far felt edge is narrower than the near edge.
    expect(projectBoardPointToScreenFraction(-4.5, -4.5, 1).x).toBeGreaterThan(
      projectBoardPointToScreenFraction(-4.5, 4.5, 1).x,
    );
  });

  it('keeps the panel rect inside the felt trapezoid on every side', () => {
    const insets = centrePanelInsets(1);
    // Vertical: top below the felt's far edge, bottom above its near edge.
    expect(insets.topPct).toBeGreaterThan(insets.feltTopPct);
    expect(insets.bottomPct).toBeGreaterThan(insets.feltBottomPct);
    // Horizontal: insets clear the felt's far (narrowest) corners by the safety.
    expect(insets.leftPct).toBeGreaterThan(insets.feltFarLeftPct);
    expect(100 - insets.rightPct).toBeLessThan(100 - insets.feltFarLeftPct);
    // Sane square-canvas values: ~55% wide panel, leaving the ring visible.
    expect(insets.widthPct).toBeGreaterThan(50);
    expect(insets.widthPct).toBeLessThan(60);
    expect(insets.leftPct).toBeCloseTo(insets.rightPct, 1);
  });

  it('widens the panel when the safety clearance is reduced, and validates inputs', () => {
    const loose = centrePanelInsets(1, 0);
    const safe = centrePanelInsets(1, 1.5);
    expect(loose.widthPct).toBeGreaterThan(safe.widthPct);
    expect(loose.topPct).toBeCloseTo(loose.feltTopPct, 6);
    expect(() => centrePanelInsets(0)).toThrow(RangeError);
    expect(() => centrePanelInsets(1, -1)).toThrow(RangeError);
  });
});

describe('centrePanelInsets (live camera view)', () => {
  const view = (partial: Partial<CameraViewState>): CameraViewState => ({
    targetX: 0,
    targetZ: 0,
    zoom: 1,
    ...partial,
  });

  it('an explicit resting view reproduces the default-camera insets', () => {
    expect(centrePanelInsets(1, 1.5, view({ elevationDeg: 65 }))).toEqual(centrePanelInsets(1));
    const centre = projectBoardPointToScreenFraction(0, 0, 1, view({ elevationDeg: 40, azimuthRad: 0.6 }));
    expect(centre.x).toBeCloseTo(0.5, 12);
    expect(centre.y).toBeCloseTo(0.5, 12);
  });

  it('tracks elevation: flatter tilt lowers the far edge, steeper raises it', () => {
    const at = (elevationDeg: number) => centrePanelInsets(1, 1.5, view({ elevationDeg }));
    expect(at(40).topPct).toBeGreaterThan(at(65).topPct);
    expect(at(65).topPct).toBeGreaterThan(at(88).topPct);
    expect(at(40).bottomPct).toBeGreaterThan(at(65).bottomPct);
    expect(at(65).bottomPct).toBeGreaterThan(at(88).bottomPct);
    expect(() =>
      projectBoardPointToScreenFraction(0, -4.5, 1, view({ elevationDeg: 65, zoom: 0 })),
    ).toThrow(RangeError);
  });

  it('keeps the panel inside the projected felt quad at azimuth extremes', () => {
    const h = FELT_HALF_EXTENT;
    const insideQuad = (quad: ScreenFraction[], p: ScreenFraction): boolean => {
      let sign = 0;
      for (let i = 0; i < quad.length; i++) {
        const a = quad[i]!;
        const b = quad[(i + 1) % quad.length]!;
        const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
        if (Math.abs(cross) < 1e-12) continue;
        const s = Math.sign(cross);
        if (sign === 0) sign = s;
        else if (s !== sign) return false;
      }
      return true;
    };
    for (const azimuthRad of [-0.61, 0.61]) {
      for (const elevationDeg of [40, 65, 88]) {
        const v = view({ azimuthRad, elevationDeg });
        const quad = [
          projectBoardPointToScreenFraction(-h, -h, 1, v),
          projectBoardPointToScreenFraction(h, -h, 1, v),
          projectBoardPointToScreenFraction(h, h, 1, v),
          projectBoardPointToScreenFraction(-h, h, 1, v),
        ];
        const insets = centrePanelInsets(1, 1.5, v);
        const corners: ScreenFraction[] = [
          { x: insets.leftPct / 100, y: insets.topPct / 100 },
          { x: 1 - insets.rightPct / 100, y: insets.topPct / 100 },
          { x: 1 - insets.rightPct / 100, y: 1 - insets.bottomPct / 100 },
          { x: insets.leftPct / 100, y: 1 - insets.bottomPct / 100 },
        ];
        for (const c of corners) {
          expect(insideQuad(quad, c), `az ${azimuthRad} el ${elevationDeg} corner ${c.x},${c.y}`).toBe(true);
        }
        // Rotation visibly moves the panel off the default position.
        expect(Math.abs(insets.leftPct - centrePanelInsets(1).leftPct)).toBeGreaterThan(1);
      }
    }
  });

  it('stays on-canvas at sane sizes when zoomed into a corner', () => {
    const vp = { widthPx: 390, heightPx: 390 };
    const zoomed = clampCameraView(
      { targetX: 5, targetZ: 5, zoom: 4, azimuthRad: 0.61, elevationDeg: 40 },
      vp,
    );
    const insets = centrePanelInsets(1, 1.5, zoomed);
    expect(insets.leftPct).toBeGreaterThanOrEqual(0);
    expect(insets.rightPct).toBeGreaterThanOrEqual(0);
    expect(insets.topPct).toBeGreaterThanOrEqual(0);
    expect(insets.bottomPct).toBeGreaterThanOrEqual(0);
    expect(insets.widthPct).toBeGreaterThanOrEqual(30);
    expect(100 - insets.topPct - insets.bottomPct).toBeGreaterThanOrEqual(18);
  });
});

describe('expandedCentrePanelInsets (auction popup)', () => {
  it('grows the panel to the minimum size around its centre', () => {
    const base = centrePanelInsets(1);
    const expanded = expandedCentrePanelInsets(base, 76, 74);
    expect(expanded.widthPct).toBeCloseTo(76, 9);
    expect(100 - expanded.topPct - expanded.bottomPct).toBeCloseTo(74, 9);
    // Expansion stays centred on the base rect (whose centre sits below
    // 50% vertically — perspective makes the felt taller at the near edge).
    const centreX = (base.leftPct + (100 - base.rightPct)) / 2;
    const centreY = (base.topPct + (100 - base.bottomPct)) / 2;
    expect(expanded.leftPct).toBeCloseTo(centreX - 38, 9);
    expect(expanded.topPct).toBeCloseTo(centreY - 37, 9);
    expect(expanded.leftPct).toBeCloseTo(expanded.rightPct, 9);
  });

  it('clamps expansion to the canvas margin and is a no-op when already larger', () => {
    const base = centrePanelInsets(1);
    const small = expandedCentrePanelInsets(base, 10, 10);
    expect(small.leftPct).toBeCloseTo(base.leftPct, 9);
    expect(small.widthPct).toBeCloseTo(base.widthPct, 9);
    const cornered = expandedCentrePanelInsets(
      { ...base, leftPct: 80, rightPct: 5, topPct: 80, bottomPct: 5, widthPct: 15 },
      76,
      74,
      3,
    );
    expect(cornered.leftPct).toBeCloseTo(21, 9);
    expect(cornered.topPct).toBeCloseTo(23, 9);
    expect(cornered.rightPct).toBeCloseTo(3, 9);
    expect(cornered.bottomPct).toBeCloseTo(3, 9);
    expect(() => expandedCentrePanelInsets(base, 0, 50)).toThrow(RangeError);
    expect(() => expandedCentrePanelInsets(base, 50, 50, 50)).toThrow(RangeError);
  });
});

describe('centreOverlayScale (compact centre column shrink)', () => {
  it('stays at 1 for the resting-fit panel at 65° (no visual change)', () => {
    // 65° felt-derived panel height ≈ 53.4% of a 718px board.
    expect(centreOverlayScale(718, 53.4)).toBe(1);
    expect(centreOverlayScale(0, 53.4)).toBe(1);
    expect(centreOverlayScale(718, Number.NaN)).toBe(1);
  });

  it('height binds at a flat 40° tilt so the tallest column variant fits', () => {
    // 40° panel ≈ 34.3% of 718px ≈ 246px; the buy-deed column needs ~295px
    // unscaled and must shrink to fit inside it.
    const scale = centreOverlayScale(718, 34.3);
    expect(scale).toBeCloseTo(((718 * 34.3) / 100 - 20) / 285, 9);
    expect(295 * scale).toBeLessThan(246);
    expect(267 * scale).toBeLessThan(246);
  });

  it('width still binds on narrow boards, with a 0.42 floor', () => {
    expect(centreOverlayScale(320, 53.4)).toBeCloseTo((320 * 0.52 - 34) / 285, 9);
    expect(centreOverlayScale(200, 18)).toBe(0.42);
  });
});
