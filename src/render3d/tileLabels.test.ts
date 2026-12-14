import { describe, expect, it } from 'vitest';
import { BOARD_TILES } from '../data/boardData.ts';
import { tileLabelLines } from './tileLabels.ts';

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

  it('abbreviates the longest names instead of shrinking the font to fit', () => {
    expect(tileLabelLines('Chennai Central Railway Station')).toEqual(['Chennai', 'Central Rly']);
    expect(tileLabelLines('Chhatrapati Shivaji Terminus')).toEqual(['Chhatrapati', 'Shivaji Term.']);
    expect(tileLabelLines('New Delhi Railway Station')).toEqual(['New Delhi', 'Railway Stn']);
    expect(tileLabelLines('Howrah Railway Station')).toEqual(['Howrah', 'Railway Stn']);
  });

  it('every board tile fits in at most two reasonably short lines', () => {
    for (const tile of BOARD_TILES) {
      const lines = tileLabelLines(tile.name);
      expect(lines.length, tile.name).toBeGreaterThanOrEqual(1);
      expect(lines.length, tile.name).toBeLessThanOrEqual(2);
      for (const line of lines) expect(line.length, `${tile.name} -> ${line}`).toBeLessThanOrEqual(15);
    }
  });
});
