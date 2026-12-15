import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DESI_TOKENS } from '../data/boardData.ts';
import { createRng } from '../engine/rng.ts';
import { createGame } from '../engine/setup.ts';
import type { Action } from '../engine/types.ts';
import { tokens } from '../theme/tokens.ts';
import { AuctionPanel } from './ActionBar.tsx';
import { PlayerPanel } from './PlayerPanel.tsx';
import { TradeBuilder } from './TradeBuilder.tsx';

function twoPlayerState() {
  const players = [
    { id: 'you', name: 'You', tokenId: DESI_TOKENS[0].id, color: tokens.playerColors[0], isBot: false },
    { id: 'guest', name: 'Guest', tokenId: DESI_TOKENS[1].id, color: tokens.playerColors[1], isBot: false },
  ];
  const { state } = createGame({ players, keepOrder: true }, createRng(42));
  return state;
}

const noop = (_a: Action) => {};

describe('auction End now gating', () => {
  it('is shown only in allowAll (hotseat); the server owns the timer online', () => {
    const state = twoPlayerState();
    state.phase = { kind: 'AUCTION' };
    state.auction = { tileId: 39, highBid: 50, highBidderId: null, passed: [] };
    const local = renderToStaticMarkup(
      <AuctionPanel state={state} viewerId="you" allowAll dispatch={noop} />,
    );
    expect(local).toContain('End now');
    const online = renderToStaticMarkup(
      <AuctionPanel state={state} viewerId="you" allowAll={false} dispatch={noop} />,
    );
    expect(online).not.toContain('End now');
  });

  it('is hidden for a bankrupt viewer even in allowAll (hotseat)', () => {
    const state = twoPlayerState();
    state.phase = { kind: 'AUCTION' };
    state.auction = { tileId: 39, highBid: 50, highBidderId: null, passed: [] };
    state.players[1].bankrupt = true;
    const html = renderToStaticMarkup(
      <AuctionPanel state={state} viewerId="guest" allowAll dispatch={noop} />,
    );
    expect(html).not.toContain('End now');
  });

  it('is hidden for a spectator viewer (not a player) even in allowAll', () => {
    const state = twoPlayerState();
    state.phase = { kind: 'AUCTION' };
    state.auction = { tileId: 39, highBid: 50, highBidderId: null, passed: [] };
    const html = renderToStaticMarkup(
      <AuctionPanel state={state} viewerId="spectator-1" allowAll dispatch={noop} />,
    );
    expect(html).not.toContain('End now');
  });
});

describe('PlayerPanel', () => {
  it("renders the viewer's own row as a non-button (no self drawer)", () => {
    const state = twoPlayerState();
    const html = renderToStaticMarkup(<PlayerPanel state={state} viewerId="you" onOpen={() => {}} />);
    const buttons = html.match(/<button/g) ?? [];
    expect(buttons).toHaveLength(1);
  });
});

describe('TradeBuilder', () => {
  it('disables Send offer for an empty offer', () => {
    const state = twoPlayerState();
    const html = renderToStaticMarkup(
      <TradeBuilder state={state} viewerId="you" partnerId="guest" dispatch={noop} onClose={() => {}} />,
    );
    expect(html).toContain('Send offer');
    expect(html).toContain('disabled=""');
  });
});
