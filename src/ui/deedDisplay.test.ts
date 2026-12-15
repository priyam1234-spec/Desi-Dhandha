import { describe, expect, it } from 'vitest';
import {
  DEED_CARD_MIN_VIEWPORT_PX,
  DEED_DOCK_MIN_VIEWPORT_PX,
  DEED_WIDE_VIEWPORT_PX,
  activeDeedTileId,
  deedPlacement,
  shouldShow3DDeedCard,
} from './deedDisplay.ts';
import type { DeedPhase } from './deedDisplay.ts';

const buyPhase: DeedPhase = { phase: { kind: 'AWAIT_BUY', tileId: 39 }, auction: null };
const auctionPhase: DeedPhase = {
  phase: { kind: 'AUCTION' },
  auction: { tileId: 11, highBid: 50, highBidderId: null, passed: [] },
};

describe('activeDeedTileId', () => {
  it('shows the bought tile during the buy prompt', () => {
    expect(activeDeedTileId(buyPhase)).toBe(39);
  });

  it('shows the auctioned tile during an auction', () => {
    expect(activeDeedTileId(auctionPhase)).toBe(11);
  });

  it('shows no deed outside buy/auction phases', () => {
    expect(activeDeedTileId({ phase: { kind: 'AWAIT_ROLL' }, auction: null })).toBeNull();
    expect(activeDeedTileId({ phase: { kind: 'AWAIT_END' }, auction: null })).toBeNull();
    expect(activeDeedTileId({ phase: { kind: 'AUCTION' }, auction: null })).toBeNull();
  });
});

describe('deedPlacement', () => {
  it('keeps 2D at the default at every width', () => {
    for (const viewportWidthPx of [320, 390, 768, 1366]) {
      expect(deedPlacement({ use3D: false, viewportWidthPx, boardWidthPx: 640 })).toBe('default');
    }
  });

  it('uses the modal on narrow 3D boards', () => {
    expect(deedPlacement({ use3D: true, viewportWidthPx: 390, boardWidthPx: 374 })).toBe('modal');
    expect(deedPlacement({ use3D: true, viewportWidthPx: 500, boardWidthPx: 480 })).toBe('modal');
  });

  it('uses the modal on wide-but-not-dockable (1024–1280px) 3D viewports', () => {
    expect(DEED_WIDE_VIEWPORT_PX).toBe(1024);
    expect(DEED_DOCK_MIN_VIEWPORT_PX).toBe(1280);
    expect(deedPlacement({ use3D: true, viewportWidthPx: 1024, boardWidthPx: 640 })).toBe('modal');
    expect(deedPlacement({ use3D: true, viewportWidthPx: 1200, boardWidthPx: 640 })).toBe('modal');
    expect(deedPlacement({ use3D: true, viewportWidthPx: 1279, boardWidthPx: 640 })).toBe('modal');
  });

  it('docks inline at >=1280px viewports', () => {
    expect(deedPlacement({ use3D: true, viewportWidthPx: 1280, boardWidthPx: 640 })).toBe('dock');
    expect(deedPlacement({ use3D: true, viewportWidthPx: 1366, boardWidthPx: 640 })).toBe('dock');
    expect(deedPlacement({ use3D: true, viewportWidthPx: 1920, boardWidthPx: 800 })).toBe('dock');
  });

  it('uses a card from the 520px viewport threshold up', () => {
    expect(DEED_CARD_MIN_VIEWPORT_PX).toBe(520);
    expect(deedPlacement({ use3D: true, viewportWidthPx: 768, boardWidthPx: 640 })).toBe('card');
    expect(deedPlacement({ use3D: true, viewportWidthPx: 519, boardWidthPx: 640 })).toBe('default');
  });
});

describe('shouldShow3DDeedCard', () => {
  const base = { use3D: true, viewportWidthPx: 1366, boardWidthPx: 640, queueIdle: true };

  it('shows on a wide idle 3D board', () => {
    expect(shouldShow3DDeedCard(base)).toBe(true);
  });

  it('waits while the dice/token queue is busy', () => {
    expect(shouldShow3DDeedCard({ ...base, queueIdle: false })).toBe(false);
  });

  it('never forces the card in 2D or on a narrow/modal board', () => {
    expect(shouldShow3DDeedCard({ ...base, use3D: false })).toBe(false);
    expect(shouldShow3DDeedCard({ ...base, viewportWidthPx: 390, boardWidthPx: 374 })).toBe(false);
    expect(shouldShow3DDeedCard({ ...base, viewportWidthPx: 1200, boardWidthPx: 640 })).toBe(false);
  });
});
