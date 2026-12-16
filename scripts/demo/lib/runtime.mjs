import { spawnSync as nodeSpawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

export function isMain(metaUrl, argv1 = process.argv[1]) {
  if (!argv1) return false;
  try {
    const a = fileURLToPath(metaUrl);
    const b = resolve(argv1);
    return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
  } catch {
    return false;
  }
}

/**
 * Parses `--key value`, `--key=value` and boolean `--flag` options.
 * Unknown positional args are collected under `_`.
 */
export function parseCli(argv, { booleans = [] } = {}) {
  const boolSet = new Set(booleans);
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      out._.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    if (eq !== -1) {
      const key = arg.slice(2, eq);
      out[camel(key)] = arg.slice(eq + 1);
      continue;
    }
    const key = arg.slice(2);
    if (boolSet.has(key)) {
      out[camel(key)] = true;
      continue;
    }
    const next = argv[i + 1];
    if (next === undefined || (next.startsWith('--') && next.length > 2)) {
      out[camel(key)] = true;
    } else {
      out[camel(key)] = next;
      i++;
    }
  }
  return out;
}

function camel(key) {
  return key.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * Resolves a Chrome/Chromium executable for Playwright to drive.
 */
export function findChrome(explicit = null, { env = process.env, platform = process.platform, spawnSync = nodeSpawnSync } = {}) {
  const candidates = [];
  if (explicit) {
    if (!isFile(explicit)) throw new Error(`Chrome not found at --chrome path: ${explicit}`);
    candidates.push(explicit);
  } else if (env.CHROME_BIN) {
    if (!isFile(env.CHROME_BIN)) throw new Error(`Chrome not found at CHROME_BIN: ${env.CHROME_BIN}`);
    candidates.push(env.CHROME_BIN);
  } else if (platform === 'win32') {
    const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
    for (const root of roots) {
      candidates.push(resolve(root, 'Google/Chrome/Application/chrome.exe'));
    }
  } else if (platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  } else {
    for (const bin of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
      const lookup = spawnSync('which', [bin], { encoding: 'utf8' });
      if (lookup && lookup.status === 0 && lookup.stdout) {
        const found = lookup.stdout.split(/\r?\n/)[0].trim();
        if (found) candidates.push(found);
      }
    }
  }
  const found = candidates.find((c) => existsSync(c) && isFile(c));
  if (!found) {
    throw new Error('Google Chrome was not found. Install Chrome, pass `--chrome <path>`, or set CHROME_BIN.');
  }
  return found;
}
