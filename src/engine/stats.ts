import { netWorth } from './rent.ts';
import type { GameState, GameStats, NetWorthRound, PlayerId, PlayerStats } from './types.ts';

const zeroStats = (): PlayerStats => ({ rentReceived: 0, rentPaid: 0, turnsTaken: 0 });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

export function createGameStats(playerIds: readonly PlayerId[]): GameStats {
  const players: Record<PlayerId, PlayerStats> = {};
  for (const id of playerIds) players[id] = zeroStats();
  return { players, netWorthByRound: [] };
}

export function migrateGameStats(raw: unknown, playerIds: readonly PlayerId[]): GameStats {
  const source = isRecord(raw) ? raw : {};
  const rawPlayers = isRecord(source.players) ? source.players : {};
  const players: Record<PlayerId, PlayerStats> = {};
  for (const id of playerIds) {
    const entry = isRecord(rawPlayers[id]) ? rawPlayers[id] : {};
    players[id] = {
      rentReceived: count(entry.rentReceived),
      rentPaid: count(entry.rentPaid),
      turnsTaken: count(entry.turnsTaken),
    };
  }
  const netWorthByRound: NetWorthRound[] = [];
  if (Array.isArray(source.netWorthByRound)) {
    for (const entry of source.netWorthByRound) {
      if (!isRecord(entry) || typeof entry.round !== 'number' || !Number.isInteger(entry.round)) continue;
      if (!isRecord(entry.values)) continue;
      const values: Record<PlayerId, number> = {};
      for (const id of playerIds) values[id] = count(entry.values[id]);
      netWorthByRound.push({ round: entry.round, values });
    }
  }
  return { players, netWorthByRound };
}

export function recordNetWorthRound(state: GameState): void {
  const values: Record<PlayerId, number> = {};
  for (const player of state.players) values[player.id] = netWorth(state, player.id);
  state.stats.netWorthByRound.push({ round: state.round, values });
}

export function recordRent(state: GameState, from: PlayerId, to: PlayerId, amount: number): void {
  if (amount <= 0) return;
  const payer = state.stats.players[from];
  const receiver = state.stats.players[to];
  if (payer) payer.rentPaid += amount;
  if (receiver) receiver.rentReceived += amount;
}

export function recordTurn(state: GameState, playerId: PlayerId): void {
  const entry = state.stats.players[playerId];
  if (entry) entry.turnsTaken += 1;
}
