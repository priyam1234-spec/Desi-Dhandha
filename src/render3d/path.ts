/**
 * Pure tile-path helper for token animation. Returns the ordered tile indices
 * a token should walk through to get from one tile to another, wrapping past
 * Go in the direction of travel. The start tile is excluded and the
 * destination is the last entry, so `getPath(a, b).length` is the step count.
 * `from === to` means no movement (an empty path), never a full lap — callers
 * that need a full lap must pass through intermediate destinations.
 */

export type MoveDirection = 'forward' | 'backward';

const BOARD_SIZE = 40;

function assertTile(index: number): void {
  if (!Number.isInteger(index) || index < 0 || index >= BOARD_SIZE) {
    throw new RangeError(`Tile index out of range: ${index}`);
  }
}

export function getPath(from: number, to: number, direction: MoveDirection = 'forward'): number[] {
  assertTile(from);
  assertTile(to);
  if (from === to) return [];

  const steps = direction === 'forward' ? (to - from + BOARD_SIZE) % BOARD_SIZE : (from - to + BOARD_SIZE) % BOARD_SIZE;
  const path: number[] = [];
  for (let i = 1; i <= steps; i++) {
    path.push(direction === 'forward' ? (from + i) % BOARD_SIZE : (from - i + BOARD_SIZE) % BOARD_SIZE);
  }
  return path;
}
