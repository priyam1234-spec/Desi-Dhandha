import { DESI_TOKENS } from '../data/boardData.ts';
import { createRng } from '../engine/rng.ts';
import { createGame } from '../engine/setup.ts';
import { computeGameOverResult } from '../engine/standings.ts';
import { createGameStats } from '../engine/stats.ts';
import type { GameState } from '../engine/types.ts';
import type { LocalConfig } from '../ui/types.ts';
import { tokens } from '../theme/tokens.ts';

/**
 * Hand-built GAME_OVER state for visual checks of the results overlay.
 * Dev-only: loaded by App.tsx via dynamic import behind `import.meta.env.DEV`
 * when the URL has `?fixture=gameover`, so it stays out of the production bundle.
 */
export function createGameOverFixture(): { config: LocalConfig; state: GameState } {
  const config: LocalConfig = {
    seats: [
      { id: 'you', name: 'Priya', tokenId: DESI_TOKENS[0].id, color: tokens.playerColors[0], isBot: false, level: 'BALANCED' },
      { id: 'guest', name: 'Rahul', tokenId: DESI_TOKENS[1].id, color: tokens.playerColors[1], isBot: false, level: 'BALANCED' },
      { id: 'bot-1', name: 'Chai Bot', tokenId: DESI_TOKENS[2].id, color: tokens.playerColors[2], isBot: true, level: 'BALANCED' },
      { id: 'shark', name: 'Shark Seth', tokenId: DESI_TOKENS[3].id, color: tokens.playerColors[3], isBot: true, level: 'BALANCED' },
    ],
  };
  const { state } = createGame(
    {
      players: config.seats.map((s) => ({ id: s.id, name: s.name, tokenId: s.tokenId, color: s.color, isBot: s.isBot })),
      houseRules: { gameMode: 'quick', roundLimit: 8 },
      keepOrder: true,
    },
    createRng(8),
  );

  const fixture = structuredClone(state);
  const [you, guest, bot, shark] = fixture.players;
  you.cash = 1850;
  guest.cash = 1240;
  bot.cash = 760;
  shark.cash = 0;
  shark.bankrupt = true;
  you.position = 0;
  guest.position = 10;
  bot.position = 20;
  shark.position = 30;
  fixture.currentIdx = 0;
  fixture.round = 8;
  fixture.turnNumber = 31;
  fixture.bankruptcyOrder = [shark.id];

  fixture.props[39] = { ownerId: you.id, mortgaged: false, buildings: 5 };
  fixture.props[24] = { ownerId: you.id, mortgaged: false, buildings: 3 };
  fixture.props[11] = { ownerId: you.id, mortgaged: false, buildings: 2 };
  fixture.props[31] = { ownerId: guest.id, mortgaged: false, buildings: 3 };
  fixture.props[34] = { ownerId: guest.id, mortgaged: false, buildings: 2 };
  fixture.props[16] = { ownerId: guest.id, mortgaged: false, buildings: 1 };
  fixture.props[12] = { ownerId: bot.id, mortgaged: false, buildings: 3 };
  fixture.props[6] = { ownerId: bot.id, mortgaged: false, buildings: 1 };
  fixture.props[1] = { ownerId: shark.id, mortgaged: true, buildings: 0 };
  fixture.props[3] = { ownerId: shark.id, mortgaged: true, buildings: 0 };
  fixture.houseSupply = 12;
  fixture.hotelSupply = 2;

  fixture.stats = createGameStats(fixture.players.map((player) => player.id));
  fixture.stats.players[you.id] = { rentReceived: 980, rentPaid: 240, turnsTaken: 8 };
  fixture.stats.players[guest.id] = { rentReceived: 1240, rentPaid: 610, turnsTaken: 8 };
  fixture.stats.players[bot.id] = { rentReceived: 430, rentPaid: 720, turnsTaken: 8 };
  fixture.stats.players[shark.id] = { rentReceived: 260, rentPaid: 900, turnsTaken: 7 };

  const snapshots: Array<Record<string, number>> = [
    { [you.id]: 2050, [guest.id]: 1980, [bot.id]: 2010, [shark.id]: 1900 },
    { [you.id]: 2180, [guest.id]: 2050, [bot.id]: 1960, [shark.id]: 1720 },
    { [you.id]: 2240, [guest.id]: 1990, [bot.id]: 2020, [shark.id]: 1490 },
    { [you.id]: 2390, [guest.id]: 2140, [bot.id]: 1980, [shark.id]: 1260 },
    { [you.id]: 2520, [guest.id]: 2260, [bot.id]: 2070, [shark.id]: 980 },
    { [you.id]: 2680, [guest.id]: 2380, [bot.id]: 2030, [shark.id]: 740 },
    { [you.id]: 2810, [guest.id]: 2460, [bot.id]: 2100, [shark.id]: 420 },
  ];
  fixture.stats.netWorthByRound = snapshots.map((values, index) => ({ round: index + 1, values }));

  fixture.phase = { kind: 'GAME_OVER', ...computeGameOverResult(fixture, 'ROUND_LIMIT') };
  return { config, state: fixture };
}
