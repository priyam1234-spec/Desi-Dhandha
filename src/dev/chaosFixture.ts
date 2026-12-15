import { createRng } from '../engine/rng.ts';
import { CHAOS_EVENTS } from '../engine/chaos.ts';
import { createGame } from '../engine/setup.ts';
import type { ChaosEventId, GameState } from '../engine/types.ts';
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
 *
 * `?fixture=chaos&chaos=<eventId>` swaps in any other event as the active
 * one (instant events too, for highlight checks) and deals a spread of
 * owned/built/mortgaged tiles so every event's affected tiles are visible.
 */
export function createChaosFixture(chaosParam?: string | null): { config: LocalConfig; state: GameState } {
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

  const requested = chaosParam && chaosParam in CHAOS_EVENTS ? (chaosParam as ChaosEventId) : null;
  if (requested) {
    const def = CHAOS_EVENTS[requested];
    fixture.chaos = {
      rngState: fixture.chaos.rngState,
      recent: ['ipl-season'],
      active: {
        eventId: requested,
        groupId: requested === 'festival-rush' ? 'RED' : null,
        roundsRemaining: Math.max(1, def.durationRounds),
      },
    };
    // Spread of ownership so scope/built/mortgaged highlights are all visible.
    for (const id of [1, 3, 5, 15, 25, 35]) fixture.props[id] = { ownerId: guest.id, mortgaged: false, buildings: 0 };
    for (const id of [6, 8, 11, 28, 31, 34]) fixture.props[id] = { ownerId: you.id, mortgaged: false, buildings: 0 };
    fixture.props[12] = { ownerId: guest.id, mortgaged: false, buildings: 2 };
    fixture.props[24] = { ownerId: guest.id, mortgaged: true, buildings: 0 };
    fixture.houseSupply = Math.max(0, fixture.houseSupply - 2);
  }

  return { config, state: fixture };
}
