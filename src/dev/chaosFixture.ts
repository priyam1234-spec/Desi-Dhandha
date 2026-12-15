import { createRng } from '../engine/rng.ts';
import { createGame } from '../engine/setup.ts';
import type { GameState } from '../engine/types.ts';
import type { LocalConfig } from '../ui/types.ts';
import { DESI_TOKENS } from '../data/boardData.ts';
import { tokens } from '../theme/tokens.ts';

/**
 * Hand-built state for deterministic visual checks of the chaos banner and
 * chaos-adjusted deed rents. Dev-only: loaded by App.tsx via dynamic import
 * behind `import.meta.env.DEV` when the URL has `?fixture=chaos`, so it
 * stays out of the production bundle.
 *
 * Shows a Monsoon event (2 rounds left) banner above the board; Guest owns
 * the coastal Mumbai tile (39) with a hotel, so its deed card shows halved
 * rents plus the Monsoon rent note. Both seats are human so the state never
 * advances on its own.
 */
export function createChaosFixture(): { config: LocalConfig; state: GameState } {
  const config: LocalConfig = {
    seats: [
      { id: 'you', name: 'You', tokenId: DESI_TOKENS[0].id, color: tokens.playerColors[0], isBot: false, level: 'BALANCED' },
      { id: 'guest', name: 'Guest', tokenId: DESI_TOKENS[1].id, color: tokens.playerColors[1], isBot: false, level: 'BALANCED' },
    ],
    houseRules: { chaosLevel: 'wild' },
  };
  const { state } = createGame(
    {
      players: config.seats.map((s) => ({ id: s.id, name: s.name, tokenId: s.tokenId, color: s.color, isBot: s.isBot })),
      houseRules: config.houseRules,
      keepOrder: true,
    },
    createRng(42),
  );

  const fixture = structuredClone(state);
  const [you, guest] = fixture.players;
  you.position = 6;
  guest.position = 39;
  you.cash = 840;
  guest.cash = 430;
  fixture.currentIdx = 0;
  fixture.round = 4;
  fixture.turnNumber = 7;
  fixture.phase = { kind: 'AWAIT_ROLL' };

  fixture.props[39] = { ownerId: guest.id, mortgaged: false, buildings: 5 };
  fixture.hotelSupply = Math.max(0, fixture.hotelSupply - 1);
  fixture.chaos = {
    rngState: fixture.chaos.rngState,
    recent: ['ipl-season'],
    active: { eventId: 'monsoon', groupId: null, roundsRemaining: 2 },
  };

  return { config, state: fixture };
}
