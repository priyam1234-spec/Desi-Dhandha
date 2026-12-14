import { getTile } from '../data/boardData.ts';

/**
 * The one display name used for a tile in BOTH the 2D board (Tile.tsx) and
 * the 3D board texture (Board3D via tileLabels). Keyed by tile id and always
 * checked against getTile(id) — never by array position — so a label can
 * never drift onto the wrong tile. Board data itself is untouched.
 *
 * \u00AD is a soft hyphen: invisible unless the name has to wrap there.
 * Overrides whose text differs from getTile(id).name are only shortenings
 * of that tile's own name (see tileDisplayName.test.ts).
 */
const DISPLAY_NAME_OVERRIDES: Readonly<Record<number, string>> = {
  1: 'Guwa\u00ADhati',
  9: 'Vado\u00ADdara',
  2: 'Comm. Chest',
  17: 'Comm. Chest',
  33: 'Comm. Chest',
  3: 'Bhubanesh\u00ADwar',
  23: 'Chandi\u00ADgarh',
  27: 'Hyder\u00ADabad',
  29: 'Ahmeda\u00ADbad',
  34: 'Benga\u00ADluru',
  5: 'Chennai Central',
  15: 'Howrah Jn',
  25: 'Delhi Stn',
  35: 'CST Mumbai',
  12: 'Electric Co.',
  31: 'Kol\u00ADkata',
  39: 'Mum\u00ADbai',
};

export function tileDisplayName(tileId: number): string {
  return DISPLAY_NAME_OVERRIDES[tileId] ?? getTile(tileId).name;
}
