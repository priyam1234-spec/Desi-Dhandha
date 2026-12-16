import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const LIB_DIR = dirname(fileURLToPath(import.meta.url));
export const DEMO_DIR = dirname(LIB_DIR);
export const REPO_ROOT = resolve(DEMO_DIR, '..', '..');
export const DEFAULT_STORYBOARD_PATH = join(DEMO_DIR, 'storyboard.json');
export const DEFAULT_OUT_DIR = join(REPO_ROOT, 'demo-out');

const REQUIRED_FORMATS = ['wide', 'tall'];

function assertString(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} must be a non-empty string`);
  return value.trim();
}

function assertPositiveNumber(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new Error(`${label} must be a positive number`);
  }
  return value;
}

function assertPositiveInteger(value, label) {
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${label} must be a positive integer`);
  return value;
}

/**
 * Validates the storyboard JSON and returns a normalized copy.
 * Durations are stored in seconds as provided; the timeline module derives
 * scene windows, clip lengths and transitions from these values.
 */
export function validateStoryboard(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('storyboard must be an object');
  const title = assertString(raw.title, 'title');
  const tagline = assertString(raw.tagline, 'tagline');
  const author = assertString(raw.author, 'author');
  const siteUrl = normalizeSiteUrl(raw.siteUrl);
  const fps = assertPositiveInteger(raw.fps, 'fps');
  const transitionSec = assertPositiveNumber(raw.transitionSec, 'transitionSec');
  const captionFadeSec = assertPositiveNumber(raw.captionFadeSec, 'captionFadeSec');

  if (!raw.formats || typeof raw.formats !== 'object') throw new Error('formats must be an object');
  const formats = {};
  for (const id of REQUIRED_FORMATS) {
    const f = raw.formats[id];
    if (!f || typeof f !== 'object') throw new Error(`formats.${id} is required`);
    const width = assertPositiveInteger(f.width, `formats.${id}.width`);
    const height = assertPositiveInteger(f.height, `formats.${id}.height`);
    if (width % 2 !== 0 || height % 2 !== 0) throw new Error(`formats.${id} width/height must be even for yuv420p`);
    const viewportWidth = assertPositiveInteger(f.viewportWidth, `formats.${id}.viewportWidth`);
    const viewportHeight = assertPositiveInteger(f.viewportHeight, `formats.${id}.viewportHeight`);
    const deviceScaleFactor = assertPositiveNumber(f.deviceScaleFactor, `formats.${id}.deviceScaleFactor`);
    if (viewportWidth * deviceScaleFactor !== width || viewportHeight * deviceScaleFactor !== height) {
      throw new Error(
        `formats.${id}: viewportWidth*deviceScaleFactor must equal width and viewportHeight*deviceScaleFactor must equal height`,
      );
    }
    formats[id] = {
      id,
      label: assertString(f.label, `formats.${id}.label`),
      width,
      height,
      viewportWidth,
      viewportHeight,
      deviceScaleFactor,
      fileName: assertString(f.fileName, `formats.${id}.fileName`),
    };
  }
  if (formats.wide.width <= formats.wide.height) throw new Error('formats.wide must be landscape');
  if (formats.tall.width >= formats.tall.height) throw new Error('formats.tall must be portrait');

  if (!Array.isArray(raw.scenes) || raw.scenes.length < 2) throw new Error('scenes must contain at least 2 scenes');
  const seenIds = new Set();
  const scenes = raw.scenes.map((scene, index) => {
    if (!scene || typeof scene !== 'object') throw new Error(`scenes[${index}] must be an object`);
    const id = assertString(scene.id, `scenes[${index}].id`);
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`scenes[${index}].id must be lowercase letters, digits or dashes`);
    if (seenIds.has(id)) throw new Error(`Duplicate scene id: ${id}`);
    seenIds.add(id);
    const durationSec = assertPositiveNumber(scene.durationSec, `scenes[${index}].durationSec`);
    if (durationSec <= transitionSec) {
      throw new Error(`scenes[${index}] (${id}) duration must be greater than transitionSec`);
    }
    const isLast = index === raw.scenes.length - 1;
    let caption = null;
    if (scene.caption !== undefined && scene.caption !== null) {
      if (typeof scene.caption !== 'string') throw new Error(`scenes[${index}].caption must be a string`);
      caption = scene.caption.trim() || null;
    }
    if (!isLast && !caption) throw new Error(`scenes[${index}] (${id}) needs a caption`);
    if (isLast && caption) throw new Error(`Last scene (${id}) is the end card and must not have a caption`);
    return { id, scene: id, durationSec, caption, isEnd: isLast };
  });
  if (captionFadeSec * 2 > Math.min(...scenes.slice(0, -1).map((s) => s.durationSec - transitionSec))) {
    throw new Error('captionFadeSec is too long for the shortest scene');
  }

  return {
    title,
    tagline,
    author,
    siteUrl,
    fps,
    transitionSec,
    captionFadeSec,
    formats,
    scenes,
  };
}

export function loadStoryboard(filePath = DEFAULT_STORYBOARD_PATH) {
  let raw;
  try {
    raw = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (err) {
    throw new Error(`Could not read storyboard ${filePath}: ${err instanceof Error ? err.message : err}`);
  }
  return validateStoryboard(raw);
}

export function normalizeSiteUrl(value) {
  const raw = String(value ?? '').trim();
  if (!raw) throw new Error('Site URL is empty');
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid site URL: ${raw}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Site URL must be http(s): ${raw}`);
  }
  return parsed.href.replace(/\/$/, '');
}

/** Short label for the end card pill (host + path, no scheme). */
export function displaySiteUrl(url) {
  const parsed = new URL(url);
  const path = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/$/, '');
  return `${parsed.host}${path}${parsed.search}`;
}
