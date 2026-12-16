import { describe, expect, it } from 'vitest';
import {
  displaySiteUrl,
  loadStoryboard,
  normalizeSiteUrl,
  validateStoryboard,
} from './lib/storyboard.mjs';

const base = () => ({
  title: 'Desi Dhandha',
  tagline: 'Tagline',
  author: 'Priyam',
  siteUrl: 'https://desi-dhandha.vercel.app',
  fps: 30,
  transitionSec: 0.3,
  captionFadeSec: 0.25,
  formats: {
    wide: {
      id: 'wide',
      label: '16x9',
      width: 1920,
      height: 1080,
      viewportWidth: 1920,
      viewportHeight: 1080,
      deviceScaleFactor: 1,
      fileName: 'demo-16x9.mp4',
    },
    tall: {
      id: 'tall',
      label: '9x16',
      width: 1080,
      height: 1920,
      viewportWidth: 540,
      viewportHeight: 960,
      deviceScaleFactor: 2,
      fileName: 'demo-9x16.mp4',
    },
  },
  scenes: [
    { id: 'a', durationSec: 3, caption: 'One' },
    { id: 'end', durationSec: 2 },
  ],
});

describe('storyboard', () => {
  it('loads the checked-in storyboard with wide and tall formats', () => {
    const sb = loadStoryboard();
    expect(sb.title).toBe('Desi Dhandha');
    expect(sb.formats.wide.width).toBe(1920);
    expect(sb.formats.wide.height).toBe(1080);
    expect(sb.formats.tall.width).toBe(1080);
    expect(sb.formats.tall.height).toBe(1920);
    expect(sb.scenes.at(-1).isEnd).toBe(true);
    expect(sb.scenes.slice(0, -1).every((s) => s.caption)).toBe(true);
    const total = sb.scenes.reduce((n, s) => n + s.durationSec, 0);
    expect(total).toBe(20);
  });

  it('normalizes and validates storyboard input', () => {
    const sb = validateStoryboard(base());
    expect(sb.siteUrl).toBe('https://desi-dhandha.vercel.app');
    expect(sb.scenes[0].isEnd).toBe(false);
    expect(sb.scenes[1].isEnd).toBe(true);
  });

  it('rejects duplicate ids', () => {
    const raw = base();
    raw.scenes[1].id = 'a';
    expect(() => validateStoryboard(raw)).toThrow(/Duplicate scene id/);
  });

  it('requires the end card to be last and captionless', () => {
    const raw = base();
    raw.scenes[1].caption = 'Oops';
    expect(() => validateStoryboard(raw)).toThrow(/must not have a caption/);
    const raw2 = base();
    raw2.scenes[0].caption = '';
    expect(() => validateStoryboard(raw2)).toThrow(/needs a caption/);
  });

  it('rejects odd dimensions and mismatched viewport scaling', () => {
    const raw = base();
    raw.formats.tall.width = 1081;
    expect(() => validateStoryboard(raw)).toThrow(/even/);
    const raw2 = base();
    raw2.formats.tall.viewportWidth = 520;
    expect(() => validateStoryboard(raw2)).toThrow(/viewportWidth/);
  });

  it('rejects scenes shorter than the transition and too-long caption fades', () => {
    const raw = base();
    raw.scenes[0].durationSec = 0.2;
    expect(() => validateStoryboard(raw)).toThrow(/greater than transitionSec/);
    const raw2 = base();
    raw2.captionFadeSec = 2;
    expect(() => validateStoryboard(raw2)).toThrow(/captionFadeSec/);
  });

  it('normalizes site URLs and derives a short display label', () => {
    expect(normalizeSiteUrl('https://desi-dhandha.vercel.app/')).toBe('https://desi-dhandha.vercel.app');
    expect(normalizeSiteUrl('http://localhost:5173/demo?x=1')).toBe('http://localhost:5173/demo?x=1');
    expect(displaySiteUrl('https://desi-dhandha.vercel.app/')).toBe('desi-dhandha.vercel.app');
    expect(displaySiteUrl('https://example.com/play/')).toBe('example.com/play');
    expect(() => normalizeSiteUrl('')).toThrow(/empty/);
    expect(() => normalizeSiteUrl('ftp://example.com')).toThrow(/http/);
    expect(() => normalizeSiteUrl('not a url')).toThrow(/Invalid site URL/);
  });
});
