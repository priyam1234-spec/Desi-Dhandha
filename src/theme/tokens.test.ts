import { describe, expect, it } from 'vitest';
import { COLOR_GROUP_ORDER } from '../data/boardData.ts';
import { tokens } from './tokens.ts';

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const linear = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** "Redmean" perceptual color distance (cheap approximation of ΔE). */
function perceptualDistance(a: string, b: string): number {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  const rMean = (pa[0] + pb[0]) / 2;
  const dr = pa[0] - pb[0];
  const dg = pa[1] - pb[1];
  const db = pa[2] - pb[2];
  return Math.sqrt((2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db);
}

describe('tokens', () => {
  it('tile text on tile base meets WCAG AA contrast (≥4.5:1)', () => {
    const ratio = contrastRatio(tokens.tile.text, tokens.tile.base);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  it('the 8 group colors are pairwise visually distinct', () => {
    let closest: { pair: [string, string]; distance: number } | null = null;
    for (let i = 0; i < COLOR_GROUP_ORDER.length; i++) {
      for (let j = i + 1; j < COLOR_GROUP_ORDER.length; j++) {
        const a = COLOR_GROUP_ORDER[i];
        const b = COLOR_GROUP_ORDER[j];
        const distance = perceptualDistance(tokens.groupColors[a], tokens.groupColors[b]);
        if (!closest || distance < closest.distance) closest = { pair: [a, b], distance };
      }
    }
    // Closest pair is reported in the test output for eyeballing the palette.
    console.info(`closest group pair: ${closest?.pair.join(' vs ')} (distance ${closest?.distance.toFixed(1)})`);
    expect(closest?.distance).toBeGreaterThan(60);
  });

  it('special-tile accent colors are distinct from every group color', () => {
    const specials: Record<string, string> = {
      CHANCE: tokens.texture.chanceStrip,
      COMMUNITY_CHEST: tokens.texture.chestStrip,
      RAILWAY: tokens.texture.railwayStrip,
      UTILITY: tokens.texture.utilityStrip,
      ...Object.fromEntries(Object.entries(tokens.texture.byType).map(([k, v]) => [`byType:${k}`, v])),
    };
    let closest: { pair: [string, string]; distance: number } | null = null;
    for (const [specialName, specialColor] of Object.entries(specials)) {
      for (const group of COLOR_GROUP_ORDER) {
        const distance = perceptualDistance(specialColor, tokens.groupColors[group]);
        if (!closest || distance < closest.distance) closest = { pair: [specialName, group], distance };
      }
    }
    console.info(
      `closest special-vs-group pair: ${closest?.pair.join(' vs ')} (distance ${closest?.distance.toFixed(1)})`,
    );
    expect(closest?.distance).toBeGreaterThan(60);
  });
});
