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
  --seed <n>                  Engine seed for the local game scene (default: 38, which draws a Kismat card)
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

async function newContext(browser, format, { seed = 38, pref3d = false } = {}) {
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

async function recordHook({ browser, format, outDir, item, clipSec, fps, ffmpegPath, keepFrames, seed, log }) {
  const context = await newContext(browser, format, { seed, pref3d: true });
  const page = await context.newPage();
  try {
    await page.goto(`${BASE_URL}/?fixture=chaos&chaos=double-dhamaka`, { waitUntil: 'domcontentloaded' });
    await waitFor3D(page);
    await page.waitForFunction(() => /Double Dhamaka/i.test(document.body.innerText), null, { timeout: 15000 });
    await sleep(600);
    return await captureAndEncode({
      page,
      ...makeCaptureOpts(outDir, format, item, { clipSec, fps, ffmpegPath, keepFrames, log }),
      log,
      actions: [
        {
          at: 0.1,
          run: async () => {
            const pick = page.locator('.game-board-box [data-board-pick="true"]').first();
            const box = await pick.boundingBox();
            if (!box) throw new Error('3D board picking layer has no bounding box');
            const x0 = box.x + box.width * 0.14;
            const y0 = box.y + box.height * 0.8;
            await page.mouse.move(x0, y0);
            await sleep(60);
            await page.mouse.down();
            for (let i = 1; i <= 11; i++) {
              const t = i / 11;
              await page.mouse.move(
                x0 + box.width * 0.2 * t,
                y0 - box.height * 0.2 * Math.sin(t * Math.PI),
              );
              await sleep(55);
            }
            await page.mouse.up();
            await sleep(100);
            await page.mouse.wheel(0, -150);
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
    await sleep(450);
    return await captureAndEncode({
      page,
      ...makeCaptureOpts(outDir, format, item, { clipSec, fps, ffmpegPath, keepFrames, log }),
      log,
      actions: [
        {
          at: 0.25,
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

async function recordBuy({ browser, format, outDir, item, clipSec, fps, ffmpegPath, keepFrames, seed, log }) {
  const context = await newContext(browser, format, { seed, pref3d: true });
  const page = await context.newPage();
  try {
    await page.goto(`${BASE_URL}/?fixture=polish&panel=buy`, { waitUntil: 'domcontentloaded' });
    await waitFor3D(page);
    await page.waitForFunction(
      () => [...document.querySelectorAll('button')].some((b) => /^Buy /.test((b.innerText || '').trim()) && !b.disabled),
      null,
      { timeout: 15000 },
    );
    await sleep(550);
    return await captureAndEncode({
      page,
      ...makeCaptureOpts(outDir, format, item, { clipSec, fps, ffmpegPath, keepFrames, log }),
      log,
      actions: [
        {
          at: 0.35,
          run: async () => {
            const clicked = await clickEnabled(page, /^Buy /);
            if (!clicked) throw new Error('Buy button was not clickable');
          },
        },
      ],
    });
  } finally {
    await context.close().catch(() => {});
  }
}

async function recordKismat({ browser, format, outDir, item, clipSec, fps, ffmpegPath, keepFrames, seed, log }) {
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
    // Sound effects also consume Math.random, so seeding it in an init script
    // does not fix the local-game engine seed. Pin the one value useLocalGame
    // reads right before the game mounts.
    await page.evaluate((gameSeed) => {
      const fixed = (gameSeed + 0.5) / 2 ** 31;
      Math.random = () => fixed;
    }, seed);
    await clickEnabled(page, /^Start game$/);
    await waitForLocalBoard(page);

    const toggle = page.locator('button[aria-label="Switch to 3D board"]').first();
    if (await toggle.count()) {
      await toggle.scrollIntoViewIfNeeded().catch(() => {});
      await toggle.click();
      await waitFor3D(page);
      await page.evaluate(() => window.scrollTo(0, 0));
    }
    await page.waitForFunction(
      () => [...document.querySelectorAll('button')].some((b) => /Roll dice/.test(b.innerText || '') && !b.disabled),
      null,
      { timeout: 15000 },
    );
    await sleep(350);
    const rolled = await clickEnabled(page, /Roll dice/);
    if (!rolled) throw new Error('Roll dice was not clickable in the Kismat game');
    await page.getByText(/Shuffling the deck/).first().waitFor({ state: 'visible', timeout: 15000 });
    // Start the clip near the end of the 1.2s shuffle so the reveal lands
    // early, leaving most of the 2s beat on the face-up Kismat card.
    await sleep(900);
    const stats = await captureAndEncode({
      page,
      ...makeCaptureOpts(outDir, format, item, { clipSec, fps, ffmpegPath, keepFrames, log }),
      log,
      actions: [],
    });
    const title = (await page.locator('h3').filter({ visible: true }).first().textContent().catch(() => '')) || '';
    log(`  kismat: revealed "${title.trim()}" (seed ${seed})`);
    if (!/Monsoon Mein Chhat Tapki/.test(title)) {
      throw new Error(`Kismat seed ${seed} did not reveal "Monsoon Mein Chhat Tapki" (got "${title.trim()}")`);
    }
    return stats;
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
    await sleep(350);
    const bidOnce = async (label) => {
      const quick = page.locator('button[aria-label^="Bid "]').filter({ visible: true });
      if (!(await clickEnabledLocator(quick))) throw new Error(`No enabled quick-bid button (${label})`);
      await sleep(120);
      const bid = page.getByRole('button', { name: 'Bid', exact: true }).filter({ visible: true });
      if (!(await clickEnabledLocator(bid))) throw new Error(`No enabled Bid button (${label})`);
    };
    return await captureAndEncode({
      page,
      ...makeCaptureOpts(outDir, format, item, { clipSec, fps, ffmpegPath, keepFrames, log }),
      log,
      actions: [
        { at: 0.1, run: () => bidOnce('bid 1') },
        { at: 0.75, run: () => bidOnce('bid 2') },
        { at: 1.4, run: () => bidOnce('bid 3') },
      ],
    });
  } finally {
    await context.close().catch(() => {});
  }
}

async function recordThana({ browser, format, outDir, item, clipSec, fps, ffmpegPath, keepFrames, seed, log }) {
  const context = await newContext(browser, format, { seed, pref3d: true });
  const page = await context.newPage();
  try {
    await page.goto(`${BASE_URL}/?fixture=polish&panel=thana`, { waitUntil: 'domcontentloaded' });
    await waitFor3D(page);
    await page.waitForFunction(
      () => [...document.querySelectorAll('button')].some((b) => /Pay bail/.test(b.innerText || '') && !b.disabled),
      null,
      { timeout: 15000 },
    );
    const zoom = page.locator('button[aria-label="Zoom to my token"]').first();
    if (await zoom.count()) {
      await zoom.click({ force: true }).catch(() => {});
      await sleep(950);
    } else {
      await sleep(500);
    }
    return await captureAndEncode({
      page,
      ...makeCaptureOpts(outDir, format, item, { clipSec, fps, ffmpegPath, keepFrames, log }),
      log,
      actions: [],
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
    const linkText = (await dialog.locator('p').filter({ hasText: /\?room=/ }).first().textContent().catch(() => '')) || '';
    log(`  friends: invite link shown as ${linkText.trim()}`);
    await sleep(300);
    // Guest has joined and is no longer needed; free the second renderer
    // so the tall capture isn't competing with another window.
    await guestContext.close().catch(() => {});

    const whatsApp = dialog.locator('a.btn-whatsapp').first();
    const hasWhatsApp = (await whatsApp.count()) > 0;
    // Keep the captioned clip inside the invite modal: suppress the wa.me
    // popup's navigation while still letting the real link receive the click.
    if (hasWhatsApp) {
      await host.evaluate(() => {
        const link = document.querySelector('[role="dialog"] a.btn-whatsapp');
        if (link) {
          link.addEventListener('click', (event) => event.preventDefault(), { once: true, capture: true });
        }
      });
    }

    return await captureAndEncode({
      page: host,
      ...makeCaptureOpts(outDir, format, item, { clipSec, fps, ffmpegPath, keepFrames, log }),
      log,
      actions: [
        {
          at: 0.45,
          run: async () => {
            await copyBtn().click();
          },
        },
        {
          at: 2.15,
          run: async () => {
            if (!hasWhatsApp) throw new Error('WhatsApp share link was not found in the invite modal');
            await whatsApp.click();
            log('  friends: clicked WhatsApp share');
          },
        },
        {
          at: 3.85,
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
  hook: recordHook,
  roll: recordRoll,
  buy: recordBuy,
  kismat: recordKismat,
  auction: recordAuction,
  thana: recordThana,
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
  const seed = opts.seed !== undefined ? Number(opts.seed) : 38;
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
        if (sceneIds.some((id) => ['hook', 'roll', 'buy', 'kismat', 'auction', 'thana'].includes(id))) {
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
