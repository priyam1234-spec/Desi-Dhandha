import { describe, expect, it } from 'vitest';
import {
  TOOLBAR_LABEL_MIN_VIEWPORT_PX,
  TOOLBAR_PHONE_MAX_VIEWPORT_PX,
  Z_INDEX,
  centrePanelInsets,
  projectBoardPointToScreenFraction,
  rectsIntersect,
  toolbarPlacement,
} from './overlapLayout.ts';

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
