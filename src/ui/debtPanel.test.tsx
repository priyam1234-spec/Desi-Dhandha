import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DESI_TOKENS, getTile } from '../data/boardData.ts';
import { getLegalActions } from '../engine/legal.ts';
import { createRng } from '../engine/rng.ts';
import { createGame } from '../engine/setup.ts';
import type { Action, GameState, PlayerId } from '../engine/types.ts';
import { tokens } from '../theme/tokens.ts';
import { DebtPanel } from './ActionBar.tsx';
import { BuyManageSection, MyProperties } from './MyProperties.tsx';

/** Debt state mirroring `?fixture=polish&panel=debt`: debtor "you" cash ₹120, owes ₹200. */
function debtState(): { state: GameState; debtorId: PlayerId } {
  const players = [
    { id: 'you', name: 'You', tokenId: DESI_TOKENS[0].id, color: tokens.playerColors[0], isBot: false },
    { id: 'guest', name: 'Guest', tokenId: DESI_TOKENS[1].id, color: tokens.playerColors[1], isBot: false },
  ];
  const { state } = createGame({ players, keepOrder: true }, createRng(42));
  const you = state.players[0];
  you.position = 6;
  you.cash = 120;
  state.props[39] = { ownerId: you.id, mortgaged: false, buildings: 5 };
  state.props[1] = { ownerId: you.id, mortgaged: false, buildings: 0 };
  state.phase = { kind: 'DEBT' };
  state.debtQueue = [{ debtorId: you.id, payments: [{ to: 'BANK', amount: 200 }], reason: 'RENT' }];
  return { state, debtorId: you.id };
}

const noop = (_a: Action) => {};

/** Current player is on an unowned tile, cash short, with a house and an unmortgaged railway. */
function buyState(): GameState {
  const players = [
    { id: 'you', name: 'You', tokenId: DESI_TOKENS[0].id, color: tokens.playerColors[0], isBot: false },
    { id: 'guest', name: 'Guest', tokenId: DESI_TOKENS[1].id, color: tokens.playerColors[1], isBot: false },
  ];
  const { state } = createGame({ players, keepOrder: true }, createRng(42));
  state.players[0].cash = 0;
  state.props[3] = { ownerId: 'you', mortgaged: false, buildings: 1 };
  state.props[5] = { ownerId: 'you', mortgaged: false, buildings: 0 };
  state.phase = { kind: 'AWAIT_BUY', tileId: 39 };
  return state;
}

describe('DebtPanel embedded (mobile debt sheet)', () => {
  it('gives the debtor legal sell/mortgage remedies in DEBT phase', () => {
    const { state, debtorId } = debtState();
    const legal = getLegalActions(state, debtorId);
    expect(legal.some((a) => a.type === 'SELL_BUILDING' && a.tileId === 39)).toBe(true);
    expect(legal.some((a) => a.type === 'MORTGAGE' && a.tileId === 1)).toBe(true);
  });

  it('embedded renders the debtor property controls inside the panel', () => {
    const { state, debtorId } = debtState();
    const html = renderToStaticMarkup(
      <DebtPanel state={state} viewerId={debtorId} allowAll={false} dispatch={noop} embedded />,
    );
    expect(html).toContain(getTile(39).name);
    expect(html).toContain('>Sell<');
    expect(html).toContain('>Mortgage<');
    expect(html).toContain('Declare bankruptcy');
  });

  it('embedded is compact: no sets overview crowding out the remedies list', () => {
    const { state, debtorId } = debtState();
    const html = renderToStaticMarkup(
      <DebtPanel state={state} viewerId={debtorId} allowAll={false} dispatch={noop} embedded />,
    );
    expect(html).not.toContain('>Sets<');
    // Cash/net-worth context stays — the debtor needs it to size the raise.
    expect(html).toContain('Net worth');
    expect(html).toContain('>Sell<');
    expect(html).toContain('>Mortgage<');
  });

  it('non-embedded (desktop centre) omits the embedded property controls', () => {
    const { state, debtorId } = debtState();
    const html = renderToStaticMarkup(
      <DebtPanel state={state} viewerId={debtorId} allowAll={false} dispatch={noop} />,
    );
    expect(html).not.toContain('>Sell<');
    expect(html).not.toContain('>Mortgage<');
    expect(html).toContain('property panel');
  });

  it('MyProperties without compact still shows the sets overview', () => {
    const { state, debtorId } = debtState();
    const html = renderToStaticMarkup(
      <MyProperties state={state} viewerId={debtorId} dispatch={noop} />,
    );
    expect(html).toContain('>Sets<');
  });
});

describe('BuyManageSection (mobile buy prompt)', () => {
  it('embeds legal sell/mortgage controls for the current buyer', () => {
    const state = buyState();
    expect(getLegalActions(state, 'you').some((a) => a.type === 'BUY')).toBe(false);
    const html = renderToStaticMarkup(
      <BuyManageSection state={state} viewerId="you" dispatch={noop} />,
    );
    expect(html).toContain('Need cash? Sell buildings or mortgage (2)');
    expect(html).toContain(getTile(3).name);
    expect(html).toContain(getTile(5).name);
    expect(html).toContain('>Sell<');
    expect(html).toContain('>Mortgage<');
    expect(html).not.toContain(getTile(39).name);
  });

  it('MyProperties also exposes sell/mortgage during AWAIT_BUY and hides Build', () => {
    const state = buyState();
    const html = renderToStaticMarkup(
      <MyProperties state={state} viewerId="you" dispatch={noop} />,
    );
    expect(html).toContain('>Sell<');
    expect(html).toContain('>Mortgage<');
    expect(html).not.toContain('>Build<');
  });

  it('renders nothing when the buyer has no property to sell or mortgage', () => {
    const players = [
      { id: 'you', name: 'You', tokenId: DESI_TOKENS[0].id, color: tokens.playerColors[0], isBot: false },
      { id: 'guest', name: 'Guest', tokenId: DESI_TOKENS[1].id, color: tokens.playerColors[1], isBot: false },
    ];
    const { state } = createGame({ players, keepOrder: true }, createRng(42));
    state.phase = { kind: 'AWAIT_BUY', tileId: 39 };
    const html = renderToStaticMarkup(
      <BuyManageSection state={state} viewerId="you" dispatch={noop} />,
    );
    expect(html).toBe('');
  });
});
