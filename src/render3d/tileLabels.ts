/**
 * Short texture labels for board tiles. The full tile name is used in cards
 * and lists (boardData); here it is wrapped onto at most two lines (with a
 * few abbreviations for the longest railway names) so the upright 3D label
 * stays large enough to read at small widths.
 */

const SPECIAL_LABELS: Readonly<Record<string, readonly string[]>> = {
  'Chennai Central Railway Station': ['Chennai', 'Central Rly'],
  'Chhatrapati Shivaji Terminus': ['Chhatrapati', 'Shivaji Term.'],
  'Howrah Railway Station': ['Howrah', 'Railway Stn'],
  'Jail / Just Visiting': ['Jail', 'Just Visiting'],
  'New Delhi Railway Station': ['New Delhi', 'Railway Stn'],
};

const MAX_LINE_CHARS = 9;

export function tileLabelLines(name: string): string[] {
  const special = SPECIAL_LABELS[name];
  if (special) return [...special];
  if (name.length <= 9) return [name];

  const words = name.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (current === '') {
      current = word;
    } else if (current.length + 1 + word.length <= MAX_LINE_CHARS) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current !== '') lines.push(current);
  if (lines.length <= 2) return lines;
  return [lines[0], lines.slice(1).join(' ')];
}
