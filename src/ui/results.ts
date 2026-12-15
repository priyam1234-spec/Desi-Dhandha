import { formatMoney } from '../data/boardData.ts';
import { netWorth } from '../engine/rent.ts';
import type { GameOverResult, GameState, PlayerId, Standing } from '../engine/types.ts';

export interface ResultAward {
  id: 'richest' | 'rent' | 'properties';
  emoji: string;
  title: string;
  detail: string;
  playerIds: PlayerId[];
}

export interface NetWorthPoint {
  label: string;
  values: Record<PlayerId, number>;
  final: boolean;
}

export function gameOverReasonText(reason: 'LAST_PLAYER' | 'ROUND_LIMIT'): string {
  return reason === 'ROUND_LIMIT' ? 'Round limit reached' : 'Last solvent player standing';
}

export function gameOverReasonDetail(reason: 'LAST_PLAYER' | 'ROUND_LIMIT'): string {
  return reason === 'ROUND_LIMIT' ? 'Highest net worth wins.' : '';
}

export function winnerTitle(state: GameState, result: GameOverResult, viewerId: PlayerId): string {
  const winners = result.winnerIds
    .map((id) => state.players.find((player) => player.id === id))
    .filter((player): player is NonNullable<typeof player> => Boolean(player));
  if (winners.length === 0) return 'Game over';
  const nameFor = (player: (typeof winners)[number]) =>
    player.id === viewerId && !player.isBot ? 'you' : player.name;
  if (winners.length === 1) {
    return winners[0].id === viewerId && !winners[0].isBot ? 'You win!' : `${winners[0].name} wins!`;
  }
  const names = winners.map(nameFor);
  return `It's a tie between ${names.slice(0, -1).join(', ')}${names.length > 2 ? ',' : ''} and ${names[names.length - 1]}`;
}

export function displayName(state: GameState, id: PlayerId, viewerId: PlayerId): string {
  const player = state.players.find((entry) => entry.id === id);
  if (!player) return 'Player';
  return player.id === viewerId && !player.isBot ? 'You' : player.name;
}

function winnerIds(state: GameState, score: (id: PlayerId) => number): PlayerId[] {
  let best = -Infinity;
  let ids: PlayerId[] = [];
  for (const player of state.players) {
    const value = score(player.id);
    if (value > best) {
      best = value;
      ids = [player.id];
    } else if (value === best) {
      ids.push(player.id);
    }
  }
  return ids;
}

export function computeAwards(state: GameState, standings: readonly Standing[]): ResultAward[] {
  const byId = new Map(standings.map((standing) => [standing.playerId, standing]));
  const netWorthOf = (id: PlayerId) => byId.get(id)?.netWorth ?? netWorth(state, id);
  const statsOf = (id: PlayerId) =>
    state.stats?.players[id] ?? { rentReceived: 0, rentPaid: 0, turnsTaken: 0 };

  const richest = winnerIds(state, netWorthOf);
  const rent = winnerIds(state, (id) => statsOf(id).rentReceived);
  const properties = winnerIds(state, (id) => byId.get(id)?.propertyCount ?? 0);
  const maxRent = Math.max(0, ...rent.map((id) => statsOf(id).rentReceived));
  const maxProperties = Math.max(0, ...properties.map((id) => byId.get(id)?.propertyCount ?? 0));

  const maxNetWorth = Math.max(0, ...richest.map(netWorthOf));
  const awards: ResultAward[] = [];
  if (maxNetWorth > 0) {
    awards.push({
      id: 'richest',
      emoji: '💰',
      title: 'Richest at the end',
      detail: `${formatMoney(maxNetWorth)} net worth`,
      playerIds: richest,
    });
  }
  if (maxRent > 0) {
    awards.push({
      id: 'rent',
      emoji: '🏦',
      title: 'Rent collector',
      detail: `${formatMoney(maxRent)} collected`,
      playerIds: rent,
    });
  }
  if (maxProperties > 0) {
    awards.push({
      id: 'properties',
      emoji: '🏠',
      title: 'Property magnet',
      detail: `${maxProperties} propert${maxProperties === 1 ? 'y' : 'ies'}`,
      playerIds: properties,
    });
  }
  return awards;
}

export function netWorthSeries(state: GameState): NetWorthPoint[] {
  const rounds = (state.stats?.netWorthByRound ?? []).map((entry) => ({
    label: `R${entry.round}`,
    values: entry.values,
    final: false,
  }));
  const finalValues: Record<PlayerId, number> = {};
  for (const player of state.players) finalValues[player.id] = netWorth(state, player.id);
  const last = rounds[rounds.length - 1];
  const matchesFinal =
    last &&
    state.players.every((player) => (last.values[player.id] ?? 0) === finalValues[player.id]);
  if (!matchesFinal) rounds.push({ label: 'Final', values: finalValues, final: true });
  return rounds;
}
