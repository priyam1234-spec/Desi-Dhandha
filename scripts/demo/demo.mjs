import { parseCli, isMain } from './lib/runtime.mjs';
import { runRecord } from './record.mjs';
import { runRender } from './render.mjs';

const HELP = `Usage: npm run demo -- [options]

Records the demo clips and renders the captioned videos + poster:
  demo-out/demo-16x9.mp4, demo-out/demo-9x16.mp4, demo-out/demo-poster.png

Options:
  --format <wide|tall|both>   Format(s) to record and render (default: both)
  --url <url>                 Site URL on the end card (default: SITE_URL or storyboard siteUrl)
  --out <dir>                 Output directory (default: demo-out)
  --music <file>              Optional music file, trimmed and faded to the video length
  --seed <n>                  Engine seed for the local game scene (default: 38, a Kismat-card beat)
  --ffmpeg <path>             ffmpeg binary (default: FFMPEG_PATH or PATH)
  --chrome <path>             Chrome binary (default: CHROME_BIN or auto-detect)
  --keep-frames               Keep intermediate JPEG frames under demo-out/tmp
  --storyboard <file>         Storyboard JSON (default: scripts/demo/storyboard.json)
  --help                      Show this help

Use \`npm run demo:record -- --scenes kismat\` to record a single scene while
tuning staging, then \`npm run demo:render\` to re-render from existing clips.
`;

async function main() {
  const opts = parseCli(process.argv.slice(2), { booleans: ['help', 'keep-frames'] });
  if (opts.help) {
    console.log(HELP);
    return;
  }
  await runRecord(opts);
  console.log('\nRendering final videos...');
  const result = await runRender(opts);
  console.log('\nDone:');
  for (const r of result.results) console.log(`  ${r.path} (${r.width}x${r.height}, ${r.durationSec.toFixed(2)}s)`);
  console.log(`  ${result.posterPath}`);
}

if (isMain(import.meta.url)) {
  main().catch((err) => {
    console.error(`\nDemo failed: ${err instanceof Error ? err.message : err}`);
    process.exitCode = 1;
  });
}
