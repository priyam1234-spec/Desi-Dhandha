import { tokens } from '../theme/tokens.ts';

/**
 * User-facing names for the server's SEAT_COLORS palette (server/index.ts,
 * mirrored in tokens.playerColors). These names are only for display
 * (labels, tooltips, aria-labels) so a raw hex code is never shown to users.
 */
const PLAYER_COLOR_NAMES = ['gold', 'green', 'sky blue', 'pink', 'orange', 'purple', 'teal', 'red'];

export const COLOR_NAMES: Record<string, string> = Object.fromEntries(
  tokens.playerColors.map((hex, i) => [hex, PLAYER_COLOR_NAMES[i]]),
);

/** Display name for a palette hex; "Custom" for anything unknown (never leaks the hex). */
export function colorName(hex: string | null | undefined): string {
  if (!hex) return 'Custom';
  return COLOR_NAMES[hex.toLowerCase()] ?? 'Custom';
}
