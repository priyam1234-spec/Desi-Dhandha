import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DESI_TOKENS } from '../data/boardData.ts';
import { createRng } from '../engine/rng.ts';
import { createGame } from '../engine/setup.ts';
import type { Action } from '../engine/types.ts';
import { tokens } from '../theme/tokens.ts';
import { AuctionPanel } from './ActionBar.tsx';
import { describeEvent } from './eventText.ts';
import { PlayerPanel } from './PlayerPanel.tsx';
import { TradeBuilder } from './TradeBuilder.tsx';
import { TradeOfferPanel } from './TradeOfferPanel.tsx';
import type { TurnTimerView } from './turnTimer.ts';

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

describe('auction quick bids and deadline timer', () => {
  function auctionPanel(over: { cash?: number; view?: TurnTimerView } = {}) {
    const state = twoPlayerState();
    state.houseRules.auctionTimerSec = 60;
    state.phase = { kind: 'AUCTION' };
    state.auction = { tileId: 39, highBid: 50, highBidderId: 'guest', passed: [] };
    if (over.cash !== undefined) state.players[0].cash = over.cash;
    return renderToStaticMarkup(
      <AuctionPanel state={state} viewerId="you" allowAll={false} dispatch={noop} auctionTimer={over.view ?? null} />,
    );
  }

  it('renders +10/+50/+100 quick bids (44px targets) above the high bid', () => {
    const html = auctionPanel();
    expect(html).toContain('>+10</button>');
    expect(html).toContain('>+50</button>');
    expect(html).toContain('>+100</button>');
    expect(html).toContain('aria-label="Bid ₹60"');
    expect(html).toContain('aria-label="Bid ₹100"');
    expect(html).toContain('aria-label="Bid ₹150"');
    expect(html).toContain('min-h-11');
  });

  it('disables unaffordable quick bids with the needed amount in the title', () => {
    const html = auctionPanel({ cash: 70 });
    expect(html).toContain('title="₹150 — you have ₹70"');
    expect(html).toContain('disabled=""');
  });

  it('shows urgent icon + text in the last 5s of the server deadline', () => {
    const now = Date.now();
    const view: TurnTimerView = {
      deadline: { playerId: 'guest', phase: 'AUCTION', atMs: now + 3_000 },
      serverNow: now,
      receivedAt: now,
      paused: false,
    };
    const html = auctionPanel({ view });
    expect(html).toContain('⏰');
    expect(html).toContain('Hurry — 3s');
    expect(html).toContain('Auction ends in 3 seconds');
  });

  it('shows the plain countdown icon well before the deadline (a new bid resets via a new deadline)', () => {
    const now = Date.now();
    const view: TurnTimerView = {
      deadline: { playerId: 'guest', phase: 'AUCTION', atMs: now + 30_000 },
      serverNow: now,
      receivedAt: now,
      paused: false,
    };
    const html = auctionPanel({ view });
    expect(html).toContain('⏳');
    expect(html).toContain('>30s<');
    expect(html).not.toContain('Hurry');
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
    expect(html).toContain('Choose at least one property');
  });

  it('in COUNTER mode pre-fills the mirrored terms and labels the submit button', () => {
    const state = twoPlayerState();
    state.props[1] = { ownerId: 'you', mortgaged: false, buildings: 0 };
    state.props[3] = { ownerId: 'guest', mortgaged: false, buildings: 0 };
    const html = renderToStaticMarkup(
      <TradeBuilder
        state={state}
        viewerId="guest"
        partnerId="you"
        dispatch={noop}
        onClose={() => {}}
        mode="COUNTER"
        initialOffer={{
          toId: 'you',
          giveTileIds: [3],
          getTileIds: [1],
          giveCash: 25,
          getCash: 0,
          giveJailCardIds: [],
          getJailCardIds: [],
          clearMortgages: false,
        }}
      />,
    );
    expect(html).toContain('Send counter-offer');
    expect(html).toContain('checked=""');
    expect(html).not.toContain('disabled=""');
  });
});

describe('TradeOfferPanel', () => {
  function offerState(counterCount?: number) {
    const state = twoPlayerState();
    state.props[1] = { ownerId: 'you', mortgaged: false, buildings: 0 }; // Brown
    state.props[3] = { ownerId: 'guest', mortgaged: false, buildings: 0 }; // Brown
    state.tradeOffer = {
      id: 1,
      fromId: 'you',
      toId: 'guest',
      giveTileIds: [],
      getTileIds: [3],
      giveCash: 100,
      getCash: 0,
      giveJailCardIds: [],
      getJailCardIds: [],
      clearMortgages: false,
      ...(counterCount !== undefined ? { counterCount } : {}),
    };
    return state;
  }

  it('shows completes-set hints for both sides and a Counter-offer button to the recipient', () => {
    const html = renderToStaticMarkup(
      <TradeOfferPanel state={offerState()} viewerId="guest" allowAll={false} dispatch={noop} />,
    );
    expect(html).toContain('✅ You completes: Brown set');
    expect(html).toContain('🏠 Building unblocked: Brown set');
    expect(html).toContain('Counter-offer</button>');
  });

  it('hides the counter button once a counter-offer has been used', () => {
    const html = renderToStaticMarkup(
      <TradeOfferPanel state={offerState(1)} viewerId="guest" allowAll={false} dispatch={noop} />,
    );
    expect(html).toContain('Counter-offer already used');
    expect(html).not.toContain('Counter-offer</button>');
    expect(html).toContain('(counter-offer)');
  });

  it('shows the proposer only Cancel offer (no counter button)', () => {
    const html = renderToStaticMarkup(
      <TradeOfferPanel state={offerState()} viewerId="you" allowAll={false} dispatch={noop} />,
    );
    expect(html).toContain('Cancel offer');
    expect(html).not.toContain('Counter-offer</button>');
  });
});

describe('trade feed reason lines', () => {
  it('explains expiry, counter, bankruptcy and bot declines in plain words', () => {
    const state = twoPlayerState();
    const at = (i: number) => i;
    expect(
      describeEvent({ type: 'TRADE_DECLINED', fromId: 'you', toId: 'guest', by: 'RECIPIENT', reason: 'EXPIRED' }, state, at(0))?.text,
    ).toContain('expired');
    expect(
      describeEvent({ type: 'TRADE_DECLINED', fromId: 'you', toId: 'guest', by: 'RECIPIENT', reason: 'COUNTERED' }, state, at(1)),
    ).toBeNull();
    expect(
      describeEvent({ type: 'TRADE_COUNTERED', fromId: 'guest', toId: 'you' }, state, at(2))?.text,
    ).toContain('countered');
    expect(
      describeEvent({ type: 'TRADE_DECLINED', fromId: 'you', toId: 'guest', by: 'RECIPIENT', reason: 'ASSET_NO_LONGER_VALID' }, state, at(3))?.text,
    ).toContain('no longer valid');
    expect(
      describeEvent({ type: 'TRADE_DECLINED', fromId: 'you', toId: 'guest', by: 'PROPOSER', reason: 'PROPOSER_TURN_ENDED' }, state, at(4))?.text,
    ).toContain('ended their turn');
    const botState = twoPlayerState();
    botState.players[1].isBot = true;
    expect(
      describeEvent(
        { type: 'TRADE_DECLINED', fromId: 'you', toId: 'guest', by: 'RECIPIENT', reason: 'BOT_DECLINED', reasonText: 'Not worth it' },
        botState,
        at(5),
      )?.text,
    ).toContain('declined: Not worth it');
  });
});
