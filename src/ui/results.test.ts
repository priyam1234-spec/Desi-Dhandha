import { describe, expect, it } from 'vitest';
import { netWorth } from '../engine/rent.ts';
import { computeStandings } from '../engine/standings.ts';
import { makeGame, own, P } from '../engine/testUtils.ts';
import type { GameOverResult } from '../engine/types.ts';
import { computeAwards, gameOverReasonDetail, netWorthSeries, winnerTitle } from './results.ts';

describe('results display data', () => {
  it('computes richest, rent and property awards from standings and stats', () => {
    const s = makeGame(3);
    own(s, 1, P(0));
    own(s, 3, P(0));
    own(s, 5, P(0));
    own(s, 6, P(1));
    s.stats.players[P(0)] = { rentReceived: 120, rentPaid: 40, turnsTaken: 5 };
    s.stats.players[P(1)] = { rentReceived: 300, rentPaid: 90, turnsTaken: 5 };
    s.stats.players[P(2)] = { rentReceived: 0, rentPaid: 200, turnsTaken: 4 };

    const awards = computeAwards(s, computeStandings(s));
    expect(awards.map((award) => award.id)).toEqual(['richest', 'rent', 'properties']);
    expect(awards.find((award) => award.id === 'rent')?.playerIds).toEqual([P(1)]);
    expect(awards.find((award) => award.id === 'properties')?.playerIds).toEqual([P(0)]);
  });

  it('skips awards with no meaningful winner', () => {
    const s = makeGame(2);
    const awards = computeAwards(s, computeStandings(s));
    expect(awards.map((award) => award.id)).toEqual(['richest']);
  });

  it('appends a final chart point and avoids duplicating a matching snapshot', () => {
    const s = makeGame(2);
    s.stats.netWorthByRound = [
      { round: 1, values: { [P(0)]: netWorth(s, P(0)) - 100, [P(1)]: netWorth(s, P(1)) - 50 } },
    ];
    let series = netWorthSeries(s);
    expect(series.map((point) => point.label)).toEqual(['R1', 'Final']);
    expect(series.at(-1)?.final).toBe(true);

    s.stats.netWorthByRound = [
      { round: 1, values: { [P(0)]: netWorth(s, P(0)), [P(1)]: netWorth(s, P(1)) } },
    ];
    series = netWorthSeries(s);
    expect(series.map((point) => point.label)).toEqual(['R1']);
  });

  it('titles the winner for the viewer, opponents and ties', () => {
    const s = makeGame(3);
    const resultWith = (winnerIds: string[]): GameOverResult => ({
      winnerId: winnerIds[0] ?? null,
      winnerIds,
      reason: 'ROUND_LIMIT',
      standings: [],
    });
    expect(winnerTitle(s, resultWith([P(0)]), P(0))).toBe('You win!');
    expect(winnerTitle(s, resultWith([P(1)]), P(0))).toBe('Player 2 wins!');
    expect(winnerTitle(s, resultWith([P(0), P(1)]), P(0))).toBe("It's a tie between you and Player 2");
    expect(winnerTitle(s, resultWith([P(1), P(2)]), P(0))).toBe("It's a tie between Player 2 and Player 3");
    expect(winnerTitle(s, resultWith([]), P(0))).toBe('Game over');
  });

  it('does not repeat the reason in the detail line', () => {
    expect(gameOverReasonDetail('ROUND_LIMIT')).toBe('Highest net worth wins.');
    expect(gameOverReasonDetail('LAST_PLAYER')).toBe('');
  });
});
