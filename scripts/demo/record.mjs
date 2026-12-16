import { spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import {
  DEFAULT_OUT_DIR,
  REPO_ROOT,
  loadStoryboard,
} from './lib/storyboard.mjs';
import { buildTimeline, describeTimeline } from './lib/timeline.mjs';
import { findFfmpeg } from './lib/ffmpeg.mjs';
import { captureAndEncode, force3dPreferenceSource, seededRandomSource } from './lib/capture.mjs';
import { findChrome, isMain, parseCli, sleep } from './lib/runtime.mjs';

const HELP = `Usage: node scripts/demo/record.mjs [options]

Starts the Vite dev app (and game server for the online scene), drives a real
Chrome window via Playwright, captures CDP screencast clips and encodes them to
demo-out/clips/<format>/<scene>.mp4. Run render.mjs after (or just npm run demo).

Options:
  --format <wide|tall|both>   Which format(s) to record (default: both)
  --scenes <a,b,...>          Only record these scenes (default: all gameplay scenes)
  --out <dir>                 Output directory (default: demo-out)
  --seed <n>                  Seeded Math.random seed for deterministic local games (default: 20)
  --ffmpeg <path>             ffmpeg binary (default: FFMPEG_PATH or PATH)
  --chrome <path>             Chrome binary (default: CHROME_BIN or auto-detect)
  --keep-frames               Keep extracted JPEG frames under demo-out/tmp
  --storyboard <file>         Storyboard JSON (default: scripts/demo/storyboard.json)
  --help                      Show this help
`;

const VITE_PORT = 5173;
const SERVER_PORT = 3001;
const BASE_URL = `http://localhost:${VITE_PORT}`;
const FPS = 30;

function resolveFormats(storyboard, value) {
  const v = String(value ?? 'both').toLowerCase();
  if (v === 'both') return [storyboard.formats.wide, storyboard.formats.tall];
  if (v === 'wide' || v === '16x9') return [storyboard.formats.wide];
  if (v === 'tall' || v === '9x16') return [storyboard.formats.tall];
  throw new Error(`Unknown --format value: ${value} (use wide, tall or both)`);
}

function startProcess(label, args, env, logs) {
  const child = spawn(process.execPath, args, {
    cwd: REPO_ROOT,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const push = (chunk) => {
    const text = chunk.toString();
    for (const line of text.split(/\r?\n/)) {
      if (line.trim()) logs.push(`[${label}] ${line.trim()}`);
    }
    if (logs.length > 200) logs.splice(0, logs.length - 200);
  };
  child.stdout?.on('data', push);
  child.stderr?.on('data', push);
  child.on('error', (err) => logs.push(`[${label}] spawn error: ${err.message}`));
  return child;
}

async function waitForHttp(url, { child, label, logs, timeoutMs = 45000 }) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child && child.exitCode !== null) {
      throw new Error(`${label} exited early (code ${child.exitCode}).\n${logs.slice(-15).join('\n')}`);
    }
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // keep polling
    }
    await sleep(200);
  }
  throw new Error(`${label} did not become ready at ${url}.\n${logs.slice(-15).join('\n')}`);
}

async function stopProcess(child) {
  if (!child || child.exitCode !== null) return;
  const exited = new Promise((res) => child.once('exit', res));
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  } else {
    child.kill('SIGTERM');
  }
  await Promise.race([exited, sleep(5000)]);
  if (child.exitCode === null) {
    try {
      child.kill('SIGKILL');
    } catch {
      // already gone
    }
  }
}

async function launchBrowser(chromePath, format) {
  return chromium.launch({
    executablePath: chromePath,
    headless: false,
    args: [
      '--headless=new',
      `--force-device-scale-factor=${format.deviceScaleFactor}`,
      '--use-angle=d3d11',
      '--ignore-gpu-blocklist',
      '--hide-scrollbars',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--autoplay-policy=no-user-gesture-required',
      '--mute-audio',
      '--force-color-profile=srgb',
    ],
  });
}

async function newContext(browser, format, { seed = 20, pref3d = false } = {}) {
  const context = await browser.newContext({
    viewport: { width: format.viewportWidth, height: format.viewportHeight },
    deviceScaleFactor: format.deviceScaleFactor,
    permissions: ['clipboard-read', 'clipboard-write'],
    locale: 'en-IN',
  });
  const scripts = [seededRandomSource(seed)];
  if (pref3d) scripts.push(force3dPreferenceSource());
  await context.addInitScript(scripts.join('\n'));
  return context;
}

async function waitFor3D(page, timeout = 25000) {
  await page.waitForSelector('.game-board-box canvas', { timeout });
  await page.waitForFunction(
    () => {
      const canvas = document.querySelector('.game-board-box canvas');
      return !!canvas && canvas.width > 0 && canvas.height > 0 && !!window.__board3dGl;
    },
    null,
    { timeout },
  );
}

async function waitForLocalBoard(page) {
  await page.waitForSelector('button[aria-label="Switch to 3D board"], button[aria-label="Switch to 2D board"]', {
    timeout: 20000,
  });
}

async function clickEnabled(page, hasTextRe) {
  const loc = page.locator('button').filter({ hasText: hasTextRe }).filter({ visible: true });
  const n = await loc.count();
  for (let i = 0; i < n; i++) {
    const b = loc.nth(i);
    if (await b.isEnabled()) {
      await b.click();
      return true;
    }
  }
  return false;
}

async function clickEnabledLocator(locator) {
  const n = await locator.count();
  for (let i = 0; i < n; i++) {
    const item = locator.nth(i);
    if (await item.isVisible()) {
      if (await item.isEnabled()) {
        await item.click();
        return true;
      }
    }
  }
  return false;
}

function readGameUi(page) {
  return page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const s = getComputedStyle(el);
      return s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0';
    };
    const buttons = [...document.querySelectorAll('button')]
      .filter(vis)
      .map((b) => ({
        text: (b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim(),
        disabled: b.disabled || b.getAttribute('aria-disabled') === 'true',
      }));
    const aside = document.querySelector('aside.game-side-left');
    const actorEl = aside ? aside.querySelector('.truncate.font-bold') : null;
    const actor = actorEl ? actorEl.textContent.replace(/\s+/g, ' ').trim() : '';
    let enabledBuilds = 0;
    let totalBuilds = 0;
    if (aside) {
      const buildBtns = [...aside.querySelectorAll('button')].filter(
        (b) => vis(b) && /^Build$/.test((b.textContent || '').trim()),
      );
      totalBuilds = buildBtns.length;
      enabledBuilds = buildBtns.filter((b) => !b.disabled).length;
    }
    const dialogs = [...document.querySelectorAll('[role="dialog"]')]
      .filter(vis)
      .map((d) => (d.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 100));
    return { buttons, actor, enabledBuilds, totalBuilds, dialogs };
  });
}

async function countEnabledBuilds(page) {
  return page.evaluate(() => {
    const aside = document.querySelector('aside.game-side-left');
    if (!aside) return 0;
    return [...aside.querySelectorAll('button')].filter((b) => {
      if (b.disabled || !/^Build$/.test((b.textContent || '').trim())) return false;
      const r = b.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }).length;
  });
}

async function clickBuildChip(page) {
  const inView = await page.evaluate(() => {
    const aside = document.querySelector('aside.game-side-left');
    if (!aside) return false;
    const btn = [...aside.querySelectorAll('button')].find((b) => !b.disabled && /^Build$/.test((b.textContent || '').trim()));
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    return r.top >= 0 && r.left >= 0 && r.bottom <= window.innerHeight && r.right <= window.innerWidth;
  });
  if (inView === null) throw new Error('No enabled Build button found');
  if (inView) {
    const clicked = await clickEnabled(page, /^Build$/);
    if (!clicked) throw new Error('Build button was enabled but not clickable');
  } else {
    // Tall phone layout: the properties panel is below the board; click the
    // real enabled chip without scrolling the board out of frame.
    const clicked = await page.evaluate(() => {
      const aside = document.querySelector('aside.game-side-left');
      const btn = aside
        ? [...aside.querySelectorAll('button')].find((b) => !b.disabled && /^Build$/.test((b.textContent || '').trim()))
        : null;
      if (!btn) return false;
      btn.click();
      return true;
    });
    if (!clicked) throw new Error('Could not click the Build chip');
  }
}

async function warmUpForBuild(page, log) {
  const deadline = Date.now() + 75000;
  let steps = 0;
  while (Date.now() < deadline) {
    if (steps > 80) break;
    const st = await readGameUi(page);
    if (st.dialogs.length) {
      const dismissed = await clickEnabled(page, /^(OK|Continue|Got it|Close)$/);
      if (dismissed) {
        await sleep(300);
        continue;
      }
    }
    if (st.actor.startsWith('You') && st.enabledBuilds > 0) {
      log(`  warm-up ready after ${steps} action(s): You own a city with Build enabled`);
      return st;
    }
    const pick = (re) => st.buttons.find((b) => !b.disabled && re.test(b.text));
    const buy = pick(/^Buy /);
    if (buy) {
      log(`  warm-up: ${buy.text}`);
      if (!(await clickEnabled(page, /^Buy /))) throw new Error('Buy button disappeared');
      steps++;
      await sleep(450);
      continue;
    }
    const endTurn = pick(/^End turn/);
    if (endTurn) {
      log('  warm-up: End turn');
      if (!(await clickEnabled(page, /^End turn/))) throw new Error('End turn disappeared');
      steps++;
      await sleep(450);
      continue;
    }
    const roll = pick(/Roll dice/);
    if (roll) {
      log('  warm-up: Roll dice');
      if (!(await clickEnabled(page, /Roll dice/))) throw new Error('Roll dice disappeared');
      steps++;
      await sleep(650);
      continue;
    }
    await sleep(200);
  }
  const snapshot = await readGameUi(page);
  throw new Error(
    `Could not reach a build-ready turn (actor="${snapshot.actor}", enabledBuilds=${snapshot.enabledBuilds}, dialogs=${snapshot.dialogs.length})`,
  );
}

function makeCaptureOpts(outDir, format, item, { clipSec, fps, ffmpegPath, keepFrames, log }) {
  const outPath = join(outDir, 'clips', format.id, `${item.id}.mp4`);
  mkdirSync(dirname(outPath), { recursive: true });
  const framesDir = join(outDir, 'tmp', format.id, item.id);
  rmSync(framesDir, { recursive: true, force: true });
  return {
    durationSec: clipSec,
    fps,
    framesDir,
    outPath,
    maxWidth: format.width,
    maxHeight: format.height,
    ffmpegPath,
    keepFrames,
    log,
  };
}

async function recordHome({ browser, format, outDir, item, clipSec, fps, ffmpegPath, keepFrames, seed, log }) {
  const context = await newContext(browser, format, { seed });
  const page = await context.newPage();
  try {
    await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.signboard-title', { timeout: 20000 });
    await page.evaluate(() => document.fonts.ready);
    await sleep(650);
    return await captureAndEncode({
      page,
      ...makeCaptureOpts(outDir, format, item, { clipSec, fps, ffmpegPath, keepFrames, log }),
      actions: [],
      log,
    });
  } finally {
    await context.close().catch(() => {});
  }
}

async function recordSweep({ browser, format, outDir, item, clipSec, fps, ffmpegPath, keepFrames, seed, log }) {
  const context = await newContext(browser, format, { seed, pref3d: true });
  const page = await context.newPage();
  try {
    await page.goto(`${BASE_URL}/?fixture=polish`, { waitUntil: 'domcontentloaded' });
    await waitFor3D(page);
    await page.waitForFunction(
      () => [...document.querySelectorAll('button')].some((b) => /Roll dice/.test(b.innerText || '') && !b.disabled),
      null,
      { timeout: 15000 },
    );
    // Let the 3D scene settle before the clip starts, then orbit and zoom
    // over the board for the full sweep duration.
    await sleep(650);
    return await captureAndEncode({
      page,
      ...makeCaptureOpts(outDir, format, item, { clipSec, fps, ffmpegPath, keepFrames, log }),
      log,
      actions: [
        {
          at: 0.2,
          run: async () => {
            const pick = page.locator('.game-board-box [data-board-pick="true"]').first();
            const box = await pick.boundingBox();
            if (!box) throw new Error('3D board picking layer has no bounding box');
            const x0 = box.x + box.width * 0.1;
            const y0 = box.y + box.height * 0.88;
            await page.mouse.move(x0, y0);
            await sleep(100);
            await page.mouse.down();
            for (let i = 1; i <= 18; i++) {
              const t = i / 18;
              await page.mouse.move(
                x0 + box.width * 0.26 * t,
                y0 - box.height * 0.26 * Math.sin(t * Math.PI),
              );
              await sleep(90);
            }
            await page.mouse.up();
            await sleep(160);
            await page.mouse.wheel(0, -220);
            await sleep(350);
            await page.mouse.wheel(0, 150);
          },
        },
      ],
    });
  } finally {
    await context.close().catch(() => {});
  }
}

async function recordRoll({ browser, format, outDir, item, clipSec, fps, ffmpegPath, keepFrames, seed, log }) {
  const context = await newContext(browser, format, { seed, pref3d: true });
  const page = await context.newPage();
  try {
    await page.goto(`${BASE_URL}/?fixture=polish`, { waitUntil: 'domcontentloaded' });
    await waitFor3D(page);
    await page.waitForFunction(
      () => [...document.querySelectorAll('button')].some((b) => /Roll dice/.test(b.innerText || '') && !b.disabled),
      null,
      { timeout: 15000 },
    );
    await sleep(500);
    return await captureAndEncode({
      page,
      ...makeCaptureOpts(outDir, format, item, { clipSec, fps, ffmpegPath, keepFrames, log }),
      log,
      actions: [
        {
          at: 0.45,
          run: async () => {
            const clicked = await clickEnabled(page, /Roll dice/);
            if (!clicked) throw new Error('Roll dice button was not clickable');
          },
        },
      ],
    });
  } finally {
    await context.close().catch(() => {});
  }
}

async function recordBuild({ browser, format, outDir, item, clipSec, fps, ffmpegPath, keepFrames, seed, log }) {
  const context = await newContext(browser, format, { seed });
  const page = await context.newPage();
  try {
    await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
    await clickEnabled(page, /Play here/);
    await page.getByRole('heading', { name: 'Set up your table' }).waitFor({ state: 'visible', timeout: 15000 });
    await page.locator('select[aria-label^="Type for"]').nth(1).selectOption('HUMAN');
    await page.locator('input[id^="seat-name-"]').nth(1).fill('Rohan');
    await page.locator('button').filter({ hasText: /House rules/ }).filter({ visible: true }).first().click();
    await page.locator('#house-rules').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('#house-rules label').filter({ hasText: 'Game mode' }).locator('select').selectOption('quick');
    await page.locator('#house-rules label').filter({ hasText: 'Chaos level' }).locator('select').selectOption('off');
    await clickEnabled(page, /^Start game$/);
    await waitForLocalBoard(page);
    log('  build: warm-up game started (Quick rules, You vs Rohan)');
    await warmUpForBuild(page, log);

    const toggle = page.locator('button[aria-label="Switch to 3D board"]').first();
    if (await toggle.count()) {
      await toggle.scrollIntoViewIfNeeded().catch(() => {});
      await toggle.click();
      await waitFor3D(page);
    } else {
      await waitFor3D(page);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(700);
    if ((await countEnabledBuilds(page)) < 1) throw new Error('No enabled Build chip after switching to 3D');

    return await captureAndEncode({
      page,
      ...makeCaptureOpts(outDir, format, item, { clipSec, fps, ffmpegPath, keepFrames, log }),
      log,
      actions: [
        {
          at: 0.55,
          run: async () => {
            log('  build: clicking Build (1)');
            await clickBuildChip(page);
          },
        },
        {
          at: 2.35,
          run: async () => {
            const remaining = await countEnabledBuilds(page);
            if (remaining > 0) {
              log('  build: clicking Build (2)');
              await clickBuildChip(page);
            }
          },
        },
      ],
    });
  } finally {
    await context.close().catch(() => {});
  }
}

async function recordAuction({ browser, format, outDir, item, clipSec, fps, ffmpegPath, keepFrames, seed, log }) {
  const context = await newContext(browser, format, { seed, pref3d: true });
  const page = await context.newPage();
  try {
    await page.goto(`${BASE_URL}/?fixture=polish&panel=auction`, { waitUntil: 'domcontentloaded' });
    await waitFor3D(page);
    await page
      .locator('button[aria-label^="Bid "]')
      .filter({ visible: true })
      .first()
      .waitFor({ state: 'visible', timeout: 15000 });
    await sleep(500);
    const bidOnce = async (label) => {
      const quick = page.locator('button[aria-label^="Bid "]').filter({ visible: true });
      if (!(await clickEnabledLocator(quick))) throw new Error(`No enabled quick-bid button (${label})`);
      await sleep(140);
      const bid = page.getByRole('button', { name: 'Bid', exact: true }).filter({ visible: true });
      if (!(await clickEnabledLocator(bid))) throw new Error(`No enabled Bid button (${label})`);
    };
    return await captureAndEncode({
      page,
      ...makeCaptureOpts(outDir, format, item, { clipSec, fps, ffmpegPath, keepFrames, log }),
      log,
      actions: [
        { at: 0.4, run: () => bidOnce('bid 1') },
        { at: 1.3, run: () => bidOnce('bid 2') },
        { at: 2.2, run: () => bidOnce('bid 3') },
        { at: 3.1, run: () => bidOnce('bid 4') },
      ],
    });
  } finally {
    await context.close().catch(() => {});
  }
}

async function recordFriends({ browser, format, outDir, item, clipSec, fps, ffmpegPath, keepFrames, seed, log }) {
  const hostContext = await newContext(browser, format, { seed });
  const guestContext = await newContext(browser, format, { seed: seed + 1 });
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  try {
    await host.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
    await host.getByRole('button', { name: 'Online multiplayer', exact: true }).first().click();
    const hostName = host.getByPlaceholder('Nickname');
    await hostName.waitFor({ state: 'visible', timeout: 15000 });
    await hostName.fill('Asha');
    await host.getByRole('button', { name: 'Create room', exact: true }).click();
    await host.waitForFunction(() => /Waiting room/i.test(document.body.innerText), null, { timeout: 20000 });
    const codeBtn = host.locator('button[aria-label^="Copy room code"]').first();
    await codeBtn.waitFor({ state: 'visible', timeout: 15000 });
    const codeLabel = (await codeBtn.getAttribute('aria-label')) || '';
    const code = codeLabel.replace(/^Copy room code\s*/i, '').trim();
    if (!code) throw new Error(`Could not read room code from aria-label "${codeLabel}"`);
    log(`  friends: created room ${code} as Asha`);

    // Invite links open the online entry screen directly (initialScreenForSearch).
    await guest.goto(`${BASE_URL}/?room=${encodeURIComponent(code)}`, { waitUntil: 'domcontentloaded' });
    const guestName = guest.getByPlaceholder('Nickname');
    await guestName.waitFor({ state: 'visible', timeout: 15000 });
    await guestName.fill('Guest');
    await guest.getByRole('button', { name: 'Join', exact: true }).click();
    await guest.waitForFunction(() => /Waiting room/i.test(document.body.innerText), null, { timeout: 20000 });
    await host.waitForFunction(
      () => {
        const section = document.querySelector('section[aria-labelledby="online-players-title"]');
        return !!section && /Guest/.test(section.innerText || '');
      },
      null,
      { timeout: 20000 },
    );
    await sleep(350);

    const inviteBtn = host
      .locator('button')
      .filter({ hasText: /^Invite friends$/ })
      .filter({ visible: true })
      .first();
    await inviteBtn.click();
    const dialog = host.locator('[role="dialog"]').first();
    await dialog.waitFor({ state: 'visible', timeout: 5000 });
    const copyBtn = () => dialog.locator('button').filter({ hasText: /^(Copy link|Copied)$/ }).filter({ visible: true }).first();
    await copyBtn().waitFor({ state: 'visible', timeout: 5000 });
    await sleep(300);
    // Guest has joined and is no longer needed; free the second renderer
    // so the tall capture isn't competing with another window.
    await guestContext.close().catch(() => {});

    return await captureAndEncode({
      page: host,
      ...makeCaptureOpts(outDir, format, item, { clipSec, fps, ffmpegPath, keepFrames, log }),
      log,
      actions: [
        {
          at: 0.5,
          run: async () => {
            await copyBtn().click();
          },
        },
        {
          at: 2.15,
          run: async () => {
            await copyBtn().click();
          },
        },
      ],
    });
  } finally {
    await guestContext.close().catch(() => {});
    await hostContext.close().catch(() => {});
  }
}

const SCENE_RECORDERS = {
  home: recordHome,
  sweep: recordSweep,
  roll: recordRoll,
  build: recordBuild,
  auction: recordAuction,
  friends: recordFriends,
};

export async function runRecord(opts) {
  const log = opts.log ?? ((line) => console.log(line));
  const storyboard = loadStoryboard(opts.storyboard);
  const timeline = buildTimeline(storyboard);
  const formats = resolveFormats(storyboard, opts.format);
  const outDir = opts.out ? resolve(opts.out) : DEFAULT_OUT_DIR;
  mkdirSync(outDir, { recursive: true });

  const recordable = timeline.items.filter((i) => !i.isEnd);
  const allIds = recordable.map((i) => i.id);
  let sceneIds = allIds;
  if (opts.scenes) {
    sceneIds = String(opts.scenes)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const id of sceneIds) {
      if (!allIds.includes(id)) throw new Error(`Unknown scene "${id}". Known scenes: ${allIds.join(', ')}`);
    }
  }
  const needsServer = sceneIds.includes('friends');
  const ffmpegPath = findFfmpeg({ explicit: opts.ffmpeg });
  const chromePath = findChrome(opts.chrome);
  const seed = opts.seed !== undefined ? Number(opts.seed) : 20;
  if (!Number.isInteger(seed) || seed < 0) throw new Error(`--seed must be a non-negative integer, got ${opts.seed}`);
  const keepFrames = Boolean(opts.keepFrames);
  const fps = storyboard.fps ?? FPS;

  log(`ffmpeg: ${ffmpegPath}`);
  log(`chrome: ${chromePath}`);
  log(`storyboard:\n${describeTimeline(timeline)}`);

  const processLogs = [];
  let vite = null;
  let server = null;
  const onSigint = () => {
    for (const child of [server, vite]) {
      if (child && child.exitCode === null) {
        try {
          if (process.platform === 'win32') {
            spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
          } else {
            child.kill('SIGKILL');
          }
        } catch {
          // ignore
        }
      }
    }
    process.exit(130);
  };
  process.once('SIGINT', onSigint);

  try {
    log(`starting Vite dev server on ${VITE_PORT}...`);
    vite = startProcess('vite', [join(REPO_ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(VITE_PORT), '--strictPort'], { BROWSER: 'none' }, processLogs);
    await waitForHttp(`${BASE_URL}/`, { child: vite, label: 'Vite', logs: processLogs });
    if (needsServer) {
      log(`starting game server on ${SERVER_PORT}...`);
      server = startProcess('server', [join(REPO_ROOT, 'node_modules/tsx/dist/cli.mjs'), join(REPO_ROOT, 'server/index.ts')], { PORT: String(SERVER_PORT) }, processLogs);
      await waitForHttp(`http://127.0.0.1:${SERVER_PORT}/health`, { child: server, label: 'server', logs: processLogs });
    }

    const results = [];
    for (const format of formats) {
      log(`\n[${format.label}] launching Chrome, output ${format.width}x${format.height} (${format.viewportWidth}x${format.viewportHeight} @ DPR ${format.deviceScaleFactor})`);
      const browser = await launchBrowser(chromePath, format);
      try {
        if (sceneIds.some((id) => ['sweep', 'roll', 'build', 'auction'].includes(id))) {
          log(`  [${format.label}] warming Vite transforms and 3D renderer...`);
          const warm = await newContext(browser, format, { seed, pref3d: true });
          const p = await warm.newPage();
          try {
            await p.goto(`${BASE_URL}/?fixture=polish`, { waitUntil: 'domcontentloaded' });
            await waitFor3D(p, 20000).catch(() => {});
            await sleep(450);
          } finally {
            await warm.close().catch(() => {});
          }
        }
        for (const id of sceneIds) {
          const item = recordable.find((i) => i.id === id);
          const timelineItem = timeline.items.find((i) => i.id === id);
          const recorder = SCENE_RECORDERS[id];
          if (!recorder) throw new Error(`No recorder for scene "${id}"`);
          log(`[${format.label}] ${id}: recording ${timelineItem.clipSec.toFixed(2)}s clip`);
          const stats = await recorder({
            browser,
            format,
            outDir,
            item,
            clipSec: timelineItem.clipSec,
            fps,
            ffmpegPath,
            keepFrames,
            seed,
            log,
          });
          results.push({ format: format.id, scene: id, ...stats });
        }
      } catch (err) {
        log(`\nLast app/server logs:\n${processLogs.slice(-20).join('\n')}`);
        throw err;
      } finally {
        await browser.close().catch(() => {});
      }
    }

    if (!keepFrames) rmSync(join(outDir, 'tmp'), { recursive: true, force: true });

    log('\nRecorded clips:');
    for (const r of results) {
      log(`  ${r.format} ${r.scene.padEnd(8)} ${r.frameCount} frames (~${r.effectiveFps.toFixed(1)} fps) -> ${r.outPath.replace(`${REPO_ROOT}/`, '').replace(`${REPO_ROOT}\\`, '')}`);
    }
    log(`\nNext: npm run demo:render${opts.format ? ` -- --format ${opts.format}` : ''}`);
    return { results, outDir };
  } finally {
    process.off('SIGINT', onSigint);
    await stopProcess(server);
    await stopProcess(vite);
  }
}

async function main() {
  const opts = parseCli(process.argv.slice(2), { booleans: ['help', 'keep-frames'] });
  if (opts.help) {
    console.log(HELP);
    return;
  }
  await runRecord(opts);
}

if (isMain(import.meta.url)) {
  main().catch((err) => {
    console.error(`\nRecord failed: ${err instanceof Error ? err.message : err}`);
    process.exitCode = 1;
  });
}
