import { describe, expect, it } from 'vitest';
import { BOARD_TILES } from '../data/boardData.ts';
import { tileDisplayName } from '../utils/tileDisplayName.ts';
import { TILE_LABEL_SHORT_MAX_CHARS, tileLabelLines } from './tileLabels.ts';

describe('tileLabelLines', () => {
  it('keeps short names on one line', () => {
    expect(tileLabelLines('GO')).toEqual(['GO']);
    expect(tileLabelLines('Panaji (Goa)')).toEqual(['Panaji', '(Goa)']);
  });

  it('wraps medium names onto two lines', () => {
    expect(tileLabelLines('Community Chest')).toEqual(['Community', 'Chest']);
    expect(tileLabelLines('Electric Company')).toEqual(['Electric', 'Company']);
    expect(tileLabelLines('Income Tax')).toEqual(['Income', 'Tax']);
  });

  it('drops soft hyphens from display names', () => {
    expect(tileLabelLines('Guwa\u00ADhati')).toEqual(['Guwahati']);
    expect(tileLabelLines('Vado\u00ADdara')).toEqual(['Vadodara']);
  });

  it('abbreviated railway display names wrap without shrinking to illegibility', () => {
    expect(tileLabelLines(tileDisplayName(5))).toEqual(['Chennai', 'Central']);
    expect(tileLabelLines(tileDisplayName(15))).toEqual(['Howrah Jn']);
    expect(tileLabelLines(tileDisplayName(25))).toEqual(['Delhi Stn']);
    expect(tileLabelLines(tileDisplayName(35))).toEqual(['CST', 'Mumbai']);
  });

  it('3D labels equal the 2D display name for every tile', () => {
    for (const tile of BOARD_TILES) {
      const display = tileDisplayName(tile.id).replaceAll('\u00AD', '');
      expect(tileLabelLines(tileDisplayName(tile.id)).join(' '), `tile ${tile.id}`).toBe(display);
    }
  });

  it('every board tile fits in at most two reasonably short lines', () => {
    for (const tile of BOARD_TILES) {
      const lines = tileLabelLines(tileDisplayName(tile.id));
      expect(lines.length, tile.name).toBeGreaterThanOrEqual(1);
      expect(lines.length, tile.name).toBeLessThanOrEqual(2);
      for (const line of lines) expect(line.length, `${tile.name} -> ${line}`).toBeLessThanOrEqual(15);
    }
  });

  it('short mode (narrow canvas) wraps sooner but keeps the full name', () => {
    const short = TILE_LABEL_SHORT_MAX_CHARS;
    // 9-char names that fit one line at the default cap wrap in short mode.
    expect(tileLabelLines('Howrah Jn')).toEqual(['Howrah Jn']);
    expect(tileLabelLines('Howrah Jn', short)).toEqual(['Howrah', 'Jn']);
    expect(tileLabelLines('Delhi Stn', short)).toEqual(['Delhi', 'Stn']);
    // Every tile still joins back to the full 2D display name, at most 2 lines.
    for (const tile of BOARD_TILES) {
      const lines = tileLabelLines(tileDisplayName(tile.id), short);
      expect(lines.length, tile.name).toBeLessThanOrEqual(2);
      expect(lines.join(' '), tile.name).toBe(tileDisplayName(tile.id).replaceAll('\u00AD', ''));
    }
  });
});
