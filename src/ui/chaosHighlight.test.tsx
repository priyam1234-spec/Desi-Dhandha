import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { COASTAL_TILE_IDS } from '../engine/chaos.ts';
import { makeGame } from '../engine/testUtils.ts';
import type { GameState } from '../engine/types.ts';
import { chaosHighlightFor } from './chaosHighlight.ts';
import { GameBoard } from './GameBoard.tsx';

function withMonsoon(s: GameState): GameState {
  s.chaos = { ...s.chaos, active: { eventId: 'monsoon', groupId: null, roundsRemaining: 2 } };
  return s;
}

describe('chaosHighlightFor lifecycle', () => {
  it('is null with no active event and no recent instant', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    expect(chaosHighlightFor(s, null)).toBeNull();
  });

  it('shows timed-event tiles while active', () => {
    const s = withMonsoon(makeGame(2, { houseRules: { chaosLevel: 'off' } }));
    const highlight = chaosHighlightFor(s, null);
    expect(highlight?.eventId).toBe('monsoon');
    expect(highlight?.emoji).toBe('🌧️');
    expect(highlight?.tileIds).toEqual([...COASTAL_TILE_IDS].sort((a, b) => a - b));
  });

  it('clears when the event ends', () => {
    const s = withMonsoon(makeGame(2, { houseRules: { chaosLevel: 'off' } }));
    s.chaos = { ...s.chaos, active: null };
    expect(chaosHighlightFor(s, null)).toBeNull();
  });

  it('clears in GAME_OVER even with an active event', () => {
    const s = withMonsoon(makeGame(2, { houseRules: { chaosLevel: 'off' } }));
    s.phase = { kind: 'GAME_OVER', winnerId: s.players[0].id, winnerIds: [s.players[0].id], reason: 'ROUND_LIMIT', standings: [] };
    expect(chaosHighlightFor(s, null)).toBeNull();
    expect(chaosHighlightFor(s, { eventId: 'monsoon', tileIds: [39] })).toBeNull();
  });

  it('uses the recent instant highlight when nothing is active', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    const highlight = chaosHighlightFor(s, { eventId: 'jugaad-fix', tileIds: [24] });
    expect(highlight).toEqual({ eventId: 'jugaad-fix', emoji: '🔧', tileIds: [24] });
    expect(chaosHighlightFor(s, { eventId: 'diwali-bonus', tileIds: [] })).toBeNull();
  });

  it('active timed event wins over a recent instant', () => {
    const s = withMonsoon(makeGame(2, { houseRules: { chaosLevel: 'off' } }));
    const highlight = chaosHighlightFor(s, { eventId: 'jugaad-fix', tileIds: [24] });
    expect(highlight?.eventId).toBe('monsoon');
  });
});

describe('GameBoard chaos glow', () => {
  it('renders a glow box with the event icon per affected tile', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    const html = renderToStaticMarkup(
      <GameBoard
        state={s}
        heatmap={false}
        selectedTileId={null}
        chaosHighlight={{ tileIds: [39, 5], emoji: '🌧️' }}
        onSelect={() => {}}
        diceKey="none"
        center={<div />}
      />,
    );
    expect(html.match(/chaos-tile-glow/g)).toHaveLength(2);
    expect(html).toContain('🌧️');
  });

  it('renders no glow without a highlight', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    const html = renderToStaticMarkup(
      <GameBoard state={s} heatmap={false} selectedTileId={null} onSelect={() => {}} diceKey="none" center={<div />} />,
    );
    expect(html).not.toContain('chaos-tile-glow');
  });
});
