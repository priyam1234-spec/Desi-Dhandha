import type { SoundCueType } from '../data/boardData.ts';

export type SoundName =
  | SoundCueType
  | 'dice'
  | 'step'
  | 'click'
  | 'coin'
  | 'pay'
  | 'buy'
  | 'build'
  | 'card'
  | 'jail'
  | 'free'
  | 'go'
  | 'bid'
  | 'auction'
  | 'debt'
  | 'bankrupt'
  | 'win'
  | 'turn'
  | 'error'
  | 'sell'
  | 'mortgage'
  | 'trade'
  | 'decline'
  | 'react'
  | 'tick';

let ctx: AudioContext | null = null;
let muted = false;

const MUTE_KEY = 'desi-dhandha-muted';

export function isMuted(): boolean {
  return muted;
}

export function loadMutePreference(): void {
  try {
    muted = localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    muted = false;
  }
}

export function setMuted(next: boolean): void {
  muted = next;
  if (next) queue.length = 0;
  try {
    localStorage.setItem(MUTE_KEY, next ? '1' : '0');
  } catch {
    /* ignore */
  }
}

/** Must be called from a user gesture (click) to satisfy browser autoplay rules. */
export function unlockAudio(): void {
  if (ctx) return;
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new Ctor();
    loadFiles();
  } catch {
    ctx = null;
  }
}

// ───────────────────────── synth helpers ─────────────────────────

function tone(freq: number, start: number, duration: number, type: OscillatorType, gain = 0.08): void {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(gain, start + 0.01);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(amp).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

function noise(start: number, duration: number, gain: number, freq: number): void {
  if (!ctx) return;
  const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  const amp = ctx.createGain();
  amp.gain.value = gain;
  src.connect(filter).connect(amp).connect(ctx.destination);
  src.start(start);
}

function thump(start: number): void {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(120, start);
  osc.frequency.exponentialRampToValueAtTime(40, start + 0.25);
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(0.35, start + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + 0.25);
  osc.connect(amp).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + 0.27);
}

const SYNTH: Record<SoundName, (t: number) => void> = {
  // ── meme cues used by cards ──
  COIN_CHIME: (t) => {
    tone(880, t, 0.09, 'sine', 0.08);
    tone(1320, t + 0.09, 0.09, 'triangle', 0.06);
  },
  CID_JAIL: (t) => {
    tone(392, t, 0.16, 'square', 0.06);
    tone(330, t + 0.18, 0.22, 'square', 0.06);
    tone(262, t + 0.4, 0.3, 'square', 0.06);
  },
  PAISA_HI_PAISA: (t) => {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.08, 0.14, 'triangle'));
  },
  KHATAM_TATA: (t) => {
    tone(300, t, 0.25, 'sawtooth', 0.05);
    tone(200, t + 0.22, 0.35, 'sawtooth', 0.05);
  },

  // ── game sounds ──
  dice: (t) => {
    for (let i = 0; i < 6; i++) noise(t + i * 0.055, 0.05, 0.28, 1500 + Math.random() * 1500);
    tone(140, t + 0.36, 0.08, 'sine', 0.1);
  },
  step: (t) => tone(660, t, 0.05, 'triangle', 0.05),
  click: (t) => tone(520, t, 0.04, 'square', 0.03),
  tick: (t) => {
    tone(1400, t, 0.05, 'square', 0.045);
    tone(2100, t, 0.04, 'sine', 0.03);
  },
  coin: (t) => {
    tone(1319, t, 0.08, 'square', 0.04);
    tone(1760, t + 0.07, 0.22, 'square', 0.04);
  },
  pay: (t) => {
    thump(t);
    noise(t, 0.07, 0.1, 400);
  },
  buy: (t) => {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.07, 0.16, 'triangle', 0.07));
  },
  build: (t) => {
    tone(180, t, 0.07, 'square', 0.08);
    noise(t, 0.06, 0.25, 900);
    tone(180, t + 0.15, 0.07, 'square', 0.08);
    noise(t + 0.15, 0.06, 0.25, 900);
    tone(1046, t + 0.3, 0.2, 'triangle', 0.05);
  },
  card: (t) => {
    noise(t, 0.14, 0.3, 3000);
    tone(900, t + 0.1, 0.07, 'triangle', 0.05);
  },
  jail: (t) => {
    tone(110, t, 0.35, 'sawtooth', 0.09);
    noise(t, 0.18, 0.3, 400);
    tone(220, t + 0.22, 0.2, 'square', 0.04);
  },
  free: (t) => {
    [523, 784, 1047].forEach((f, i) => tone(f, t + i * 0.09, 0.18, 'triangle', 0.07));
  },
  go: (t) => {
    [784, 988, 1175, 1568].forEach((f, i) => tone(f, t + i * 0.08, 0.16, 'sine', 0.08));
  },
  bid: (t) => tone(700, t, 0.07, 'sine', 0.07),
  auction: (t) => {
    tone(988, t, 0.1, 'square', 0.04);
    tone(988, t + 0.16, 0.1, 'square', 0.04);
  },
  debt: (t) => {
    tone(220, t, 0.25, 'sawtooth', 0.06);
    tone(185, t + 0.2, 0.3, 'sawtooth', 0.06);
  },
  bankrupt: (t) => {
    [300, 250, 200, 150].forEach((f, i) => tone(f, t + i * 0.16, 0.22, 'sawtooth', 0.06));
  },
  win: (t) => {
    [523, 523, 523, 659, 784, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.12, 0.2, 'triangle', 0.08));
  },
  turn: (t) => {
    tone(880, t, 0.08, 'sine', 0.06);
    tone(1175, t + 0.09, 0.14, 'sine', 0.06);
  },
  error: (t) => tone(160, t, 0.18, 'square', 0.06),
  sell: (t) => {
    tone(784, t, 0.09, 'triangle', 0.06);
    tone(587, t + 0.08, 0.12, 'triangle', 0.06);
    tone(392, t + 0.18, 0.16, 'triangle', 0.05);
  },
  mortgage: (t) => {
    tone(160, t, 0.09, 'square', 0.07);
    noise(t, 0.08, 0.22, 600);
    tone(120, t + 0.12, 0.18, 'sine', 0.08);
  },
  trade: (t) => {
    tone(523, t, 0.09, 'sine', 0.06);
    tone(784, t + 0.1, 0.14, 'sine', 0.06);
  },
  decline: (t) => {
    tone(330, t, 0.1, 'square', 0.05);
    tone(247, t + 0.1, 0.18, 'square', 0.05);
  },
  react: (t) => {
    tone(880, t, 0.06, 'sine', 0.05);
    tone(1175, t + 0.05, 0.1, 'sine', 0.05);
  },
};

const ALL_SOUNDS = Object.keys(SYNTH) as SoundName[];

// ───────────────────────── optional real sound files ─────────────────────────
// Drop e.g. public/sounds/dice.mp3 and it replaces the synthesized version.

const buffers = new Map<SoundName, AudioBuffer>();

// 'pay' (low thump) and 'COIN_CHIME' (two-note chime) are synthesized only;
// never load audio files for them.
const SYNTH_ONLY: ReadonlySet<SoundName> = new Set(['pay', 'COIN_CHIME']);

function loadFiles(): void {
  const c = ctx;
  if (!c) return;
  for (const name of ALL_SOUNDS) {
    if (SYNTH_ONLY.has(name)) continue;
    fetch(`/sounds/${name}.mp3`)
      .then((r) => {
        if (!r.ok || !(r.headers.get('content-type') ?? '').includes('audio')) throw new Error('missing');
        return r.arrayBuffer();
      })
      .then((data) => c.decodeAudioData(data))
      .then((buf) => {
        buffers.set(name, buf);
      })
      .catch(() => {
        /* no file: keep the synth sound */
      });
  }
}

// ───────────────────────── playback ─────────────────────────

const lastPlayed = new Map<SoundName, number>();

export function playSound(name: SoundName): void {
  if (muted || !ctx) return;
  if (ctx.state === 'suspended') void ctx.resume();

  const now = performance.now();
  const minGap = name === 'step' ? 45 : 30;
  if (now - (lastPlayed.get(name) ?? 0) < minGap) return;
  lastPlayed.set(name, now);

  const buf = buffers.get(name);
  if (buf) {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.value = 0.9;
    src.connect(gain).connect(ctx.destination);
    src.start();
    return;
  }
  SYNTH[name](ctx.currentTime + 0.01);
}

export function playSoundCue(cue: SoundCueType): void {
  playSound(cue);
}

// Events arrive in bursts (dice, move, payment...). Queue them so they don't pile on top of each other.
const queue: SoundName[] = [];
let draining = false;

function drain(): void {
  const next = queue.shift();
  if (!next) {
    draining = false;
    return;
  }
  playSound(next);
  window.setTimeout(drain, 300);
}

export function queueSound(name: SoundName): void {
  if (muted) return;
  queue.push(name);
  if (queue.length > 8) queue.shift();
  if (!draining) {
    draining = true;
    drain();
  }
}

let lastReaction = 0;
/** Floating emoji reactions are rate-limited to about one per second per client. */
export function canSendReaction(): boolean {
  const now = Date.now();
  if (now - lastReaction < 1000) return false;
  lastReaction = now;
  return true;
}