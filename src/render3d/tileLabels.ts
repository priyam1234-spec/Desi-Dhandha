/**
 * Texture labels for 3D board tiles. Input is the shared display name from
 * tileDisplayName(tileId) — the same string the 2D board shows — so 2D and
 * 3D labels can never disagree. Soft hyphens are dropped (canvas text does
 * not hyphenate) and the name is wrapped onto at most two short lines so the
 * upright 3D label stays large enough to read at small widths.
 */

const MAX_LINE_CHARS = 9;

export function tileLabelLines(displayName: string): string[] {
  const name = displayName.replaceAll('\u00AD', '');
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
