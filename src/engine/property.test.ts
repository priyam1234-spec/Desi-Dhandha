import { describe, expect, it } from 'vitest';
import { startingCashFor } from './gameModes.ts';
import { checkInvariants } from './invariants.ts';
import { playRandomGame } from './simulate.ts';
import { makeGame } from './testUtils.ts';

describe('engine invariants', () => {
  it('starts with a consistent state', () => {
    const s = makeGame(4);
    expect(checkInvariants(s)).toEqual([]);
  });

  it('conserves total money across many random games', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const result = playRandomGame(seed, { players: 4, maxSteps: 6000 });
      expect(result.violations, `seed ${seed}: ${result.violations.join('; ')}`).toEqual([]);
      const total = result.state.players.reduce((n, p) => n + p.cash, 0);
      expect(total).toBe(
        result.state.players.length * startingCashFor(result.state.houseRules.gameMode) + result.state.bankFlow,
      );
    }
  });

  it('reaches game over in at least one simulated game', () => {
    const results = [1, 2, 3, 4, 5].map((seed) => playRandomGame(seed, { players: 3, maxSteps: 12000 }));
    expect(results.some((r) => r.finished)).toBe(true);
  });

  it('exercises every major action type in simulation', () => {
    const results = [1, 2, 3, 4, 5, 6].map((seed) => playRandomGame(seed, { players: 4, maxSteps: 6000 }));
    const seen = new Set<string>();
    for (const r of results) for (const [k, v] of Object.entries(r.actionCounts)) if (v > 0) seen.add(k);
    for (const expected of ['ROLL_DICE', 'BUY', 'PASS_BUY', 'BID', 'AUCTION_PASS', 'BUILD', 'SELL_BUILDING', 'MORTGAGE', 'END_TURN']) {
      expect(seen.has(expected), `never saw ${expected}`).toBe(true);
    }
  });
});
