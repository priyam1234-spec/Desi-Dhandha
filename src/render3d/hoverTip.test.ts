import { describe, expect, it } from 'vitest';
import { getTile } from '../data/boardData.ts';
import { HOVER_DWELL_MS, describeSpecialTile, placeTip, shouldShowHoverTip } from './hoverTip.ts';
import type { HoverVisibilityInput } from './hoverTip.ts';

const VIEW = { viewportWidth: 640, viewportHeight: 640 };

describe('placeTip', () => {
  it('places the card below-right of the pointer when there is room', () => {
    const { left, top } = placeTip({ pointerX: 100, pointerY: 100, tipWidth: 220, tipHeight: 170, ...VIEW });
    expect(left).toBe(114);
    expect(top).toBe(114);
  });

  it('flips left near the right edge and above near the bottom edge', () => {
    const { left, top } = placeTip({ pointerX: 600, pointerY: 600, tipWidth: 220, tipHeight: 170, ...VIEW });
    expect(left).toBe(600 - 220 - 14);
    expect(top).toBe(600 - 170 - 14);
  });

  it('keeps the card fully inside the viewport at the corners', () => {
    for (const pointer of [
      { pointerX: 0, pointerY: 0 },
      { pointerX: 639, pointerY: 0 },
      { pointerX: 0, pointerY: 639 },
      { pointerX: 639, pointerY: 639 },
      { pointerX: 320, pointerY: 320 },
    ]) {
      const { left, top } = placeTip({ ...pointer, tipWidth: 220, tipHeight: 170, ...VIEW });
      expect(left).toBeGreaterThanOrEqual(4);
      expect(left + 220).toBeLessThanOrEqual(640 - 4);
      expect(top).toBeGreaterThanOrEqual(4);
      expect(top + 170).toBeLessThanOrEqual(640 - 4);
    }
  });

  it('clamps when the card is nearly as large as the viewport', () => {
    const { left, top } = placeTip({ pointerX: 320, pointerY: 320, tipWidth: 630, tipHeight: 630, ...VIEW });
    expect(left).toBeGreaterThanOrEqual(4);
    expect(top).toBeGreaterThanOrEqual(4);
  });
});

describe('shouldShowHoverTip', () => {
  const base: HoverVisibilityInput = {
    pointerType: 'mouse',
    dragging: false,
    cameraAnimating: false,
    queueBusy: false,
    suspended: false,
    documentHidden: false,
    dwellMs: HOVER_DWELL_MS,
  };

  it('shows for a rested mouse pointer on a calm board', () => {
    expect(shouldShowHoverTip(base)).toBe(true);
  });

  it('requires the pointer to rest for about 150ms', () => {
    expect(HOVER_DWELL_MS).toBe(150);
    expect(shouldShowHoverTip({ ...base, dwellMs: 149 })).toBe(false);
    expect(shouldShowHoverTip({ ...base, dwellMs: 150 })).toBe(true);
  });

  it('hides while dragging, camera easing, or animations run', () => {
    expect(shouldShowHoverTip({ ...base, dragging: true })).toBe(false);
    expect(shouldShowHoverTip({ ...base, cameraAnimating: true })).toBe(false);
    expect(shouldShowHoverTip({ ...base, queueBusy: true })).toBe(false);
  });

  it('hides for touch/pen, suspended hover, and hidden documents', () => {
    expect(shouldShowHoverTip({ ...base, pointerType: 'touch' })).toBe(false);
    expect(shouldShowHoverTip({ ...base, pointerType: 'pen' })).toBe(false);
    expect(shouldShowHoverTip({ ...base, suspended: true })).toBe(false);
    expect(shouldShowHoverTip({ ...base, documentHidden: true })).toBe(false);
  });
});

describe('describeSpecialTile', () => {
  it('describes corners and card tiles', () => {
    expect(describeSpecialTile(getTile(0))).toMatch(/Pass GO/);
    expect(describeSpecialTile(getTile(10))).toMatch(/Just visiting/);
    expect(describeSpecialTile(getTile(20))).toMatch(/Rest stop/);
    expect(describeSpecialTile(getTile(30))).toMatch(/directly to Jail/);
    expect(describeSpecialTile(getTile(7))).toBe('Draw a Chance card.');
    expect(describeSpecialTile(getTile(2))).toBe('Draw a Community Chest card.');
  });

  it('returns null for ownable and tax tiles (TipBody covers those)', () => {
    expect(describeSpecialTile(getTile(1))).toBeNull();
    expect(describeSpecialTile(getTile(4))).toBeNull();
  });
});
