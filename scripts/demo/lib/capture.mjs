import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodeClip } from './ffmpeg.mjs';
import { sleep } from './runtime.mjs';

/**
 * Math.random override installed with context.addInitScript so engine seeds
 * (Math.floor(Math.random() * 2**31)) are reproducible across runs.
 * Same mulberry32 step as src/engine/rng.ts.
 */
export function seededRandomSource(seed) {
  return `(() => {
    let s = ${Number(seed) >>> 0};
    Math.random = function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  })();`;
}

/**
 * Forces the 3D board preference before app scripts run, so scenes that
 * should already be in 3D do not need to show the toggle click.
 */
export function force3dPreferenceSource() {
  return `(() => {
    try {
      if (location.protocol === 'http:' || location.protocol === 'https:') {
        localStorage.setItem('desi-3d-view', '3d');
      }
    } catch {}
  })();`;
}

/**
 * Captures a page with CDP Page.startScreencast for durationSec, runs
 * scheduled actions against a wall-clock timeline, then encodes the frames
 * to an intermediate MP4 with ffmpeg.
 */
export async function captureAndEncode({
  page,
  durationSec,
  fps = 30,
  framesDir,
  outPath,
  maxWidth,
  maxHeight,
  quality = 88,
  actions = [],
  ffmpegPath,
  keepFrames = false,
  log = () => {},
}) {
  const client = await page.context().newCDPSession(page);
  mkdirSync(framesDir, { recursive: true });

  const rawFrames = [];
  let frameCounter = 0;
  let capturing = true;
  const onFrame = (event) => {
    if (!capturing) return;
    const framePath = join(framesDir, `frame-${String(frameCounter).padStart(5, '0')}.jpg`);
    writeFileSync(framePath, Buffer.from(event.data, 'base64'));
    rawFrames.push({ path: framePath, ts: event.metadata.timestamp });
    frameCounter++;
    client.send('Page.screencastFrameAck', { sessionId: event.sessionId }).catch(() => {});
  };
  client.on('Page.screencastFrame', onFrame);

  let actionError = null;
  await page.bringToFront();
  const startWall = Date.now();
  await client.send('Page.startScreencast', {
    format: 'jpeg',
    quality,
    everyNthFrame: 1,
    maxWidth,
    maxHeight,
  });

  try {
    const schedule = [...actions].sort((a, b) => a.at - b.at);
    for (const action of schedule) {
      const waitMs = startWall + action.at * 1000 - Date.now();
      if (waitMs > 0) await sleep(waitMs);
      if (Date.now() - startWall >= durationSec * 1000) break;
      await action.run();
    }
    const remaining = startWall + durationSec * 1000 - Date.now();
    if (remaining > 0) await sleep(remaining);
  } catch (err) {
    actionError = err;
  } finally {
    capturing = false;
    try {
      await client.send('Page.stopScreencast');
    } catch {
      // Page may already be closed.
    }
    client.off('Page.screencastFrame', onFrame);
    await client.detach().catch(() => {});
  }
  if (actionError) throw actionError;
  if (rawFrames.length === 0) throw new Error('No screencast frames were received');

  const rawDiffs = [];
  for (let i = 0; i < rawFrames.length - 1; i++) {
    const diff = rawFrames[i + 1].ts - rawFrames[i].ts;
    rawDiffs.push(diff > 0 ? diff : 1 / 120);
  }
  const diffSum = rawDiffs.reduce((n, d) => n + d, 0);
  const frameList = rawFrames.map((frame, i) => ({
    path: frame.path,
    durationSec: i < rawDiffs.length ? rawDiffs[i] : Math.max(1 / fps, durationSec - diffSum),
  }));
  if (frameList.length === 1) frameList[0].durationSec = durationSec;
  const span = rawFrames.length > 1 ? rawFrames[rawFrames.length - 1].ts - rawFrames[0].ts : 0;

  const encodeStart = Date.now();
  encodeClip({
    ffmpegPath,
    frames: frameList,
    listPath: join(framesDir, 'frames.ffconcat'),
    outPath,
    fps,
    durationSec,
  });
  const encodeMs = Date.now() - encodeStart;
  const effectiveFps = rawFrames.length / durationSec;
  log(`  captured ${rawFrames.length} frames in ${durationSec.toFixed(2)}s (~${effectiveFps.toFixed(1)} fps, span ${span.toFixed(2)}s), encoded in ${(encodeMs / 1000).toFixed(1)}s`);

  if (!keepFrames) {
    const { rmSync } = await import('node:fs');
    rmSync(framesDir, { recursive: true, force: true });
  }
  return {
    frameCount: rawFrames.length,
    effectiveFps,
    spanSec: span,
    encodeMs,
    outPath,
  };
}
