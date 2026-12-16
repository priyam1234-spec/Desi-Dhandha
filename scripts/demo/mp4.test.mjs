import { describe, expect, it } from 'vitest';
import { formatMp4Summary, parseMp4, verifyMp4 } from './lib/mp4.mjs';
import { loadStoryboard } from './lib/storyboard.mjs';
import { buildTimeline } from './lib/timeline.mjs';

function box(type, ...payload) {
  const body = Buffer.concat(payload.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(p))));
  const out = Buffer.alloc(8 + body.length);
  out.writeUInt32BE(out.length, 0);
  out.write(type, 4, 4, 'latin1');
  body.copy(out, 8);
  return out;
}

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0, 0);
  return b;
}

function u16(n) {
  const b = Buffer.alloc(2);
  b.writeUInt16BE(n, 0);
  return b;
}

function fixed1616(n) {
  return u32(Math.round(n * 65536));
}

function makeTrak({ handler, timescale, duration, width = 0, height = 0, format }) {
  const tkhdBody = Buffer.concat([
    Buffer.from([0, 0, 0, 0]), // version + flags
    u32(0), u32(0), u32(1), u32(0), u32(duration),
    Buffer.alloc(8),
    u16(0), u16(0), u16(0), u16(0),
    Buffer.alloc(36),
    fixed1616(width), fixed1616(height),
  ]);
  const tkhd = box('tkhd', tkhdBody);
  const mdhdBody = Buffer.concat([Buffer.from([0, 0, 0, 0]), u32(0), u32(0), u32(timescale), u32(duration), u16(0), u16(0)]);
  const mdhd = box('mdhd', mdhdBody);
  const hdlrBody = Buffer.concat([Buffer.from([0, 0, 0, 0]), u32(0), Buffer.from(handler, 'latin1'), Buffer.alloc(12)]);
  const hdlr = box('hdlr', hdlrBody);
  let entry;
  if (handler === 'vide') {
    const visual = Buffer.alloc(28);
    visual.writeUInt16BE(width, 0);
    visual.writeUInt16BE(height, 2);
    entry = box(format, Buffer.alloc(6), u16(1), visual);
  } else {
    entry = box(format, Buffer.alloc(6), u16(1), Buffer.alloc(20));
  }
  const stsd = box('stsd', Buffer.from([0, 0, 0, 0]), u32(1), entry);
  const stbl = box('stbl', stsd);
  const minf = box('minf', stbl);
  const mdia = box('mdia', mdhd, hdlr, minf);
  return box('trak', tkhd, mdia);
}

function makeMp4({ moovFirst = true, fast = 15000, audio = false, width = 1920, height = 1080 } = {}) {
  const ftyp = box('ftyp', Buffer.from('isom', 'latin1'), u32(512), Buffer.from('isommp42', 'latin1'));
  const video = makeTrak({ handler: 'vide', timescale: 15360, duration: 15360 * 25, width, height, format: 'avc1' });
  const tracks = audio
    ? [video, makeTrak({ handler: 'soun', timescale: 48000, duration: 48000 * 25, format: 'mp4a' })]
    : [video];
  const moov = box('moov', ...tracks);
  const mdat = box('mdat', Buffer.alloc(16));
  return moovFirst ? Buffer.concat([ftyp, moov, mdat]) : Buffer.concat([ftyp, mdat, moov]);
}

describe('mp4 parser', () => {
  it('parses a faststart video-only mp4', () => {
    const info = parseMp4(makeMp4());
    expect(info.brand).toBe('isom');
    expect(info.faststart).toBe(true);
    expect(info.topLevel).toEqual(['ftyp', 'moov', 'mdat']);
    expect(info.video).toMatchObject({ handler: 'vide', codec: 'avc1', width: 1920, height: 1080 });
    expect(info.video.durationSec).toBeCloseTo(25, 5);
    expect(info.audio).toBeNull();
    expect(info.durationSec).toBeCloseTo(25, 5);
  });

  it('detects non-faststart layout and audio tracks', () => {
    const info = parseMp4(makeMp4({ moovFirst: false, audio: true }));
    expect(info.faststart).toBe(false);
    expect(info.audio).toMatchObject({ handler: 'soun', codec: 'mp4a' });
    expect(info.durationSec).toBeCloseTo(25, 5);
  });

  it('verifies outputs against the format and timeline', () => {
    const sb = loadStoryboard();
    const tl = buildTimeline(sb);
    const wide = parseMp4(makeMp4());
    expect(verifyMp4(wide, sb.formats.wide, tl)).toMatchObject({ width: 1920, height: 1080, codec: 'avc1', faststart: true });
    const tall = parseMp4(makeMp4({ width: 1080, height: 1920 }));
    expect(() => verifyMp4(tall, sb.formats.wide, tl)).toThrow(/dimensions/);
    const withAudio = parseMp4(makeMp4({ audio: true }));
    expect(() => verifyMp4(withAudio, sb.formats.wide, tl)).toThrow(/Unexpected audio/);
    expect(verifyMp4(withAudio, sb.formats.wide, tl, { expectAudio: true }).audio).toBe('mp4a');
    const slow = parseMp4(makeMp4({ moovFirst: false }));
    expect(() => verifyMp4(slow, sb.formats.wide, tl)).toThrow(/faststart/);
  });

  it('rejects truncated or invalid data', () => {
    expect(() => parseMp4(Buffer.from('not an mp4 file at all'))).toThrow();
    expect(() => parseMp4(box('ftyp', Buffer.from('isom', 'latin1')))).toThrow(/moov/);
  });

  it('summarizes track information', () => {
    const info = parseMp4(makeMp4());
    expect(formatMp4Summary(info)).toContain('avc1 1920x1080 25.000s faststart=true');
  });
});
