import type { ColorGroup } from '../data/boardData.ts';

/**
 * Single source of truth for design tokens: colors, spacing, radii, fonts.
 * CSS custom properties are set from these values once at app startup
 * (applyTokens, called in main.tsx before React renders); index.css keeps a
 * static fallback of the key variables. 2D components use the CSS variables
 * (directly or via Tailwind), 3D code imports the same constants.
 * Engine code must never import from here — boardData keeps only IDs/names.
 */
export const tokens = {
  colors: {
    gold: '#f2c14e',
    goldTrim: '#d9a93a',
    saffron: '#f4b400',
    marigold: '#e6a400',
    teal: '#14b8a6',
    magenta: '#e84393',
    vermilion: '#c9452c',
    cream: '#f7edd8',
    ink: '#f5f1e6',
    inkDim: 'rgba(245, 241, 230, 0.72)',
    inkMuted: 'rgba(245, 241, 230, 0.56)',
    felt: '#17171b',
    feltDark: '#08080a',
    muted: '#6b7280',
    dangerLight: '#ff9b9b',
    swatchRailway: '#9ca3af',
    swatchUtility: '#f59e0b',
    btnPrimaryText: '#1a1200',
    navy: {
      900: '#000000',
      800: '#0a0a0c',
      700: '#101013',
      600: '#17171b',
      500: '#202026',
    },
  },
  /** Property-group palette, keyed by the group ids in boardData. */
  groupColors: {
    BROWN: '#8c4a2f',
    LIGHT_BLUE: '#3fb8c9',
    PINK: '#d6336c',
    ORANGE: '#f28c28',
    RED: '#c8281e',
    YELLOW: '#f2b705',
    GREEN: '#1f9d63',
    DARK_BLUE: '#2b3a8f',
  } satisfies Record<ColorGroup, string>,
  /** 1–2 character markers drawn inside color bands (color-blind aid). */
  groupMarkers: {
    BROWN: 'Br',
    LIGHT_BLUE: 'LB',
    PINK: 'Pk',
    ORANGE: 'Or',
    RED: 'Rd',
    YELLOW: 'Ye',
    GREEN: 'Gr',
    DARK_BLUE: 'DB',
  } satisfies Record<ColorGroup, string>,
  /** Server seat palette (server/index.ts SEAT_COLORS) — same order/values. */
  playerColors: ['#f2c14e', '#4ade80', '#60a5fa', '#f472b6', '#fb923c', '#a78bfa', '#2dd4bf', '#f87171'],
  tile: {
    base: '#0e0e11',
    text: '#f5f1e6',
    textLight: '#f5f1e6',
    buildingStrip: 'rgba(245, 241, 230, 0.07)',
  },
  /** Colors used by the 3D board texture and meshes (Board3D.tsx). */
  texture: {
    byType: {
      PROPERTY: '#0e0e11',
      RAILWAY: '#0e0e11',
      UTILITY: '#0e0e11',
      TAX: '#0e0e11',
      CHANCE: '#0e0e11',
      COMMUNITY_CHEST: '#0e0e11',
      GO: '#0e0e11',
      JAIL: '#0e0e11',
      FREE_PARKING: '#0e0e11',
      GO_TO_JAIL: '#0e0e11',
    },
    railwayStrip: '#9ca3af',
    utilityStrip: '#3b82a0',
    chanceStrip: '#7c3aed',
    chestStrip: '#8f1d2c',
    canvas: '#101018',
    felt: '#2b1430',
    slab: '#2b2119',
    house: '#fff8ea',
    houseOutline: '#2a2118',
    hotel: '#e9b949',
    mortgagedDim: 'rgba(45, 45, 45, 0.42)',
    mortgagedBadge: '#8f2d26',
    mortgagedBadgeStroke: 'rgba(255, 245, 245, 0.8)',
    mortgagedBadgeText: '#fff5f5',
    ownerChipStroke: 'rgba(0, 0, 0, 0.55)',
    ownerChipText: '#16130f',
    outline: 'rgba(20, 16, 10, 0.5)',
  },
  gradients: {
    panel: 'linear-gradient(160deg, rgba(28, 28, 33, 0.7), rgba(8, 8, 10, 0.85))',
    primary: 'linear-gradient(180deg, #f7d06b, #f2c14e 55%, #e0a729)',
    primaryHover: 'linear-gradient(180deg, #ffe08a, #f6cc60 55%, #e6b233)',
    danger: 'linear-gradient(180deg, rgba(220, 38, 38, 0.9), rgba(153, 27, 27, 0.92))',
    dangerHover: 'linear-gradient(180deg, rgba(239, 68, 68, 0.95), rgba(185, 28, 28, 0.95))',
  },
  spacing: { xs: '4px', sm: '8px', md: '12px', lg: '16px', xl: '24px' },
  radii: { card: '1rem', chip: '999px', tile: '5px' },
  fonts: {
    display: '"Baloo 2", system-ui, sans-serif',
    signboard: '"Yatra One", "Baloo 2", system-ui, sans-serif',
  },
} as const;

export type Tokens = typeof tokens;

export const groupColors: Record<ColorGroup, string> = tokens.groupColors;
export const groupMarkers: Record<ColorGroup, string> = tokens.groupMarkers;

/** Hex (#rrggbb) + alpha → rgba() string; non-hex values pass through. */
export function withAlpha(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

const CSS_VARS: Record<string, string> = {
  '--gold': tokens.colors.gold,
  '--gold-trim': tokens.colors.goldTrim,
  '--saffron': tokens.colors.saffron,
  '--marigold': tokens.colors.marigold,
  '--teal': tokens.colors.teal,
  '--magenta': tokens.colors.magenta,
  '--vermilion': tokens.colors.vermilion,
  '--cream': tokens.colors.cream,
  '--ink': tokens.colors.ink,
  '--ink-dim': tokens.colors.inkDim,
  '--ink-muted': tokens.colors.inkMuted,
  '--felt': tokens.colors.felt,
  '--felt-dark': tokens.colors.feltDark,
  '--muted': tokens.colors.muted,
  '--navy-900': tokens.colors.navy[900],
  '--navy-800': tokens.colors.navy[800],
  '--navy-700': tokens.colors.navy[700],
  '--navy-600': tokens.colors.navy[600],
  '--navy-500': tokens.colors.navy[500],
  '--tile-base': tokens.tile.base,
  '--tile-text': tokens.tile.text,
  '--danger-light': tokens.colors.dangerLight,
  '--btn-primary-text': tokens.colors.btnPrimaryText,
  '--gradient-panel': tokens.gradients.panel,
  '--gradient-primary': tokens.gradients.primary,
  '--gradient-primary-hover': tokens.gradients.primaryHover,
  '--gradient-danger': tokens.gradients.danger,
  '--gradient-danger-hover': tokens.gradients.dangerHover,
  '--spacing-xs': tokens.spacing.xs,
  '--spacing-sm': tokens.spacing.sm,
  '--spacing-md': tokens.spacing.md,
  '--spacing-lg': tokens.spacing.lg,
  '--spacing-xl': tokens.spacing.xl,
  '--radius-card': tokens.radii.card,
  '--radius-chip': tokens.radii.chip,
  '--font-display': tokens.fonts.display,
  '--font-signboard': tokens.fonts.signboard,
  ...Object.fromEntries(
    Object.entries(tokens.groupColors).map(([key, value]) => [`--group-${key.toLowerCase()}`, value]),
  ),
  ...Object.fromEntries(tokens.playerColors.map((value, i) => [`--player-${i + 1}`, value])),
};

/** Sets every design token as a CSS custom property on :root. Call before React renders. */
export function applyTokens(root: HTMLElement = document.documentElement): void {
  for (const [name, value] of Object.entries(CSS_VARS)) {
    root.style.setProperty(name, value);
  }
}
