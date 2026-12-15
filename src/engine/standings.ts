import { migrateChaosState } from './chaos.ts';
import { OWNABLE_TILE_IDS, netWorth } from './rent.ts';
import { migrateGameStats } from './stats.ts';
import { migrateHouseRules, sanitizeMutators } from './types.ts';
import type { GameOverReason, GameOverResult, GameState, HouseRules, Phase, PlayerId, Standing } from './types.ts';

function compareStandings(a: Standing, b: Standing): number {
  return b.netWorth - a.netWorth || b.cash - a.cash || b.propertyCount - a.propertyCount;
}

/**
 * Final table ordered by the approved tie-breaks: active players first by net
 * worth, then cash, then property count; eliminated players after them, latest
 * elimination first. Active players tied on all three share a rank.
 */
export function computeStandings(state: GameState): Standing[] {
  const active: Standing[] = [];
  const eliminated: Standing[] = [];
  for (const player of state.players) {
    const standing: Standing = {
      rank: 0,
      playerId: player.id,
      netWorth: netWorth(state, player.id),
      cash: player.cash,
      propertyCount: OWNABLE_TILE_IDS.filter((id) => state.props[id].ownerId === player.id).length,
      buildingCount: OWNABLE_TILE_IDS.reduce((n, id) => {
        const ps = state.props[id];
        return ps.ownerId === player.id ? n + ps.buildings : n;
      }, 0),
      eliminated: player.bankrupt,
    };
    (player.bankrupt ? eliminated : active).push(standing);
  }

  active.sort(compareStandings);
  let previous: Standing | null = null;
  active.forEach((standing, index) => {
    standing.rank =
      previous &&
      standing.netWorth === previous.netWorth &&
      standing.cash === previous.cash &&
      standing.propertyCount === previous.propertyCount
        ? previous.rank
        : index + 1;
    previous = standing;
  });

  const sequence = state.bankruptcyOrder ?? [];
  const seqIndex = new Map(sequence.map((id, index) => [id, index]));
  const seatIndex = new Map(state.players.map((p, index) => [p.id, index]));
  eliminated.sort((a, b) => {
    const ai = seqIndex.get(a.playerId);
    const bi = seqIndex.get(b.playerId);
    if (ai !== undefined && bi !== undefined) return bi - ai;
    if (ai !== undefined) return -1;
    if (bi !== undefined) return 1;
    return (seatIndex.get(b.playerId) ?? 0) - (seatIndex.get(a.playerId) ?? 0);
  });
  eliminated.forEach((standing, index) => {
    standing.rank = active.length + index + 1;
  });

  return [...active, ...eliminated];
}

export function computeGameOverResult(state: GameState, reason: GameOverReason): GameOverResult {
  const standings = computeStandings(state);
  const activeWinners = standings.filter((s) => !s.eliminated && s.rank === 1).map((s) => s.playerId);
  const active = state.players.filter((p) => !p.bankrupt).map((p) => p.id);
  // A sole survivor wins regardless of net worth; otherwise the top rank wins.
  const winnerIds = reason === 'LAST_PLAYER' && active.length === 1 ? active : activeWinners;
  return {
    winnerId: winnerIds.length === 1 ? winnerIds[0] : null,
    winnerIds,
    reason,
    standings,
  };
}

/** Fill fields added after a state/event was serialized (old saved states, fixtures, old servers). */
export function migrateGameState(state: GameState): GameState {
  const raw = state as GameState & {
    round?: unknown;
    bankruptcyOrder?: unknown;
    houseRules?: Partial<HouseRules> & { chaosEvents?: unknown };
    stats?: unknown;
    chaos?: unknown;
    freeParkingPot?: unknown;
    hotPropertyTileId?: unknown;
  };
  const needsRound = typeof raw.round !== 'number';
  const needsOrder = !Array.isArray(raw.bankruptcyOrder);
  const rules = raw.houseRules;
  const rulesWithoutChaos = !rules || (rules.chaosLevel === undefined && rules.chaosEvents === undefined);
  const mutatorsRaw = rules?.mutators as unknown;
  const mutatorsClean =
    Array.isArray(mutatorsRaw) &&
    mutatorsRaw.length === sanitizeMutators(mutatorsRaw).length &&
    mutatorsRaw.every((id, i) => sanitizeMutators(mutatorsRaw)[i] === id);
  const needsRules =
    !rules ||
    rules.gameMode === undefined ||
    rules.roundLimit === undefined ||
    rulesWithoutChaos ||
    !mutatorsClean ||
    (rules.gameMode === 'quick' && (rules.requireFullSetForBuilding !== false || rules.evenBuilding !== false));
  const needsPot = typeof raw.freeParkingPot !== 'number' || !Number.isFinite(raw.freeParkingPot) || raw.freeParkingPot < 0;
  const needsHot =
    raw.hotPropertyTileId !== null &&
    !(typeof raw.hotPropertyTileId === 'number' && state.props[raw.hotPropertyTileId] !== undefined);
  const chaosMigration = migrateChaosState(raw.chaos);
  const needsChaos = chaosMigration.changed;
  const stats = raw.stats as { players?: unknown; netWorthByRound?: unknown } | undefined;
  const needsStats =
    !stats ||
    typeof stats !== 'object' ||
    !stats.players ||
    typeof stats.players !== 'object' ||
    !Array.isArray(stats.netWorthByRound) ||
    state.players.some((p) => !(p.id in (stats.players as Record<string, unknown>)));
  const phase = state.phase as Phase & Partial<GameOverResult>;
  const needsOver =
    phase.kind === 'GAME_OVER' &&
    (phase.reason === undefined ||
      !Array.isArray(phase.winnerIds) ||
      !Array.isArray(phase.standings) ||
      !('winnerId' in phase));
  if (!needsRound && !needsOrder && !needsRules && !needsOver && !needsStats && !needsChaos && !needsPot && !needsHot)
    return state;

  const migratedRules = migrateHouseRules(rules);
  if (rulesWithoutChaos) migratedRules.chaosLevel = 'off';
  const next: GameState = {
    ...state,
    houseRules: migratedRules,
    round: needsRound ? 1 : (raw.round as number),
    bankruptcyOrder: needsOrder
      ? state.players.filter((p) => p.bankrupt).map((p) => p.id)
      : (raw.bankruptcyOrder as PlayerId[]),
    stats: needsStats ? migrateGameStats(stats, state.players.map((p) => p.id)) : state.stats,
    chaos: needsChaos ? chaosMigration.state : state.chaos,
    freeParkingPot: needsPot ? 0 : (raw.freeParkingPot as number),
    hotPropertyTileId: needsHot ? null : (raw.hotPropertyTileId as number | null),
    phase: state.phase,
  };
  if (needsOver) {
    const reason: GameOverReason = phase.reason === 'ROUND_LIMIT' ? 'ROUND_LIMIT' : 'LAST_PLAYER';
    const result = computeGameOverResult(next, reason);
    const legacyWinner = phase.winnerId as PlayerId | null | undefined;
    const winnerIds = legacyWinner ? [legacyWinner] : result.winnerIds;
    next.phase = {
      kind: 'GAME_OVER',
      winnerId: winnerIds.length === 1 ? winnerIds[0] : null,
      winnerIds,
      reason,
      standings: result.standings,
    };
  }
  return next;
}
