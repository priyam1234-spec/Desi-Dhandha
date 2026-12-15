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
  botTradeProposalCap,
  botTradeValue,
  buildBotTradeProposal,
  canBotProposeTrade,
  createBotTradeMemory,
  evaluateBotTradeResponse,
  findBotTradeCandidates,
  findNextBotTradeProposal,
  isLeaderOrNearLeader,
  monopolyPremiumFor,
  noteBotTradeResolution,
  receiverCanBuildImmediately,
  recordBotTradeProposal,
  recordBotTradeRejection,
  tradeCompletesGroupFor,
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
  it('builds legal offers inside each difficulty opening range (fair value including premium)', () => {
    const cases: Array<[BotLevel, number, number]> = [
      ['CASUAL', 1.0, 1.15],
      ['BALANCED', 0.9, 1.05],
      ['SHARK', 0.7, 0.9],
    ];
    for (const [level, low, high] of cases) {
      const s = botGame();
      own(s, 1, P(0));
      own(s, 3, P(1));
      const candidate = findBotTradeCandidates(s, P(0))[0];
      const proposal = buildBotTradeProposal(s, P(0), level, candidate, scriptedRng([50]));
      expect(proposal, level).not.toBeNull();
      const asked =
        botTradeValue(s, P(0), candidate.requestedTileIds, 0, 0) +
        monopolyPremiumFor(s, P(0), candidate.requestedTileIds);
      const given = botTradeValue(s, P(0), proposal!.giveTileIds, proposal!.giveCash, 0);
      expect(given / asked).toBeGreaterThanOrEqual(low - 0.01);
      expect(given / asked).toBeLessThanOrEqual(high + 0.01);
      expect(s.players[0].cash - proposal!.giveCash).toBeGreaterThanOrEqual(botTradeCashReserve(s, P(0)));
      // The bot itself completes BROWN here; the payment must never complete/advance the target's set.
      expect(
        tradeCompletesGroupFor(s, P(0), candidate.targetId, proposal!.giveTileIds, candidate.requestedTileIds, candidate.targetId),
      ).toBe(false);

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

  it('escalates 10-20% after a rejection, clamps at the cap, and stops at the cap', () => {
    // Asked (fair + premium) for tile 3: fair 124 + premium 700 = 824.
    const setup = (botCash: number) => {
      const s = botGame();
      own(s, 1, P(0));
      own(s, 3, P(1));
      setCash(s, P(0), botCash);
      const candidate = findBotTradeCandidates(s, P(0)).find((c) => c.groupKey === 'BROWN')!;
      return { s, candidate };
    };
    const key = botTradeMemoryKey(P(0), P(1), 'BROWN');

    // +15% (scripted rng step 5) on a previous effective ratio of 1.0.
    {
      const { s, candidate } = setup(5000);
      const memory = createBotTradeMemory();
      memory.proposalRatios[key] = 1.0;
      const proposal = buildBotTradeProposal(s, P(0), 'CASUAL', candidate, scriptedRng([5]), memory);
      expect(proposal).not.toBeNull();
      const ratio = proposal!.giveCash / 824;
      expect(ratio).toBeGreaterThanOrEqual(1.1);
      expect(ratio).toBeLessThanOrEqual(1.2);
      expect(s.players[0].cash - proposal!.giveCash).toBeGreaterThanOrEqual(botTradeCashReserve(s, P(0)));
    }

    // +20% on 1.25 would be 1.5, clamped to the Casual cap of 1.3.
    {
      const { s, candidate } = setup(5000);
      const memory = createBotTradeMemory();
      memory.proposalRatios[key] = 1.25;
      const proposal = buildBotTradeProposal(s, P(0), 'CASUAL', candidate, scriptedRng([10]), memory);
      expect(proposal).not.toBeNull();
      expect(proposal!.giveCash / 824).toBeLessThanOrEqual(1.3);
      expect(proposal!.giveCash / 824).toBeGreaterThanOrEqual(1.29);
    }

    // Previous offer already at the cap: bot stops asking for this set.
    {
      const { s, candidate } = setup(5000);
      const memory = createBotTradeMemory();
      memory.proposalRatios[key] = botTradeProposalCap('CASUAL');
      expect(buildBotTradeProposal(s, P(0), 'CASUAL', candidate, scriptedRng([0]), memory)).toBeNull();
    }

    // Escalation never dips into the cash reserve.
    {
      const { s, candidate } = setup(200);
      const memory = createBotTradeMemory();
      memory.proposalRatios[key] = 1.0;
      expect(buildBotTradeProposal(s, P(0), 'CASUAL', candidate, scriptedRng([5]), memory)).toBeNull();
    }

    expect(botTradeProposalCap('CASUAL')).toBe(1.3);
    expect(botTradeProposalCap('BALANCED')).toBe(1.2);
    expect(botTradeProposalCap('SHARK')).toBe(1.05);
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

  it('stingy monopoly premium: colour rent potential dominates, railway 3x-price floor dominates', () => {
    // BROWN: received price 60 -> 3x = 180, but group hotel-rent potential = 250 + 450 = 700.
    const brown = botGame();
    own(brown, 1, P(0));
    own(brown, 3, P(1));
    expect(monopolyPremiumFor(brown, P(1), [1])).toBe(700);

    // Railways: received price 200 -> 3x = 600 beats the 4-line rent potential of 200.
    const rail = botGame();
    own(rail, 5, P(0));
    own(rail, 15, P(1));
    own(rail, 25, P(1));
    own(rail, 35, P(1));
    expect(monopolyPremiumFor(rail, P(1), [5])).toBe(600);
  });

  it('requires 175%/225% of fair+premium to hand over a completed set (Casual/Balanced)', () => {
    // Effective give value: fair 60 (tile 1) + premium 700 = 760.
    const cases: Array<[BotLevel, number, number]> = [
      ['CASUAL', 1.75, 1400], // proposer cash: pays 1330, keeps 70 (< 3 houses = 150, no build floor)
      ['BALANCED', 2.25, 1750], // pays 1710, keeps 40
    ];
    for (const [level, ratio, proposerCash] of cases) {
      const s = botGame();
      own(s, 1, P(0));
      own(s, 3, P(1));
      setCash(s, P(1), proposerCash);
      const needed = Math.ceil(760 * ratio);
      const below = evaluateBotTradeResponse(s, offer({ getTileIds: [1], giveCash: needed - 1 }), level);
      const at = evaluateBotTradeResponse(s, offer({ getTileIds: [1], giveCash: needed }), level);
      expect(below.givesMonopoly, level).toBe(true);
      expect(below.premium, level).toBe(700);
      expect(below.effectiveGiveValue, level).toBe(760);
      expect(below.monopolyGroupLabel, level).toBe('Brown');
      expect(below.accept, `${level} below`).toBe(false);
      expect(below.rejectReason, level).toBe('monopoly');
      expect(at.accept, `${level} at`).toBe(true);
    }
  });

  it('raises the price to 300% when the receiver could build on the set immediately', () => {
    const s = botGame();
    own(s, 1, P(0));
    own(s, 3, P(1));
    setCash(s, P(1), 2300); // after paying 2280 keeps 20; after 175% (1330) would keep 970 >= 3 houses (150)
    const richOffer = offer({ getTileIds: [1], giveCash: 1330 });
    expect(receiverCanBuildImmediately(s, richOffer)).toBe(true);

    const below = evaluateBotTradeResponse(s, offer({ getTileIds: [1], giveCash: 2279 }), 'CASUAL');
    const at = evaluateBotTradeResponse(s, offer({ getTileIds: [1], giveCash: 2280 }), 'CASUAL');
    expect(below.requiredRatio).toBe(3.0);
    expect(below.accept).toBe(false);
    expect(at.accept).toBe(true);

    // Same offer from a cash-poor proposer: no immediate-build floor, plain 175% applies.
    const poor = botGame();
    own(poor, 1, P(0));
    own(poor, 3, P(1));
    setCash(poor, P(1), 1400);
    expect(receiverCanBuildImmediately(poor, richOffer)).toBe(false);
    expect(evaluateBotTradeResponse(poor, richOffer, 'CASUAL').accept).toBe(true);
  });

  it('Shark never feeds the leader or near-leader, but trades with a trailing player at 300%', () => {
    const leader = botGame();
    own(leader, 1, P(0));
    own(leader, 3, P(1));
    setCash(leader, P(1), 5000); // clear net-worth leader
    expect(isLeaderOrNearLeader(leader, P(1))).toBe(true);
    const fed = evaluateBotTradeResponse(leader, offer({ getTileIds: [1], giveCash: 99999 }), 'SHARK');
    expect(fed.accept).toBe(false);
    expect(fed.rejectReason).toBe('monopoly');

    const trailing = botGame();
    own(trailing, 1, P(0));
    own(trailing, 3, P(1));
    setCash(trailing, P(2), 3000); // leader with 3000
    setCash(trailing, P(1), 2300); // net worth 2360 < 80% of 3000 = 2400 -> trailing, and can pay 2280
    expect(isLeaderOrNearLeader(trailing, P(1))).toBe(false);
    const below = evaluateBotTradeResponse(trailing, offer({ getTileIds: [1], giveCash: 2279 }), 'SHARK');
    const at = evaluateBotTradeResponse(trailing, offer({ getTileIds: [1], giveCash: 2280 }), 'SHARK');
    expect(below.accept).toBe(false);
    expect(at.accept).toBe(true);
  });

  it('accepts a monopoly swap at the own-set ratio when the bot also completes a set', () => {
    const cases: Array<[BotLevel, number]> = [
      ['CASUAL', 1.0],
      ['BALANCED', 1.25],
    ];
    for (const [level, ownRatio] of cases) {
      const s = botGame();
      own(s, 1, P(0));
      own(s, 6, P(0));
      own(s, 3, P(1));
      own(s, 8, P(1));
      own(s, 9, P(1));
      // receiveValue at 0 cash = 124 (tile 3: 60 + rent bump 4 + completion bonus 60).
      // effective give = fair 100 (tile 6) + premium 1700 (Light Blue hotel rents) = 1800.
      const neededCash = Math.ceil(1800 * ownRatio) - botTradeValue(s, P(0), [3], 0, 0);
      // Proposer keeps only 74 after paying: below 3 Light Blue houses (150), so no build floor.
      setCash(s, P(1), neededCash + 74);
      const below = evaluateBotTradeResponse(
        s,
        offer({ giveTileIds: [3], getTileIds: [6], giveCash: neededCash - 1 }),
        level,
      );
      const at = evaluateBotTradeResponse(
        s,
        offer({ giveTileIds: [3], getTileIds: [6], giveCash: neededCash }),
        level,
      );
      expect(at.givesMonopoly, level).toBe(true);
      expect(at.receivesMonopoly, level).toBe(true);
      expect(at.premium, level).toBe(1700);
      expect(at.effectiveGiveValue, level).toBe(1800);
      expect(below.accept, `${level} below own-set ratio`).toBe(false);
      expect(at.accept, `${level} at own-set ratio`).toBe(true);
    }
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
