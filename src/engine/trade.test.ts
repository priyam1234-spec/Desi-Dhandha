import { describe, expect, it } from 'vitest';
import { nextBotAction } from './bots/chooseAction.ts';
import { getLegalActions } from './legal.ts';
import { checkInvariants } from './invariants.ts';
import { reduce } from './reduce.ts';
import { createRng } from './rng.ts';
import { act, makeGame, own, P } from './testUtils.ts';
import { tradeCompletesSet } from './tradeSets.ts';
import type { GameState, TradeOffer, TradeProposal } from './types.ts';

function baseOffer(over: Partial<TradeProposal> = {}): TradeProposal {
  return {
    toId: P(1),
    giveTileIds: [],
    getTileIds: [],
    giveCash: 0,
    getCash: 0,
    giveJailCardIds: [],
    getJailCardIds: [],
    clearMortgages: false,
    ...over,
  };
}

function tradeSetup(): GameState {
  const s = makeGame(2);
  own(s, 1, P(0));
  own(s, 3, P(1));
  return s;
}

describe('trades', () => {
  it('swaps properties and cash atomically', () => {
    let s = tradeSetup();
    s = act(s, {
      type: 'PROPOSE_TRADE',
      playerId: P(0),
      offer: baseOffer({ giveTileIds: [1], getTileIds: [3], giveCash: 100 }),
    }).state;
    expect(s.tradeOffer?.fromId).toBe(P(0));
    expect(s.tradeOffer?.toId).toBe(P(1));

    const { state, events } = act(s, { type: 'ACCEPT_TRADE', playerId: P(1) });
    expect(state.props[1].ownerId).toBe(P(1));
    expect(state.props[3].ownerId).toBe(P(0));
    expect(state.players[0].cash).toBe(1400);
    expect(state.players[1].cash).toBe(1600);
    expect(state.tradeOffer).toBeNull();
    expect(events.some((e) => e.type === 'TRADE_EXECUTED')).toBe(true);
    expect(checkInvariants(state)).toEqual([]);
  });

  it('refuses to trade a colour set that has buildings', () => {
    const s = tradeSetup();
    s.props[3].buildings = 1;
    const res = reduce(
      s,
      { type: 'PROPOSE_TRADE', playerId: P(0), offer: baseOffer({ giveTileIds: [1] }) },
      createRng(1),
    );
    expect(res.error).toMatch(/buildings/);
  });

  it('refuses a trade the proposer cannot fund', () => {
    const s = tradeSetup();
    const res = reduce(
      s,
      { type: 'PROPOSE_TRADE', playerId: P(0), offer: baseOffer({ giveTileIds: [1], giveCash: 5000 }) },
      createRng(1),
    );
    expect(res.error).toMatch(/cannot cover/);
  });

  it('only allows the current player to propose by default', () => {
    const s = tradeSetup();
    const res = reduce(
      s,
      { type: 'PROPOSE_TRADE', playerId: P(1), offer: baseOffer({ toId: P(0), getTileIds: [1] }) },
      createRng(1),
    );
    expect(res.error).toMatch(/own turn/);
  });

  it('allows off-turn proposals when tradingAnytime is enabled', () => {
    const s = makeGame(2, { houseRules: { tradingAnytime: true } });
    own(s, 1, P(0));
    own(s, 3, P(1));
    const res = act(s, {
      type: 'PROPOSE_TRADE',
      playerId: P(1),
      offer: baseOffer({ toId: P(0), giveTileIds: [3], getTileIds: [1] }),
    });
    expect(res.state.tradeOffer?.fromId).toBe(P(1));
  });

  it('only the recipient may accept and only the proposer may cancel', () => {
    const s = act(tradeSetup(), {
      type: 'PROPOSE_TRADE',
      playerId: P(0),
      offer: baseOffer({ giveTileIds: [1] }),
    }).state;
    expect(reduce(s, { type: 'ACCEPT_TRADE', playerId: P(0) }, createRng(1)).error).toMatch(/no trade offer/);
    const cancelled = act(s, { type: 'CANCEL_TRADE', playerId: P(0) }).state;
    expect(cancelled.tradeOffer).toBeNull();
  });

  it('the recipient can decline', () => {
    const s = act(tradeSetup(), {
      type: 'PROPOSE_TRADE',
      playerId: P(0),
      offer: baseOffer({ giveTileIds: [1] }),
    }).state;
    const { state, events } = act(s, { type: 'DECLINE_TRADE', playerId: P(1) });
    expect(state.tradeOffer).toBeNull();
    expect(events.some((e) => e.type === 'TRADE_DECLINED' && e.by === 'RECIPIENT')).toBe(true);
  });

  it('charges 10% interest on a received mortgaged property and keeps it mortgaged', () => {
    const s = makeGame(2);
    own(s, 1, P(0), 0, true); // mortgage value 30 → interest 3
    own(s, 3, P(1));
    const proposed = act(s, {
      type: 'PROPOSE_TRADE',
      playerId: P(0),
      offer: baseOffer({ giveTileIds: [1], getTileIds: [3] }),
    }).state;
    const { state } = act(proposed, { type: 'ACCEPT_TRADE', playerId: P(1) });
    expect(state.props[1].ownerId).toBe(P(1));
    expect(state.props[1].mortgaged).toBe(true);
    expect(state.players[1].cash).toBe(1497);
    expect(checkInvariants(state)).toEqual([]);
  });

  it('can clear received mortgages for the full unmortgage cost', () => {
    const s = makeGame(2);
    own(s, 1, P(0), 0, true); // unmortgage cost 33
    own(s, 3, P(1));
    const proposed = act(s, {
      type: 'PROPOSE_TRADE',
      playerId: P(0),
      offer: baseOffer({ giveTileIds: [1], getTileIds: [3], clearMortgages: true }),
    }).state;
    const { state } = act(proposed, { type: 'ACCEPT_TRADE', playerId: P(1) });
    expect(state.props[1].mortgaged).toBe(false);
    expect(state.players[1].cash).toBe(1467);
    expect(checkInvariants(state)).toEqual([]);
  });

  it('moves Get Out of Thana Free cards between players', () => {
    const s = tradeSetup();
    s.players[0].jailCards = ['ch_6'];
    s.decks.CHANCE.draw = s.decks.CHANCE.draw.filter((id) => id !== 'ch_6');
    const proposed = act(s, {
      type: 'PROPOSE_TRADE',
      playerId: P(0),
      offer: baseOffer({ giveJailCardIds: ['ch_6'], getTileIds: [3] }),
    }).state;
    const { state } = act(proposed, { type: 'ACCEPT_TRADE', playerId: P(1) });
    expect(state.players[0].jailCards).toEqual([]);
    expect(state.players[1].jailCards).toContain('ch_6');
    expect(checkInvariants(state)).toEqual([]);
  });

  it('expires the offer when the proposer ends their turn', () => {
    let s = act(tradeSetup(), {
      type: 'PROPOSE_TRADE',
      playerId: P(0),
      offer: baseOffer({ giveTileIds: [1] }),
    }).state;
    s = { ...s, phase: { kind: 'AWAIT_END' } };
    const { state, events } = act(s, { type: 'END_TURN', playerId: P(0) });
    expect(state.tradeOffer).toBeNull();
    expect(events.some((e) => e.type === 'TRADE_DECLINED' && e.by === 'PROPOSER')).toBe(true);
    expect(
      events.some((e) => e.type === 'TRADE_DECLINED' && e.reason === 'PROPOSER_TURN_ENDED'),
    ).toBe(true);
    expect(state.players[state.currentIdx].id).toBe(P(1));
  });

  it('a counter-offer swaps the roles once and can be accepted', () => {
    const proposed = act(tradeSetup(), {
      type: 'PROPOSE_TRADE',
      playerId: P(0),
      offer: baseOffer({ giveTileIds: [1] }),
    }).state;
    const { state: countered, events } = act(proposed, {
      type: 'COUNTER_TRADE',
      playerId: P(1),
      offer: baseOffer({ toId: P(0), giveTileIds: [3], getTileIds: [1], giveCash: 50 }),
    });
    expect(countered.tradeOffer?.fromId).toBe(P(1));
    expect(countered.tradeOffer?.toId).toBe(P(0));
    expect(countered.tradeOffer?.counterCount).toBe(1);
    expect(events.some((e) => e.type === 'TRADE_DECLINED' && e.reason === 'COUNTERED')).toBe(true);
    expect(events.some((e) => e.type === 'TRADE_COUNTERED' && e.fromId === P(1) && e.toId === P(0))).toBe(true);
    expect(checkInvariants(countered)).toEqual([]);

    // New recipient gets accept/decline; new proposer may cancel.
    const legalForRecipient = getLegalActions(countered, P(0)).map((a) => a.type);
    expect(legalForRecipient).toContain('ACCEPT_TRADE');
    expect(legalForRecipient).toContain('DECLINE_TRADE');
    expect(legalForRecipient).not.toContain('CANCEL_TRADE');
    expect(getLegalActions(countered, P(1)).map((a) => a.type)).toContain('CANCEL_TRADE');

    const accepted = act(countered, { type: 'ACCEPT_TRADE', playerId: P(0) });
    expect(accepted.state.props[3].ownerId).toBe(P(0));
    expect(accepted.state.props[1].ownerId).toBe(P(1));
    expect(accepted.state.players[0].cash).toBe(1550);
    expect(accepted.state.players[1].cash).toBe(1450);
    expect(checkInvariants(accepted.state)).toEqual([]);
  });

  it('rejects a second counter, a counter by the proposer, and a counter to the wrong player', () => {
    const proposed = act(tradeSetup(), {
      type: 'PROPOSE_TRADE',
      playerId: P(0),
      offer: baseOffer({ giveTileIds: [1] }),
    }).state;
    expect(
      reduce(proposed, { type: 'COUNTER_TRADE', playerId: P(0), offer: baseOffer({ toId: P(1), giveTileIds: [1] }) }, createRng(1)).error,
    ).toMatch(/counter/);
    expect(
      reduce(proposed, { type: 'COUNTER_TRADE', playerId: P(1), offer: baseOffer({ toId: P(1), giveTileIds: [3] }) }, createRng(1)).error,
    ).toMatch(/original proposer/);

    const countered = act(proposed, {
      type: 'COUNTER_TRADE',
      playerId: P(1),
      offer: baseOffer({ toId: P(0), giveTileIds: [3], getTileIds: [1] }),
    }).state;
    expect(
      reduce(countered, { type: 'COUNTER_TRADE', playerId: P(0), offer: baseOffer({ toId: P(1), giveTileIds: [1], getTileIds: [3] }) }, createRng(1)).error,
    ).toMatch(/already been countered/);
  });

  it('tags manual endings with reason codes', () => {
    const proposed = act(tradeSetup(), {
      type: 'PROPOSE_TRADE',
      playerId: P(0),
      offer: baseOffer({ giveTileIds: [1] }),
    }).state;
    const declined = act(proposed, { type: 'DECLINE_TRADE', playerId: P(1) });
    expect(declined.events.some((e) => e.type === 'TRADE_DECLINED' && e.reason === 'RECIPIENT_DECLINED')).toBe(true);
    const cancelled = act(proposed, { type: 'CANCEL_TRADE', playerId: P(0) });
    expect(cancelled.events.some((e) => e.type === 'TRADE_DECLINED' && e.reason === 'PROPOSER_CANCELLED')).toBe(true);
  });

  it('tags a bot decline BOT_DECLINED with its reason text (humans cannot forge it)', () => {
    const s0 = tradeSetup();
    s0.players[1].isBot = true;
    const proposed = act(s0, { type: 'PROPOSE_TRADE', playerId: P(0), offer: baseOffer({ giveTileIds: [1] }) }).state;
    const declined = act(proposed, {
      type: 'DECLINE_TRADE',
      playerId: P(1),
      reasonCode: 'BOT_DECLINED',
      reasonText: 'Not worth it',
    });
    expect(
      declined.events.some((e) => e.type === 'TRADE_DECLINED' && e.reason === 'BOT_DECLINED' && e.reasonText === 'Not worth it'),
    ).toBe(true);

    const humanDeclined = act(proposed, { type: 'DECLINE_TRADE', playerId: P(1), reasonCode: 'BOT_DECLINED' });
    // P(1) is a bot here, so use a fresh human pair for the forge check.
    expect(humanDeclined.events.some((e) => e.type === 'TRADE_DECLINED' && e.reason === 'BOT_DECLINED')).toBe(true);
    const humanState = act(tradeSetup(), { type: 'PROPOSE_TRADE', playerId: P(0), offer: baseOffer({ giveTileIds: [1] }) }).state;
    const forged = act(humanState, { type: 'DECLINE_TRADE', playerId: P(1), reasonCode: 'BOT_DECLINED', reasonText: 'fake' });
    expect(forged.events.some((e) => e.type === 'TRADE_DECLINED' && e.reason === 'RECIPIENT_DECLINED')).toBe(true);
  });

  it('expires an offer only via the server action with the matching offer id', () => {
    const proposed = act(tradeSetup(), {
      type: 'PROPOSE_TRADE',
      playerId: P(0),
      offer: baseOffer({ giveTileIds: [1] }),
    }).state;
    const offerId = proposed.tradeOffer!.id;
    expect(reduce(proposed, { type: 'EXPIRE_TRADE', playerId: 'SERVER', offerId: offerId + 99 }, createRng(1)).error).toMatch(/changed/);
    const { state, events } = act(proposed, { type: 'EXPIRE_TRADE', playerId: 'SERVER', offerId });
    expect(state.tradeOffer).toBeNull();
    expect(events.some((e) => e.type === 'TRADE_DECLINED' && e.reason === 'EXPIRED')).toBe(true);
  });

  it('ends the offer as ASSET_NO_LONGER_VALID when the goods moved before acceptance', () => {
    const proposed = act(tradeSetup(), {
      type: 'PROPOSE_TRADE',
      playerId: P(0),
      offer: baseOffer({ giveTileIds: [1], giveCash: 100 }),
    }).state;
    proposed.props[1].ownerId = P(1); // tile no longer the proposer's to give
    const { state, events } = act(proposed, { type: 'ACCEPT_TRADE', playerId: P(1) });
    expect(state.tradeOffer).toBeNull();
    expect(events.some((e) => e.type === 'TRADE_DECLINED' && e.reason === 'ASSET_NO_LONGER_VALID')).toBe(true);
    expect(state.players[0].cash).toBe(1500);
    expect(state.players[1].cash).toBe(1500);
  });

  it('ends the offer with BANKRUPTCY when a party goes bankrupt', () => {
    const proposed = act(tradeSetup(), {
      type: 'PROPOSE_TRADE',
      playerId: P(0),
      offer: baseOffer({ giveTileIds: [1] }),
    }).state;
    proposed.phase = { kind: 'DEBT' };
    proposed.debtQueue = [{ debtorId: P(0), payments: [{ to: 'BANK', amount: 99999 }], reason: 'RENT' }];
    const { state, events } = act(proposed, { type: 'DECLARE_BANKRUPTCY', playerId: P(0) });
    expect(state.tradeOffer).toBeNull();
    expect(events.some((e) => e.type === 'TRADE_DECLINED' && e.reason === 'BANKRUPTCY')).toBe(true);
  });

  it('bots answer offers and counter-offers with accept/decline only, never a counter', () => {
    const s = makeGame(2, { houseRules: { tradingAnytime: true } });
    own(s, 1, P(0));
    own(s, 3, P(1));
    s.players[1].isBot = true;
    const botIds = new Set([P(1)]);
    const levelOf = () => 'BALANCED' as const;

    const humanOffer = act(s, {
      type: 'PROPOSE_TRADE',
      playerId: P(0),
      offer: baseOffer({ giveTileIds: [1], getTileIds: [3], giveCash: 500 }),
    }).state;
    const answer = nextBotAction(humanOffer, botIds, levelOf, createRng(7));
    expect(answer?.playerId).toBe(P(1));
    expect(['ACCEPT_TRADE', 'DECLINE_TRADE']).toContain(answer?.type);

    const botOffer = act(s, {
      type: 'PROPOSE_TRADE',
      playerId: P(1),
      offer: baseOffer({ toId: P(0), giveTileIds: [3], getTileIds: [1] }),
    }).state;
    const countered = act(botOffer, {
      type: 'COUNTER_TRADE',
      playerId: P(0),
      offer: baseOffer({ toId: P(1), giveTileIds: [1], getTileIds: [3], giveCash: 500 }),
    }).state;
    const counterAnswer = nextBotAction(countered, botIds, levelOf, createRng(7));
    expect(counterAnswer?.playerId).toBe(P(1));
    expect(['ACCEPT_TRADE', 'DECLINE_TRADE']).toContain(counterAnswer?.type);
  });
});

describe('tradeCompletesSet', () => {
  function fullOffer(over: Partial<TradeOffer> = {}): TradeOffer {
    return {
      id: 1,
      fromId: P(0),
      toId: P(1),
      giveTileIds: [],
      getTileIds: [],
      giveCash: 0,
      getCash: 0,
      giveJailCardIds: [],
      getJailCardIds: [],
      clearMortgages: false,
      ...over,
    };
  }

  it('reports newly completed colour sets (and building unblock) for the receiver only', () => {
    const s = makeGame(2);
    own(s, 1, P(0)); // Brown
    own(s, 3, P(1));
    const offer = fullOffer({ getTileIds: [3] });
    const mine = tradeCompletesSet(s, offer, P(0));
    expect(mine.completes.map((c) => c.key)).toEqual(['BROWN']);
    expect(mine.unblocksBuilding.map((c) => c.key)).toEqual(['BROWN']);
    expect(tradeCompletesSet(s, offer, P(1)).completes).toEqual([]);
  });

  it('a mortgaged received tile completes the set but only unblocks building when cleared', () => {
    const s = makeGame(2);
    own(s, 1, P(0));
    own(s, 3, P(1), 0, true);
    const kept = tradeCompletesSet(s, fullOffer({ getTileIds: [3] }), P(0));
    expect(kept.completes.map((c) => c.key)).toEqual(['BROWN']);
    expect(kept.unblocksBuilding).toEqual([]);
    const cleared = tradeCompletesSet(s, fullOffer({ getTileIds: [3], clearMortgages: true }), P(0));
    expect(cleared.unblocksBuilding.map((c) => c.key)).toEqual(['BROWN']);
  });

  it('reports completed railways and utilities (no building unblock)', () => {
    const s = makeGame(2);
    own(s, 5, P(0));
    own(s, 15, P(0));
    own(s, 25, P(0));
    own(s, 35, P(1));
    own(s, 12, P(0));
    own(s, 28, P(1));
    const rail = tradeCompletesSet(s, fullOffer({ getTileIds: [35] }), P(0));
    expect(rail.completes.map((c) => [c.key, c.kind])).toEqual([['RAILWAY', 'RAILWAY']]);
    expect(rail.unblocksBuilding).toEqual([]);
    const util = tradeCompletesSet(s, fullOffer({ getTileIds: [28] }), P(0));
    expect(util.completes.map((c) => [c.key, c.kind])).toEqual([['UTILITY', 'UTILITY']]);
    expect(util.unblocksBuilding).toEqual([]);
  });

  it('ignores sets already owned in full before the trade', () => {
    const s = makeGame(2);
    own(s, 1, P(0));
    own(s, 3, P(0));
    const impact = tradeCompletesSet(s, fullOffer({ giveCash: 10 }), P(0));
    expect(impact.completes).toEqual([]);
    expect(impact.unblocksBuilding).toEqual([]);
  });
});
