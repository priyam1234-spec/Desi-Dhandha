/**
 * User-facing names for the server's SEAT_COLORS palette (server/index.ts).
 * The hex values stay in the palette; these names are only for display
 * (labels, tooltips, aria-labels) so a raw hex code is never shown to users.
 */
export const COLOR_NAMES: Record<string, string> = {
  '#f2c14e': 'gold',
  '#4ade80': 'green',
  '#60a5fa': 'sky blue',
  '#f472b6': 'pink',
  '#fb923c': 'orange',
  '#a78bfa': 'purple',
  '#2dd4bf': 'teal',
  '#f87171': 'red',
};

/** Display name for a palette hex; "Custom" for anything unknown (never leaks the hex). */
export function colorName(hex: string | null | undefined): string {
  if (!hex) return 'Custom';
  return COLOR_NAMES[hex.toLowerCase()] ?? 'Custom';
}
