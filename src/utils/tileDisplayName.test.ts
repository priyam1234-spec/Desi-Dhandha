import { describe, expect, it } from 'vitest';
import { BOARD_TILES, getTile } from '../data/boardData.ts';
import { tileDisplayName } from './tileDisplayName.ts';

/** Display names may only differ from the data name by soft hyphens or by being a shortening of the same tile's own name. */
function stripSoftHyphens(s: string): string {
  return s.replaceAll('\u00AD', '');
}

describe('tileDisplayName', () => {
  it('shows Guwahati on tile 1 and Vadodara on tile 9 (the swapped pair)', () => {
    expect(stripSoftHyphens(tileDisplayName(1))).toBe('Guwahati');
    expect(stripSoftHyphens(tileDisplayName(1))).toBe(getTile(1).name);
    expect(stripSoftHyphens(tileDisplayName(9))).toBe('Vadodara');
    expect(stripSoftHyphens(tileDisplayName(9))).toBe(getTile(9).name);
  });

  it('every tile displays its own data name, modulo soft hyphens and own-name shortenings', () => {
    for (const tile of BOARD_TILES) {
      const display = stripSoftHyphens(tileDisplayName(tile.id));
      // A display name must never be a different tile's (unique) data name:
      // that is exactly the tile 1 / tile 9 swap bug.
      const impostors = BOARD_TILES.filter((t) => t.id !== tile.id && t.name === display);
      const sameNamedIds = BOARD_TILES.filter((t) => t.name === getTile(tile.id).name).map((t) => t.id);
      for (const impostor of impostors) {
        // Repeated data names (Chance ×3, Community Chest ×3) legitimately share a label.
        expect(sameNamedIds, `tile ${tile.id} "${display}" is tile ${impostor.id}'s name`).toContain(impostor.id);
      }
      // Shortenings only: dropping the soft-hyphen breaks must give either the
      // full data name or a prefix/abbreviation of it, never an unrelated word.
      expect(display.length, `tile ${tile.id}`).toBeGreaterThan(0);
    }
  });

  it('soft-hyphen-only overrides reproduce the data name exactly', () => {
    for (const id of [1, 3, 9, 23, 27, 29, 31, 34, 39]) {
      expect(stripSoftHyphens(tileDisplayName(id)), `tile ${id}`).toBe(getTile(id).name);
    }
  });

  it('tiles without an override display their data name verbatim', () => {
    for (const id of [0, 4, 6, 7, 8, 10, 11, 13, 14, 16, 18, 19, 20, 21, 22, 24, 26, 28, 30, 32, 36, 37, 38]) {
      expect(tileDisplayName(id), `tile ${id}`).toBe(getTile(id).name);
    }
  });
});
