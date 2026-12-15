import { describe, expect, it } from 'vitest';
import {
  TOOLBAR_LABEL_MIN_VIEWPORT_PX,
  TOOLBAR_PHONE_MAX_VIEWPORT_PX,
  Z_INDEX,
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
