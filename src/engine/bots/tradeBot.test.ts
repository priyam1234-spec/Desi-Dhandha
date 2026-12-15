import { describe, expect, it } from 'vitest';
import { checkInvariants } from '../invariants.ts';
import { createRng, scriptedRng } from '../rng.ts';
import { act, makeGame, own, setCash, P } from '../testUtils.ts';
import type { GameState, PlayerId, TradeOffer } from '../types.ts';
import { nextBotAction } from './chooseAction.ts';
import type { BotLevel } from './chooseAction.ts';
import {
  botTradeCashReserve,
  botTradeMemoryKey,
  botTradeValue,
  buildBotTradeProposal,
  canBotProposeTrade,
  createBotTradeMemory,
  evaluateBotTradeResponse,
  findBotTradeCandidates,
  findNextBotTradeProposal,
  noteBotTradeResolution,
  recordBotTradeProposal,
  recordBotTradeRejection,
} from './tradeBot.ts';

const LEVELS: Record<string, BotLevel> = { p1: 'BALANCED', p2: 'BALANCED', p3: 'BALANCED' };
const levelOf = (id: PlayerId): BotLevel => LEVELS[id] ?? 'BALANCED';

function botGame(players = 3): GameState {
  const s = makeGame(players, { houseRules: { chaosLevel: 'off' } });
  s.players[0].isBot = true;
  s.round = 4;
  return s;
}

function offer(over: Partial<TradeOffer> = {}): TradeOffer {
  return {
    id: 1,
    fromId: P(1),
    toId: P(0),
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

describe('bot trade candidates', () => {
  it('finds a two-owner colour group and prefers completing with one swap', () => {
    const s = botGame();
    own(s, 1, P(0));
    own(s, 3, P(1));
    own(s, 6, P(0));
    own(s, 8, P(1));
    own(s, 9, P(1));

    const candidates = findBotTradeCandidates(s, P(0));
    expect(candidates[0].groupKey).toBe('BROWN');
    expect(candidates[0].completesWithOneSwap).toBe(true);
    expect(candidates[0].requestedTileIds).toEqual([3]);
    expect(candidates.some((c) => c.groupKey === 'LIGHT_BLUE' && c.requestedTileIds.length === 2)).toBe(true);
  });

  it('finds railways and utilities as lower-priority groups', () => {
    const s = botGame();
    own(s, 5, P(0));
    own(s, 15, P(0));
    own(s, 25, P(0));
    own(s, 35, P(1));
    own(s, 12, P(0));
    own(s, 28, P(2));

    const candidates = findBotTradeCandidates(s, P(0));
    expect(candidates.map((c) => c.kind)).toEqual(['RAILWAY', 'UTILITY']);
    expect(candidates[0].requestedTileIds).toEqual([35]);
  });

  it('excludes complete groups and groups with mortgaged or built properties', () => {
    const complete = botGame();
    own(complete, 1, P(0));
    own(complete, 3, P(0));
    expect(findBotTradeCandidates(complete, P(0))).toEqual([]);

    const mortgaged = botGame();
    own(mortgaged, 1, P(0));
    own(mortgaged, 3, P(1), 0, true);
    expect(findBotTradeCandidates(mortgaged, P(0))).toEqual([]);

    const built = botGame();
    own(built, 1, P(0));
    own(built, 3, P(1), 1, false);
    expect(findBotTradeCandidates(built, P(0))).toEqual([]);
  });
});

describe('bot trade offers', () => {
  it('builds legal offers inside each difficulty fairness range', () => {
    const cases: Array<[BotLevel, number, number]> = [
      ['CASUAL', 1.1, 1.3],
      ['BALANCED', 0.95, 1.1],
      ['SHARK', 0.75, 0.95],
    ];
    for (const [level, low, high] of cases) {
      const s = botGame();
      own(s, 1, P(0));
      own(s, 3, P(1));
      const candidate = findBotTradeCandidates(s, P(0))[0];
      const proposal = buildBotTradeProposal(s, P(0), level, candidate, scriptedRng([50]));
      expect(proposal, level).not.toBeNull();
      const asked = botTradeValue(s, P(0), candidate.requestedTileIds, 0, 0);
      const given = botTradeValue(s, P(0), proposal!.giveTileIds, proposal!.giveCash, 0);
      expect(given / asked).toBeGreaterThanOrEqual(low - 0.01);
      expect(given / asked).toBeLessThanOrEqual(high + 0.01);
      expect(s.players[0].cash - proposal!.giveCash).toBeGreaterThanOrEqual(botTradeCashReserve(s, P(0)));

      const result = act(s, { type: 'PROPOSE_TRADE', playerId: P(0), offer: proposal! });
      expect(result.state.tradeOffer?.toId).toBe(P(1));
      expect(checkInvariants(result.state)).toEqual([]);
    }
  });

  it('discards unaffordable candidates instead of dipping into the cash reserve', () => {
    const s = botGame();
    own(s, 37, P(0));
    own(s, 39, P(1));
    own(s, 1, P(0));
    setCash(s, P(0), botTradeCashReserve(s, P(0)) + 10);
    const candidate = findBotTradeCandidates(s, P(0)).find((c) => c.groupKey === 'DARK_BLUE')!;
    expect(buildBotTradeProposal(s, P(0), 'BALANCED', candidate, scriptedRng([50]))).toBeNull();
  });

  it('never pays with a property that advances the target set', () => {
    const s = botGame();
    own(s, 1, P(0));
    own(s, 3, P(1));
    own(s, 6, P(0));
    own(s, 8, P(1));
    own(s, 9, P(1));
    const candidate = findBotTradeCandidates(s, P(0)).find((c) => c.groupKey === 'BROWN')!;
    const proposal = buildBotTradeProposal(s, P(0), 'CASUAL', candidate, scriptedRng([50]));
    expect(proposal).not.toBeNull();
    expect(proposal!.giveTileIds).not.toContain(6);
  });
});

describe('bot trade proposal gates', () => {
  function readyGame(): GameState {
    const s = botGame();
    own(s, 1, P(0));
    own(s, 3, P(1));
    return s;
  }

  it('blocks the first three rounds, jail, auction, debt and open offers', () => {
    const memory = createBotTradeMemory();
    const early = readyGame();
    early.round = 3;
    expect(canBotProposeTrade(early, P(0), memory)).toBe(false);

    const jailed = readyGame();
    jailed.players[0].inJail = true;
    expect(canBotProposeTrade(jailed, P(0), memory)).toBe(false);

    const auction = readyGame();
    auction.phase = { kind: 'AUCTION' };
    expect(canBotProposeTrade(auction, P(0), memory)).toBe(false);

    const debt = readyGame();
    debt.phase = { kind: 'DEBT' };
    expect(canBotProposeTrade(debt, P(0), memory)).toBe(false);

    const open = readyGame();
    open.tradeOffer = offer();
    expect(canBotProposeTrade(open, P(0), memory)).toBe(false);
    expect(canBotProposeTrade(readyGame(), P(0), memory)).toBe(true);
  });

  it('uses the injected rng probability and allows only one proposal per turn', () => {
    const s = readyGame();
    const memory = createBotTradeMemory();
    const botIds = new Set([P(0)]);
    expect(findNextBotTradeProposal(s, botIds, levelOf, scriptedRng([99]), memory)).toBeNull();

    const proposal = findNextBotTradeProposal(s, botIds, levelOf, scriptedRng([0, 50]), memory);
    expect(proposal?.type).toBe('PROPOSE_TRADE');
    recordBotTradeProposal(memory, s, P(0));
    expect(findNextBotTradeProposal(s, botIds, levelOf, scriptedRng([0, 50]), memory)).toBeNull();
  });

  it('cools down for five rounds after a rejection and backs off after two', () => {
    const s = readyGame();
    const memory = createBotTradeMemory();
    const botIds = new Set([P(0)]);
    recordBotTradeRejection(memory, s, P(0), P(1), 'BROWN');
    expect(memory.cooldownUntilRound[botTradeMemoryKey(P(0), P(1), 'BROWN')]).toBe(9);
    expect(findNextBotTradeProposal(s, botIds, levelOf, scriptedRng([0, 50]), memory)).toBeNull();

    s.round = 10;
    expect(findNextBotTradeProposal(s, botIds, levelOf, scriptedRng([0, 50]), memory)?.type).toBe(
      'PROPOSE_TRADE',
    );

    const backedOff = readyGame();
    const memory2 = createBotTradeMemory();
    recordBotTradeRejection(memory2, backedOff, P(0), P(1), 'BROWN');
    recordBotTradeRejection(memory2, backedOff, P(0), P(2), 'LIGHT_BLUE');
    expect(canBotProposeTrade(backedOff, P(0), memory2)).toBe(false);
    backedOff.round = 13;
    expect(canBotProposeTrade(backedOff, P(0), memory2)).toBe(true);
  });
});

describe('bot trade responses', () => {
  it('applies ordinary value thresholds by difficulty', () => {
    const cases: Array<[BotLevel, number]> = [
      ['CASUAL', 54],
      ['BALANCED', 60],
      ['SHARK', 66],
    ];
    for (const [level, threshold] of cases) {
      const s = botGame();
      own(s, 1, P(0));
      own(s, 6, P(1));
      const below = evaluateBotTradeResponse(
        s,
        offer({ getTileIds: [1], giveCash: threshold - 1 }),
        level,
      );
      const at = evaluateBotTradeResponse(s, offer({ getTileIds: [1], giveCash: threshold }), level);
      expect(below.accept, `${level} below`).toBe(false);
      expect(at.accept, `${level} at`).toBe(true);
    }
  });

  it('requires 150% to hand the proposer a completed set without receiving one', () => {
    for (const level of ['CASUAL', 'BALANCED', 'SHARK'] as BotLevel[]) {
      const s = botGame();
      own(s, 1, P(0));
      own(s, 3, P(1));
      const below = evaluateBotTradeResponse(s, offer({ getTileIds: [1], giveCash: 89 }), level);
      const at = evaluateBotTradeResponse(s, offer({ getTileIds: [1], giveCash: 90 }), level);
      expect(below.givesMonopoly).toBe(true);
      expect(below.accept, `${level} below`).toBe(false);
      expect(below.rejectReason).toBe('monopoly');
      expect(at.accept, `${level} at`).toBe(true);
    }
  });

  it('accepts a monopoly swap when the bot also completes a set at its normal threshold', () => {
    const s = botGame();
    own(s, 1, P(0));
    own(s, 6, P(0));
    own(s, 3, P(1));
    own(s, 8, P(1));
    own(s, 9, P(1));
    const decision = evaluateBotTradeResponse(
      s,
      offer({ giveTileIds: [3], getTileIds: [6], giveCash: 0 }),
      'BALANCED',
    );
    expect(decision.givesMonopoly).toBe(true);
    expect(decision.receivesMonopoly).toBe(true);
    expect(decision.accept).toBe(true);
  });

  it('rejects when accepting would drop the bot under its cash reserve', () => {
    const s = botGame();
    own(s, 37, P(0));
    own(s, 1, P(0));
    own(s, 39, P(1));
    setCash(s, P(0), 160);
    const decision = evaluateBotTradeResponse(
      s,
      offer({ giveTileIds: [39], getTileIds: [1], getCash: 100 }),
      'BALANCED',
    );
    expect(decision.cashAfter).toBeLessThan(decision.reserve);
    expect(decision.accept).toBe(false);
    expect(decision.rejectReason).toBe('reserve');
  });

  it('answers incoming offers through nextBotAction', () => {
    const s = botGame(2);
    s.players[1].isBot = true;
    own(s, 3, P(1));
    own(s, 1, P(0));
    s.tradeOffer = offer({ fromId: P(0), toId: P(1), getTileIds: [3], giveTileIds: [], giveCash: 0 });
    const action = nextBotAction(s, new Set([P(1)]), () => 'BALANCED', createRng(7));
    expect(action?.type).toBe('DECLINE_TRADE');
  });
});

describe('short bot trade simulation', () => {
  it('proposes and resolves a trade within 200 deterministic actions without stalling', () => {
    const s0 = botGame();
    s0.players.forEach((p) => {
      p.isBot = true;
    });
    own(s0, 1, P(0));
    own(s0, 3, P(1));

    const botIds = new Set(s0.players.map((p) => p.id));
    const memory = createBotTradeMemory();
    const decisionRng = scriptedRng([0, 50], 999);
    const engineRng = createRng(42);
    let state = s0;
    let proposals = 0;
    let steps = 0;

    while (steps < 200 && state.phase.kind !== 'GAME_OVER') {
      const action = nextBotAction(state, botIds, levelOf, decisionRng, memory);
      if (!action) break;
      const previous = state;
      const result = act(state, action, engineRng);
      if (action.type === 'PROPOSE_TRADE') {
        proposals += 1;
        recordBotTradeProposal(memory, result.state, action.playerId);
      }
      noteBotTradeResolution(memory, previous, result.events);
      state = result.state;
      steps += 1;
      expect(checkInvariants(state)).toEqual([]);
      expect(state.players.every((p) => p.cash >= 0)).toBe(true);
    }

    expect(proposals).toBeGreaterThanOrEqual(1);
    expect(steps).toBeGreaterThan(2);
    expect(steps).toBeLessThanOrEqual(200);
  });
});
