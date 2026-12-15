import { STARTING_CASH } from '../data/boardData.ts';

export type GameMode = 'classic' | 'quick';

/** Round limits a Quick game may end on. Classic uses null (play until one player remains). */
export const ROUND_LIMIT_OPTIONS = [8, 12, 16] as const;
export type RoundLimit = (typeof ROUND_LIMIT_OPTIONS)[number];

export interface GameModePreset {
  /** Derived starting cash; not a stored house rule. */
  startingCash: number;
  roundLimit: RoundLimit | null;
  maxBuildsPerTurn: number | null;
  requireFullSetForBuilding: boolean;
  evenBuilding: boolean;
}

/** Single source of the preset values used by both the lobbies and createGame. */
export const GAME_MODE_PRESETS: Record<GameMode, GameModePreset> = {
  classic: {
    startingCash: STARTING_CASH,
    roundLimit: null,
    maxBuildsPerTurn: 1,
    requireFullSetForBuilding: true,
    evenBuilding: true,
  },
  quick: {
    startingCash: 2000,
    roundLimit: 12,
    maxBuildsPerTurn: 2,
    requireFullSetForBuilding: false,
    evenBuilding: false,
  },
};

export function isGameMode(value: unknown): value is GameMode {
  return value === 'classic' || value === 'quick';
}

export function isRoundLimit(value: unknown): value is RoundLimit {
  return typeof value === 'number' && (ROUND_LIMIT_OPTIONS as readonly number[]).includes(value);
}

/** Starting cash comes from the mode preset, never from a client-supplied rule. */
export function startingCashFor(gameMode: GameMode): number {
  return GAME_MODE_PRESETS[gameMode].startingCash;
}
