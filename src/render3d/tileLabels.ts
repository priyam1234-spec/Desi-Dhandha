/**
 * Texture labels for 3D board tiles. Input is the shared display name from
 * tileDisplayName(tileId) — the same string the 2D board shows — so 2D and
 * 3D labels can never disagree. Soft hyphens are dropped (canvas text does
 * not hyphenate) and the name is wrapped onto at most two short lines so the
 * upright 3D label stays large enough to read at small widths.
 *
 * The one exception is TILE_LABEL_SHORT_FORMS below: a few long names that
 * wrapped onto two lines and got squeezed by the fit-to-width font cap use
 * a shorter 3D-only form on a single line. Full names still appear in
 * property cards, tooltips and the feed (everything except this texture).
 */

const MAX_LINE_CHARS = 9;

/** Line-length cap for narrow canvases (<520px, the smallScreen rule): names
 * wrap onto shorter lines so the fitted font can stay larger. Full names are
 * always kept — wrapping only, never truncation. */
export const TILE_LABEL_SHORT_MAX_CHARS = 7;

/**
 * 3D-texture-only short forms, keyed by tile id (never by position). Each
 * fits on one line at the default wrap cap, so the fitted font stays large.
 * Keys are the tiles whose full display names wrapped to two lines
 * (Electric Co. = tile 12 "Electric Co.", Howrah Jn = 15, CST Mumbai = 35,
 * Luxury Tax = 38).
 */
export const TILE_LABEL_SHORT_FORMS: Readonly<Record<number, string>> = {
  12: 'Power Co.',
  15: 'Howrah',
  35: 'CST',
  38: 'Lux. Tax',
};

/** Short 3D form for `tileId`, or null when the full display name is used. */
export function tileLabelShortForm(tileId: number): string | null {
  return TILE_LABEL_SHORT_FORMS[tileId] ?? null;
}

export function tileLabelLines(displayName: string, maxLineChars: number = MAX_LINE_CHARS): string[] {
  const name = displayName.replaceAll('\u00AD', '');
  if (name.length <= maxLineChars) return [name];

  const words = name.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (current === '') {
      current = word;
    } else if (current.length + 1 + word.length <= maxLineChars) {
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
