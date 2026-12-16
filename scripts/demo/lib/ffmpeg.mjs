import { spawnSync as nodeSpawnSync } from 'node:child_process';
import { statSync, writeFileSync } from 'node:fs';

export function formatSec(sec) {
  return (Math.round(sec * 1000) / 1000).toFixed(3);
}

function round3(value) {
  return Math.round(value * 1000) / 1000;
}

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

const INSTALL_HINT =
  'ffmpeg was not found. Install it (e.g. `winget install Gyan.FFmpeg`), then pass `--ffmpeg <path>` or set FFMPEG_PATH.';

/**
 * Finds an ffmpeg binary: explicit option, FFMPEG_PATH env, then PATH.
 * Throws with install guidance when nothing usable is found.
 */
export function findFfmpeg({ explicit = null, env = process.env, spawnSync = nodeSpawnSync } = {}) {
  const candidates = [];
  if (explicit) {
    if (!isFile(explicit)) throw new Error(`ffmpeg not found at --ffmpeg path: ${explicit}`);
    candidates.push(explicit);
  } else if (env.FFMPEG_PATH) {
    if (!isFile(env.FFMPEG_PATH)) throw new Error(`ffmpeg not found at FFMPEG_PATH: ${env.FFMPEG_PATH}`);
    candidates.push(env.FFMPEG_PATH);
  } else {
    const lookup = process.platform === 'win32'
      ? spawnSync('where.exe', ['ffmpeg'], { encoding: 'utf8' })
      : spawnSync('which', ['ffmpeg'], { encoding: 'utf8' });
    if (lookup && lookup.status === 0 && lookup.stdout) {
      for (const line of lookup.stdout.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed && isFile(trimmed)) candidates.push(trimmed);
      }
    }
  }
  if (candidates.length === 0) throw new Error(INSTALL_HINT);
  const found = candidates[0];
  const probe = spawnSync(found, ['-version'], { encoding: 'utf8' });
  if (!probe || probe.status !== 0) throw new Error(`ffmpeg at ${found} failed to run. ${INSTALL_HINT}`);
  return found;
}

export function escapeConcatPath(path) {
  return `'${String(path).replace(/'/g, `'\\''`)}'`;
}

/**
 * Builds an ffconcat script from screencast frames with per-frame durations.
 * The final file entry is repeated because the concat demuxer ignores the
 * duration of the last entry.
 */
export function buildConcatList(frames) {
  if (!Array.isArray(frames) || frames.length === 0) throw new Error('frames list is empty');
  const lines = ['ffconcat version 1.0'];
  let total = 0;
  for (const frame of frames) {
    if (!frame || typeof frame.path !== 'string' || !frame.path) throw new Error('frame path is missing');
    if (!Number.isFinite(frame.durationSec) || frame.durationSec <= 0) {
      throw new Error(`frame duration must be positive: ${frame.durationSec}`);
    }
    total += frame.durationSec;
    lines.push(`file ${escapeConcatPath(frame.path)}`);
    lines.push(`duration ${frame.durationSec.toFixed(6)}`);
  }
  lines.push(`file ${escapeConcatPath(frames[frames.length - 1].path)}`);
  return { text: `${lines.join('\n')}\n`, totalSec: total };
}

export function writeConcatList(listPath, frames) {
  const { text, totalSec } = buildConcatList(frames);
  writeFileSync(listPath, text, 'utf8');
  return totalSec;
}

export function buildClipEncodeArgs({ listPath, outPath, fps = 30, durationSec = null }) {
  const args = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    listPath,
    '-vf',
    `fps=${fps},format=yuv420p`,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '15',
    '-pix_fmt',
    'yuv420p',
    '-r',
    String(fps),
    '-an',
  ];
  if (durationSec !== null) args.push('-t', formatSec(durationSec));
  args.push(outPath);
  return args;
}

export function runFfmpeg(ffmpegPath, args, { spawnSync = nodeSpawnSync } = {}) {
  const result = spawnSync(ffmpegPath, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const stderr = (result.stderr || '').trim();
    throw new Error(`ffmpeg exited with ${result.status}${stderr ? `: ${stderr}` : ''}`);
  }
  return result;
}

export function encodeClip({ ffmpegPath, frames, listPath, outPath, fps = 30, durationSec = null, spawnSync }) {
  const totalSec = writeConcatList(listPath, frames);
  const args = buildClipEncodeArgs({ listPath, outPath, fps, durationSec });
  runFfmpeg(ffmpegPath, args, { spawnSync });
  return { totalSec, args };
}

/**
 * Builds the final render ffmpeg arguments: normalized clips (last scene is
 * the end-card still), chained xfade transitions, caption overlays with
 * alpha fades, optional trimmed/faded music and a faststart H.264/AAC MP4.
 */
export function buildRenderArgs({
  format,
  timeline,
  clips,
  captionPngs,
  endCardPath,
  musicPath = null,
  outPath,
}) {
  const fps = timeline.fps;
  const { width: W, height: H } = format;
  const expectedClips = timeline.items.length - 1;
  if (!Array.isArray(clips) || clips.length !== expectedClips) {
    throw new Error(`Expected ${expectedClips} clips, got ${Array.isArray(clips) ? clips.length : 0}`);
  }
  if (!Array.isArray(captionPngs) || captionPngs.length !== timeline.captions.length) {
    throw new Error(`Expected ${timeline.captions.length} caption images, got ${Array.isArray(captionPngs) ? captionPngs.length : 0}`);
  }
  if (!endCardPath) throw new Error('endCardPath is required');
  if (!outPath) throw new Error('outPath is required');

  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-nostdin'];
  for (const clip of clips) args.push('-i', clip);

  const endIdx = clips.length;
  const lastItem = timeline.items[timeline.items.length - 1];
  args.push('-loop', '1', '-framerate', String(fps), '-t', formatSec(lastItem.clipSec), '-i', endCardPath);

  const capInputStart = endIdx + 1;
  timeline.captions.forEach((cap, k) => {
    const inputDur = round3(cap.endSec - cap.startSec + 0.25);
    args.push('-loop', '1', '-framerate', String(fps), '-t', formatSec(inputDur), '-i', captionPngs[k]);
  });

  let audioIdx = null;
  if (musicPath) {
    audioIdx = capInputStart + timeline.captions.length;
    args.push('-stream_loop', '-1', '-i', musicPath);
  }

  const parts = [];
  // fps must come after the PTS reset: xfade rejects inputs whose frame-rate
  // metadata is lost by settb/setpts when fps ran earlier in the chain.
  const normalize = (inputIdx, label) =>
    `[${inputIdx}:v]scale=${W}:${H}:flags=lanczos,setsar=1,format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS,fps=${fps}[${label}]`;

  clips.forEach((_, i) => parts.push(normalize(i, `v${i}`)));
  parts.push(normalize(endIdx, `v${clips.length}`));

  let prev = 'v0';
  const T = formatSec(timeline.transitionSec);
  timeline.items.slice(1).forEach((item, j) => {
    const out = `x${j + 1}`;
    parts.push(`[${prev}][v${j + 1}]xfade=transition=fade:duration=${T}:offset=${formatSec(item.startSec)}[${out}]`);
    prev = out;
  });

  timeline.captions.forEach((cap, k) => {
    const idx = capInputStart + k;
    const fadeOutStart = round3(cap.endSec - cap.fadeOutSec);
    parts.push(
      `[${idx}:v]format=rgba,setpts=PTS+${formatSec(cap.startSec)}/TB,` +
        `fade=t=in:st=${formatSec(cap.startSec)}:d=${formatSec(cap.fadeInSec)}:alpha=1,` +
        `fade=t=out:st=${formatSec(fadeOutStart)}:d=${formatSec(cap.fadeOutSec)}:alpha=1[c${k}]`,
    );
    const out = `o${k}`;
    parts.push(
      `[${prev}][c${k}]overlay=0:0:enable='between(t,${formatSec(cap.startSec)},${formatSec(cap.endSec)})'[${out}]`,
    );
    prev = out;
  });
  parts.push(`[${prev}]format=yuv420p[vout]`);

  if (audioIdx !== null) {
    const total = timeline.totalSec;
    const fadeIn = Math.min(0.8, round3(total / 4));
    const fadeOut = Math.min(1.2, round3(total / 4));
    parts.push(
      `[${audioIdx}:a]atrim=0:${formatSec(total)},asetpts=PTS-STARTPTS,` +
        `afade=t=in:st=0:d=${formatSec(fadeIn)},` +
        `afade=t=out:st=${formatSec(total - fadeOut)}:d=${formatSec(fadeOut)},volume=0.85[aout]`,
    );
  }

  args.push('-filter_complex', parts.join(';'), '-map', '[vout]');
  if (audioIdx !== null) {
    args.push('-map', '[aout]', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2');
  } else {
    args.push('-an');
  }
  args.push(
    '-r', String(fps),
    '-c:v', 'libx264',
    '-preset', 'medium',
    '-crf', '18',
    '-pix_fmt', 'yuv420p',
    '-t', formatSec(timeline.totalSec),
    '-movflags', '+faststart',
    outPath,
  );
  return args;
}
