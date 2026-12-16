/**
 * Minimal ISO-BMFF (MP4) box parser used to verify render outputs without
 * requiring ffprobe. Supports 32-bit and 64-bit box sizes and the fields we
 * care about: ftyp major brand, top-level box order (faststart), tkhd
 * dimensions, mdhd timescale/duration and stsd sample entry format.
 */

const CONTAINER_BOXES = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'dinf', 'mvex']);

function readU32(buf, offset) {
  return buf.readUInt32BE(offset);
}

function readU64(buf, offset) {
  const hi = buf.readUInt32BE(offset);
  const lo = buf.readUInt32BE(offset + 4);
  return hi * 2 ** 32 + lo;
}

function readBoxHeader(buf, offset, end) {
  if (offset + 8 > end) throw new Error(`Truncated MP4 box header at ${offset}`);
  let size = readU32(buf, offset);
  const type = buf.toString('latin1', offset + 4, offset + 8);
  let headerSize = 8;
  if (size === 1) {
    if (offset + 16 > end) throw new Error(`Truncated 64-bit MP4 box at ${offset}`);
    size = readU64(buf, offset + 8);
    headerSize = 16;
  } else if (size === 0) {
    size = end - offset;
  }
  if (size < headerSize || offset + size > end) {
    throw new Error(`Invalid MP4 box ${type} at ${offset}: size ${size} exceeds ${end - offset} bytes`);
  }
  return { type, size, headerSize, bodyStart: offset + headerSize, end: offset + size };
}

function listBoxes(buf, start, end) {
  const boxes = [];
  let offset = start;
  while (offset + 8 <= end) {
    const header = readBoxHeader(buf, offset, end);
    boxes.push(header);
    offset = header.end;
  }
  if (offset !== end) throw new Error(`Trailing bytes in MP4 box region: ${end - offset}`);
  return boxes;
}

function child(buf, parent, type) {
  const boxes = listBoxes(buf, parent.bodyStart, parent.end);
  return boxes.find((b) => b.type === type) ?? null;
}

function parseTkhd(buf, box) {
  if (box.end - box.bodyStart < 84) return { width: 0, height: 0 };
  const version = buf.readUInt8(box.bodyStart);
  const minSize = version === 1 ? 96 : 84;
  if (box.end - box.bodyStart < minSize - 8) return { width: 0, height: 0 };
  const widthFixed = readU32(buf, box.end - 8);
  const heightFixed = readU32(buf, box.end - 4);
  return {
    width: Math.round((widthFixed / 65536) * 100) / 100,
    height: Math.round((heightFixed / 65536) * 100) / 100,
  };
}

function parseMdhd(buf, box) {
  const version = buf.readUInt8(box.bodyStart);
  let pos = box.bodyStart + 4;
  let timescale;
  let duration;
  if (version === 1) {
    if (box.end - pos < 28) throw new Error('Truncated mdhd v1');
    pos += 16;
    timescale = readU32(buf, pos);
    pos += 4;
    duration = readU64(buf, pos);
  } else {
    if (box.end - pos < 16) throw new Error('Truncated mdhd v0');
    pos += 8;
    timescale = readU32(buf, pos);
    pos += 4;
    duration = readU32(buf, pos);
  }
  if (!timescale) throw new Error('mdhd timescale is zero');
  return { timescale, duration, durationSec: duration / timescale };
}

function parseHdlr(buf, box) {
  return buf.toString('latin1', box.bodyStart + 8, box.bodyStart + 12);
}

function parseStsd(buf, box) {
  const entryCount = readU32(buf, box.bodyStart + 4);
  if (entryCount < 1) return null;
  const entryOffset = box.bodyStart + 8;
  if (entryOffset + 8 > box.end) return null;
  const entrySize = readU32(buf, entryOffset);
  const format = buf.toString('latin1', entryOffset + 4, entryOffset + 8);
  let width = null;
  let height = null;
  // VisualSampleEntry: 8 header + 6 reserved + 2 data_ref + 16 predefined/reserved + width(2)+height(2)
  if (entryOffset + 36 <= box.end && entrySize >= 36) {
    width = buf.readUInt16BE(entryOffset + 32);
    height = buf.readUInt16BE(entryOffset + 34);
  }
  return { format, width, height };
}

function parseTrak(buf, trak) {
  const tkhdBox = child(buf, trak, 'tkhd');
  const mdia = child(buf, trak, 'mdia');
  if (!mdia) return null;
  const mdhdBox = child(buf, mdia, 'mdhd');
  const hdlrBox = child(buf, mdia, 'hdlr');
  if (!mdhdBox || !hdlrBox) return null;
  const handler = parseHdlr(buf, hdlrBox);
  const mdhd = parseMdhd(buf, mdhdBox);
  const minf = child(buf, mdia, 'minf');
  const stbl = minf ? child(buf, minf, 'stbl') : null;
  const stsd = stbl ? child(buf, stbl, 'stsd') : null;
  const sample = stsd ? parseStsd(buf, stsd) : null;
  const dims = tkhdBox ? parseTkhd(buf, tkhdBox) : { width: 0, height: 0 };
  const width = dims.width || sample?.width || 0;
  const height = dims.height || sample?.height || 0;
  return {
    handler,
    codec: sample?.format ?? null,
    width,
    height,
    timescale: mdhd.timescale,
    duration: mdhd.duration,
    durationSec: mdhd.durationSec,
  };
}

export function parseMp4(buffer) {
  if (!Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer);
  const top = listBoxes(buffer, 0, buffer.length);
  const topTypes = top.map((b) => b.type);
  const ftyp = top.find((b) => b.type === 'ftyp');
  const moov = top.find((b) => b.type === 'moov');
  if (!moov) throw new Error('MP4 has no moov box');
  const brand = ftyp && ftyp.end - ftyp.bodyStart >= 4 ? buffer.toString('latin1', ftyp.bodyStart, ftyp.bodyStart + 4) : null;
  const moovIndex = topTypes.indexOf('moov');
  const mdatIndex = topTypes.indexOf('mdat');
  const faststart = mdatIndex === -1 ? moovIndex === 0 : moovIndex < mdatIndex;
  const tracks = listBoxes(buffer, moov.bodyStart, moov.end)
    .filter((b) => b.type === 'trak')
    .map((b) => parseTrak(buffer, b))
    .filter(Boolean);
  const video = tracks.find((t) => t.handler === 'vide') ?? null;
  const audio = tracks.find((t) => t.handler === 'soun') ?? null;
  const durationSec = Math.max(0, ...tracks.map((t) => t.durationSec));
  return { brand, faststart, topLevel: topTypes, tracks, video, audio, durationSec };
}

export function formatMp4Summary(info) {
  const v = info.video;
  const audio = info.audio ? ` + audio ${info.audio.codec ?? '?'}` : '';
  const mb = info.bytes !== undefined ? ` ${(info.bytes / (1024 * 1024)).toFixed(2)} MB` : '';
  return `${v ? `${v.codec} ${v.width}x${v.height}` : 'no video'}${audio} ${info.durationSec.toFixed(3)}s faststart=${info.faststart}${mb}`;
}

/**
 * Verifies that a parsed MP4 matches the expected format/timeline.
 * Throws with a descriptive message on the first mismatch.
 */
export function verifyMp4(info, format, timeline, { expectAudio = false } = {}) {
  if (!info.video) throw new Error('MP4 has no video track');
  if (info.video.codec !== 'avc1') throw new Error(`Unexpected video codec: ${info.video.codec}`);
  if (info.video.width !== format.width || info.video.height !== format.height) {
    throw new Error(`Unexpected dimensions ${info.video.width}x${info.video.height}, expected ${format.width}x${format.height}`);
  }
  const tolerance = 0.25;
  if (Math.abs(info.durationSec - timeline.totalSec) > tolerance) {
    throw new Error(`Unexpected duration ${info.durationSec.toFixed(3)}s, expected ${timeline.totalSec}s`);
  }
  if (!info.faststart) throw new Error('MP4 is not faststart (moov must precede mdat)');
  if (expectAudio && !info.audio) throw new Error('Expected an audio track but none was found');
  if (!expectAudio && info.audio) throw new Error('Unexpected audio track');
  return {
    width: info.video.width,
    height: info.video.height,
    codec: info.video.codec,
    durationSec: info.durationSec,
    audio: info.audio?.codec ?? null,
    faststart: info.faststart,
  };
}
