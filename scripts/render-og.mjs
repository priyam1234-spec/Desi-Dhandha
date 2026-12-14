import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const htmlPath = join(root, 'scripts', 'og.html');
const outPath = join(root, 'public', 'og.png');

function chromeCandidates() {
  if (process.env.CHROME_BIN) return [process.env.CHROME_BIN];
  if (process.platform === 'win32') {
    return [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      join(process.env.LOCALAPPDATA ?? '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ];
  }
  if (process.platform === 'darwin') {
    return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  }
  return ['google-chrome', 'chromium', 'chromium-browser'];
}

function findChrome() {
  for (const candidate of chromeCandidates()) {
    if (!candidate) continue;
    if (candidate.includes('\\') || candidate.includes('/')) {
      if (existsSync(candidate)) return candidate;
    } else {
      const probe = spawnSync(candidate, ['--version'], { encoding: 'utf8' });
      if (probe.status === 0) return candidate;
    }
  }
  return null;
}

const chrome = findChrome();
if (!chrome) {
  console.error('Chrome not found. Set CHROME_BIN to your Chrome/Chromium executable.');
  process.exit(1);
}

for (const headlessFlag of ['--headless=new', '--headless']) {
  const result = spawnSync(
    chrome,
    [
      headlessFlag,
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--window-size=1200,630',
      '--virtual-time-budget=5000',
      `--screenshot=${outPath}`,
      pathToFileURL(htmlPath).href,
    ],
    { cwd: root, encoding: 'utf8' },
  );
  if (result.status === 0 && existsSync(outPath)) {
    const kb = Math.round((statSync(outPath).size / 1024) * 10) / 10;
    console.log(`Wrote ${outPath} (${kb} KB)`);
    process.exit(0);
  }
  console.error(result.stderr || result.stdout || `Chrome exited with ${result.status}`);
}

process.exit(1);
