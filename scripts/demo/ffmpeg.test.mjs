import { describe, expect, it } from 'vitest';
import {
  buildClipEncodeArgs,
  buildConcatList,
  buildRenderArgs,
  escapeConcatPath,
  findFfmpeg,
  formatSec,
} from './lib/ffmpeg.mjs';
import { loadStoryboard } from './lib/storyboard.mjs';
import { buildTimeline } from './lib/timeline.mjs';

const storyboard = loadStoryboard();
const timeline = buildTimeline(storyboard);
const fakeClips = timeline.clips.filter((c) => !c.isEnd).map((c) => `${c.sceneId}.mp4`);
const fakeCaptions = timeline.captions.map((c) => `${c.sceneId}.png`);

describe('ffmpeg helpers', () => {
  it('formats seconds with three decimals', () => {
    expect(formatSec(3)).toBe('3.000');
    expect(formatSec(1.23456)).toBe('1.235');
  });

  it('escapes paths for the concat demuxer', () => {
    expect(escapeConcatPath('C:/tmp/a b.jpg')).toBe("'C:/tmp/a b.jpg'");
    expect(escapeConcatPath("C:/it's.jpg")).toBe("'C:/it'\\''s.jpg'");
  });

  it('builds a concat list with per-frame durations and a repeated final frame', () => {
    const { text, totalSec } = buildConcatList([
      { path: 'a.jpg', durationSec: 0.033 },
      { path: 'b.jpg', durationSec: 0.05 },
    ]);
    expect(totalSec).toBeCloseTo(0.083, 6);
    const lines = text.trim().split('\n');
    expect(lines[0]).toBe('ffconcat version 1.0');
    expect(lines[1]).toBe("file 'a.jpg'");
    expect(lines[2]).toBe('duration 0.033000');
    expect(lines[3]).toBe("file 'b.jpg'");
    expect(lines[4]).toBe('duration 0.050000');
    expect(lines[5]).toBe("file 'b.jpg'");
    expect(() => buildConcatList([])).toThrow(/empty/);
    expect(() => buildConcatList([{ path: 'a.jpg', durationSec: 0 }])).toThrow(/positive/);
  });

  it('builds clip encode args with x264 intermediate settings', () => {
    const args = buildClipEncodeArgs({ listPath: 'list.txt', outPath: 'clip.mp4', fps: 30, durationSec: 4.3 });
    expect(args.slice(0, 9)).toEqual(['-y', '-hide_banner', '-loglevel', 'error', '-nostdin', '-f', 'concat', '-safe', '0']);
    expect(args).toContain('-i');
    const vf = args[args.indexOf('-vf') + 1];
    expect(vf).toBe('fps=30,format=yuv420p');
    expect(args[args.indexOf('-preset') + 1]).toBe('veryfast');
    expect(args[args.indexOf('-crf') + 1]).toBe('15');
    expect(args[args.indexOf('-t') + 1]).toBe('4.300');
    expect(args.at(-1)).toBe('clip.mp4');
  });

  it('finds an explicit ffmpeg path and rejects a bad one with guidance', () => {
    const fake = { spawnSync: () => ({ status: 0, stdout: '', stderr: '' }) };
    const explicit = findFfmpeg({ explicit: process.execPath, spawnSync: fake.spawnSync });
    expect(explicit).toBe(process.execPath);
    expect(() => findFfmpeg({ explicit: 'C:/nope/ffmpeg.exe' })).toThrow(/not found at --ffmpeg path/);
  });

  it('uses FFMPEG_PATH before PATH lookup and errors with install hint', () => {
    const seen = [];
    const spawnSync = (cmd, args) => {
      seen.push(cmd);
      return { status: 0, stdout: '', stderr: '' };
    };
    expect(findFfmpeg({ env: { FFMPEG_PATH: process.execPath }, spawnSync })).toBe(process.execPath);
    expect(seen).toEqual([process.execPath]);
    const empty = () => ({ status: 1, stdout: '', stderr: '' });
    expect(() => findFfmpeg({ env: {}, spawnSync: empty })).toThrow(/ffmpeg was not found/);
    expect(() => findFfmpeg({ env: {}, spawnSync: empty })).toThrow(/FFMPEG_PATH/);
  });

  it('builds render args for the wide format without music', () => {
    const args = buildRenderArgs({
      format: storyboard.formats.wide,
      timeline,
      clips: fakeClips,
      captionPngs: fakeCaptions,
      endCardPath: 'end.png',
      outPath: 'out.mp4',
    });
    const inputs = args.filter((a, i) => a === '-i' && args[i - 1] !== undefined).length;
    // 6 clips + 1 end card + 6 captions
    expect(inputs).toBe(13);
    expect(args).toContain('-filter_complex');
    const graph = args[args.indexOf('-filter_complex') + 1];
    expect(graph).toContain('scale=1920:1080:flags=lanczos');
    expect(graph).toContain('xfade=transition=fade:duration=0.300:offset=3.000');
    expect(graph).toContain('xfade=transition=fade:duration=0.300:offset=22.000');
    expect(graph).toContain("[7:v]format=rgba,setpts=PTS+0.000/TB,fade=t=in:st=0.000:d=0.250:alpha=1,fade=t=out:st=2.450:d=0.250:alpha=1[c0]");
    expect(graph).toContain("enable='between(t,0.000,2.700)'");
    expect(graph.endsWith('[vout]')).toBe(true);
    expect(args).toContain('[vout]');
    expect(args).toContain('-an');
    expect(args).not.toContain('aac');
    expect(args[args.indexOf('-movflags') + 1]).toBe('+faststart');
    expect(args[args.lastIndexOf('-t') + 1]).toBe('25.000');
    expect(args[args.indexOf('-preset') + 1]).toBe('medium');
    expect(args.at(-1)).toBe('out.mp4');
  });

  it('builds tall render args with music input, audio fades and aac output', () => {
    const args = buildRenderArgs({
      format: storyboard.formats.tall,
      timeline,
      clips: fakeClips,
      captionPngs: fakeCaptions,
      endCardPath: 'end.png',
      musicPath: 'music.mp3',
      outPath: 'tall.mp4',
    });
    expect(args[args.indexOf('-stream_loop') + 1]).toBe('-1');
    const graph = args[args.indexOf('-filter_complex') + 1];
    expect(graph).toContain('scale=1080:1920:flags=lanczos');
    expect(graph).toContain('[13:a]atrim=0:25.000,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.800');
    expect(graph).toContain('afade=t=out:st=23.800:d=1.200,volume=0.85[aout]');
    expect(args).toContain('[aout]');
    expect(args[args.indexOf('-c:a') + 1]).toBe('aac');
    expect(args[args.indexOf('-b:a') + 1]).toBe('160k');
  });

  it('rejects mismatched clip or caption counts', () => {
    const common = {
      format: storyboard.formats.wide,
      timeline,
      endCardPath: 'end.png',
      outPath: 'out.mp4',
    };
    expect(() => buildRenderArgs({ ...common, clips: fakeClips.slice(1), captionPngs: fakeCaptions })).toThrow(/Expected 6 clips/);
    expect(() => buildRenderArgs({ ...common, clips: fakeClips, captionPngs: fakeCaptions.slice(1) })).toThrow(/Expected 6 caption/);
  });
});
