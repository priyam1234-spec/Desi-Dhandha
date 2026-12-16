import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { DEMO_DIR, REPO_ROOT, displaySiteUrl, loadStoryboard, normalizeSiteUrl, DEFAULT_OUT_DIR } from './lib/storyboard.mjs';
import { buildTimeline } from './lib/timeline.mjs';
import { findFfmpeg, buildRenderArgs, runFfmpeg } from './lib/ffmpeg.mjs';
import { formatMp4Summary, parseMp4, verifyMp4 } from './lib/mp4.mjs';
import { findChrome, isMain, parseCli } from './lib/runtime.mjs';

const HELP = `Usage: node scripts/demo/render.mjs [options]

Renders captioned MP4s from clips recorded by record.mjs (run npm run demo:record first).

Options:
  --format <wide|tall|both>  Which format(s) to render (default: both)
  --url <url>                Site URL shown on the end card (default: SITE_URL or storyboard siteUrl)
  --out <dir>                Output directory (default: demo-out)
  --music <file>             Optional audio file, trimmed and faded to the video length
  --ffmpeg <path>            ffmpeg binary (default: FFMPEG_PATH or PATH)
  --chrome <path>            Chrome binary for rendering caption/end-card PNGs (default: CHROME_BIN or auto-detect)
  --storyboard <file>        Storyboard JSON (default: scripts/demo/storyboard.json)
  --help                     Show this help
`;

function resolveFormats(storyboard, value) {
  const v = String(value ?? 'both').toLowerCase();
  if (v === 'both') return [storyboard.formats.wide, storyboard.formats.tall];
  if (v === 'wide' || v === 'tall') return [storyboard.formats[v]];
  if (v === '16x9') return [storyboard.formats.wide];
  if (v === '9x16') return [storyboard.formats.tall];
  throw new Error(`Unknown --format value: ${value} (use wide, tall or both)`);
}

function cardsUrl(params) {
  const url = new URL(pathToFileURL(join(DEMO_DIR, 'cards.html')).href);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  }
  return url.href;
}

async function openCard(page, params) {
  await page.goto(cardsUrl(params), { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 15000 });
}

async function takeShot(page, params, filePath, { omitBackground = false } = {}) {
  await openCard(page, params);
  await page.screenshot({ path: filePath, type: 'png', omitBackground });
}

async function renderCards({ chromePath, storyboard, timeline, siteUrl, formats, outDir, log }) {
  const browser = await chromium.launch({
    executablePath: chromePath,
    headless: true,
    args: ['--force-device-scale-factor=1', '--hide-scrollbars', '--force-color-profile=srgb', '--font-render-hinting=none'],
  });
  try {
    const common = {
      title: storyboard.title,
      tagline: storyboard.tagline,
      made: `Made by ${storyboard.author}`,
      url: displaySiteUrl(siteUrl),
    };
    for (const format of formats) {
      const overlaysDir = join(outDir, 'overlays', format.id);
      mkdirSync(overlaysDir, { recursive: true });
      const context = await browser.newContext({
        viewport: { width: format.width, height: format.height },
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();
      for (const [k, cap] of timeline.captions.entries()) {
        const file = join(overlaysDir, `caption-${k}-${cap.sceneId}.png`);
        await takeShot(page, { mode: 'caption', format: format.id, text: cap.text, ...common }, file, { omitBackground: true });
      }
      const endFile = join(overlaysDir, 'end.png');
      await takeShot(page, { mode: 'end', format: format.id, ...common }, endFile);
      await context.close();
      log(`  ${format.label} cards: ${timeline.captions.length} captions + end card`);
    }

    // Poster is always the wide end card, even if only tall is being rendered.
    const posterPath = join(outDir, 'demo-poster.png');
    const wide = storyboard.formats.wide;
    const posterContext = await browser.newContext({
      viewport: { width: wide.width, height: wide.height },
      deviceScaleFactor: 1,
    });
    const posterPage = await posterContext.newPage();
    await takeShot(posterPage, { mode: 'end', format: wide.id, ...common }, posterPath);
    await posterContext.close();
    return posterPath;
  } finally {
    await browser.close().catch(() => {});
  }
}

function clipPathFor(outDir, formatId, sceneId) {
  return join(outDir, 'clips', formatId, `${sceneId}.mp4`);
}

export async function runRender(opts) {
  const log = opts.log ?? ((line) => console.log(line));
  const storyboard = loadStoryboard(opts.storyboard);
  const timeline = buildTimeline(storyboard);
  const formats = resolveFormats(storyboard, opts.format);
  const siteUrl = normalizeSiteUrl(opts.url ?? process.env.SITE_URL ?? storyboard.siteUrl);
  const outDir = opts.out ? resolve(opts.out) : DEFAULT_OUT_DIR;
  mkdirSync(outDir, { recursive: true });

  const missing = [];
  for (const format of formats) {
    for (const item of timeline.items.filter((i) => !i.isEnd)) {
      const p = clipPathFor(outDir, format.id, item.id);
      if (!existsSync(p)) missing.push(relative(REPO_ROOT, p));
    }
  }
  if (missing.length) {
    throw new Error(
      `Missing recorded clips: ${missing.join(', ')}. Run \`npm run demo:record${opts.format ? ` -- --format ${opts.format}` : ''}\` first, or run \`npm run demo\`.`,
    );
  }
  if (opts.music && !existsSync(opts.music)) throw new Error(`Music file not found: ${opts.music}`);

  const ffmpegPath = findFfmpeg({ explicit: opts.ffmpeg });
  const chromePath = findChrome(opts.chrome);
  log(`ffmpeg: ${ffmpegPath}`);
  log(`site URL on end card: ${siteUrl}`);

  const posterPath = await renderCards({ chromePath, storyboard, timeline, siteUrl, formats, outDir, log });
  log(`poster: ${relative(REPO_ROOT, posterPath)}`);

  const results = [];
  for (const format of formats) {
    const clips = timeline.items.filter((i) => !i.isEnd).map((item) => clipPathFor(outDir, format.id, item.id));
    const overlaysDir = join(outDir, 'overlays', format.id);
    const captionPngs = timeline.captions.map((cap, k) => join(overlaysDir, `caption-${k}-${cap.sceneId}.png`));
    const endCardPath = join(overlaysDir, 'end.png');
    const outPath = join(outDir, format.fileName);
    const args = buildRenderArgs({
      format,
      timeline,
      clips,
      captionPngs,
      endCardPath,
      musicPath: opts.music ?? null,
      outPath,
    });
    log(`rendering ${format.label} -> ${relative(REPO_ROOT, outPath)} (${timeline.totalSec}s${opts.music ? ', with music' : ', silent'})...`);
    const start = Date.now();
    runFfmpeg(ffmpegPath, args);
    const elapsed = ((Date.now() - start) / 1000).toFixed(1);
    const info = parseMp4(readFileSync(outPath));
    info.bytes = statSync(outPath).size;
    verifyMp4(info, format, timeline, { expectAudio: Boolean(opts.music) });
    log(`  ok ${format.fileName}: ${formatMp4Summary(info)} (rendered in ${elapsed}s)`);
    results.push({ format: format.id, fileName: format.fileName, path: outPath, ...info });
  }
  return { results, posterPath, outDir, siteUrl };
}

async function main() {
  const opts = parseCli(process.argv.slice(2), { booleans: ['help'] });
  if (opts.help) {
    console.log(HELP);
    return;
  }
  const outDir = opts.out ? resolve(opts.out) : DEFAULT_OUT_DIR;
  await runRender({ ...opts, out: outDir });
}

if (isMain(import.meta.url)) {
  main().catch((err) => {
    console.error(`\nRender failed: ${err instanceof Error ? err.message : err}`);
    process.exitCode = 1;
  });
}
