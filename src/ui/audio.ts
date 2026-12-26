export type Sound =
  | 'clapper'
  | 'taiko'
  | 'hit'
  | 'bad'
  | 'read'
  | 'soft'
  | 'poke'
  | 'bright'
  | 'heavyWindup'
  | 'rushTell'
  | 'parry'
  | 'shatter'
  | 'throwSlam'
  | 'tech'
  | 'reversal'
  | 'antiair'
  | 'damage'
  | 'jumpWhoosh'
  | 'whiffSwing'
  | 'offenseReady'
  | 'gong'
  | 'uiClick'
  | 'uiConfirm'
  | 'readSuccess'
  | 'readFail'
  | 'gradeGain'
  | 'gradeNone';

export interface PlayOptions {
  rate?: number;
  gain?: number;
  delaySec?: number;
  maxDurationSec?: number;
}

interface LoadedSample {
  buffer: AudioBuffer;
  /** First non-silent sample offset (seconds), so attacks trigger with 0ms fighting-game latency. */
  offsetSec: number;
  /** Peak-normalizing gain multiplier computed on decode. */
  normGain: number;
}

const sampleConfig: Record<Sound, { file: string; gain: number }> = {
  clapper: { file: 'sfx/clapper.mp3', gain: 0.85 },
  taiko: { file: 'sfx/taiko.mp3', gain: 0.95 },
  hit: { file: 'sfx/hit.mp3', gain: 0.9 },
  bad: { file: 'sfx/bad.mp3', gain: 0.65 },
  read: { file: 'sfx/read.mp3', gain: 1.0 },
  soft: { file: 'sfx/soft.mp3', gain: 0.6 },
  poke: { file: 'sfx/poke.mp3', gain: 0.78 },
  bright: { file: 'sfx/bright.mp3', gain: 0.85 },
  heavyWindup: { file: 'sfx/heavyWindup.mp3', gain: 0.55 },
  rushTell: { file: 'sfx/rushTell.mp3', gain: 0.7 },
  parry: { file: 'sfx/parry.mp3', gain: 0.9 },
  shatter: { file: 'sfx/shatter.mp3', gain: 0.9 },
  throwSlam: { file: 'sfx/throwSlam.mp3', gain: 0.95 },
  tech: { file: 'sfx/tech.mp3', gain: 0.88 },
  reversal: { file: 'sfx/reversal.mp3', gain: 0.92 },
  antiair: { file: 'sfx/antiair.mp3', gain: 0.92 },
  damage: { file: 'sfx/damage.mp3', gain: 0.86 },
  jumpWhoosh: { file: 'sfx/jumpWhoosh.mp3', gain: 0.48 },
  whiffSwing: { file: 'sfx/whiffSwing.mp3', gain: 0.58 },
  offenseReady: { file: 'sfx/offenseReady.mp3', gain: 0.55 },
  gong: { file: 'sfx/gong.mp3', gain: 0.88 },
  uiClick: { file: 'sfx/uiClick.mp3', gain: 0.42 },
  uiConfirm: { file: 'sfx/uiConfirm.mp3', gain: 0.65 },
  readSuccess: { file: 'sfx/readSuccess.mp3', gain: 1.0 },
  readFail: { file: 'sfx/readFail.mp3', gain: 0.92 },
  gradeGain: { file: 'sfx/gradeGain.mp3', gain: 0.92 },
  gradeNone: { file: 'sfx/gradeNone.mp3', gain: 0.78 },
};

export const allSounds: readonly Sound[] = Object.keys(sampleConfig) as Sound[];

let context: AudioContext | null = null;
let masterBus: AudioNode | null = null;
let enabled = true;
let preloadStarted = false;
const samples: Partial<Record<Sound, LoadedSample>> = {};

function getMasterBus(ctx: AudioContext): AudioNode {
  if (masterBus) return masterBus;
  if (typeof ctx.createDynamicsCompressor === 'function') {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 12;
    comp.ratio.value = 6;
    comp.attack.value = 0.003;
    comp.release.value = 0.12;
    comp.connect(ctx.destination);
    masterBus = comp;
    return comp;
  }
  masterBus = ctx.destination;
  return masterBus;
}

export function setSoundEnabled(on: boolean): void {
  enabled = on;
}

function analyzeBuffer(buffer: AudioBuffer): LoadedSample {
  const silenceThreshold = 0.02;
  let firstActive = buffer.length;
  let peak = 0;

  for (let ch = 0; ch < buffer.numberOfChannels; ch += 1) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < data.length; i += 1) {
      const abs = Math.abs(data[i]!);
      if (abs > peak) peak = abs;
      if (i < firstActive && abs >= silenceThreshold) firstActive = i;
    }
  }

  const offsetSec = firstActive < buffer.length ? firstActive / buffer.sampleRate : 0;
  // Normalize loudness across generated clips while capping boost so quiet sounds stay clean.
  const normGain = Math.min(2.5, 0.9 / Math.max(peak, 0.05));
  return { buffer, offsetSec, normGain };
}

function startPreload(ctx: AudioContext): void {
  if (preloadStarted || typeof fetch !== 'function') return;
  preloadStarted = true;
  const entries = Object.entries(sampleConfig) as [Sound, { file: string; gain: number }][];
  for (const [name, { file }] of entries) {
    const url = `${import.meta.env.BASE_URL}${file}`;
    void fetch(url)
      .then((resp) => (resp.ok ? resp.arrayBuffer() : null))
      .then((buf) => (buf ? ctx.decodeAudioData(buf) : null))
      .then((decoded) => {
        if (decoded) samples[name] = analyzeBuffer(decoded);
      })
      .catch(() => {
        // Keep the oscillator fallback silently if a sample fails to load or decode.
      });
  }
}

/** Must run from a user gesture: browsers start audio suspended, iOS again after backgrounding. */
export function unlockAudio(): void {
  if (typeof AudioContext === 'undefined') return;
  context ??= new AudioContext();
  if (context.state !== 'running') void context.resume();
  startPreload(context);
}

function tone(
  from: number,
  to: number,
  duration: number,
  gain: number,
  type: OscillatorType,
  delay = 0,
  rate = 1,
): void {
  if (!context) return;
  const start = context.currentTime + Math.max(0, delay);
  const osc = context.createOscillator();
  const amp = context.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from * rate, start);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, to * rate), start + duration);
  amp.gain.setValueAtTime(gain, start);
  amp.gain.exponentialRampToValueAtTime(0.001, start + duration);
  osc.connect(amp).connect(getMasterBus(context));
  osc.start(start);
  osc.stop(start + duration);
}

const fallbackSounds: Record<Sound, (delay: number, gain: number, rate: number) => void> = {
  clapper: (d, g, r) => {
    tone(1800, 1400, 0.06, 0.35 * g, 'square', d, r);
    tone(1800, 1400, 0.06, 0.35 * g, 'square', d + 0.14, r);
  },
  taiko: (d, g, r) => {
    tone(150, 48, 0.35, 0.9 * g, 'sine', d, r);
    tone(320, 90, 0.08, 0.4 * g, 'triangle', d, r);
  },
  hit: (d, g, r) => tone(240, 70, 0.12, 0.6 * g, 'triangle', d, r),
  bad: (d, g, r) => tone(130, 90, 0.22, 0.25 * g, 'sawtooth', d, r),
  soft: (d, g, r) => tone(520, 420, 0.07, 0.2 * g, 'sine', d, r),
  bright: (d, g, r) => {
    tone(620, 760, 0.05, 0.3 * g, 'triangle', d, r);
    tone(930, 1040, 0.08, 0.22 * g, 'sine', d + 0.04, r);
  },
  poke: (d, g, r) => {
    tone(700, 900, 0.05, 0.3 * g, 'square', d, r);
    tone(900, 700, 0.1, 0.4 * g, 'triangle', d + 0.05, r);
  },
  read: (d, g, r) => {
    tone(150, 48, 0.4, 1 * g, 'sine', d, r);
    tone(880, 880, 0.18, 0.3 * g, 'triangle', d + 0.06, r);
    tone(1320, 1320, 0.3, 0.3 * g, 'triangle', d + 0.16, r);
  },
  heavyWindup: (d, g, r) => tone(180, 320, 0.16, 0.18 * g, 'triangle', d, r),
  rushTell: (d, g, r) => tone(520, 980, 0.09, 0.25 * g, 'triangle', d, r),
  parry: (d, g, r) => {
    tone(1480, 1620, 0.16, 0.35 * g, 'triangle', d, r);
    tone(2200, 1800, 0.1, 0.2 * g, 'sine', d, r);
  },
  shatter: (d, g, r) => {
    tone(1900, 320, 0.18, 0.38 * g, 'sawtooth', d, r);
    tone(680, 120, 0.14, 0.3 * g, 'square', d + 0.02, r);
  },
  throwSlam: (d, g, r) => {
    tone(130, 38, 0.32, 0.85 * g, 'sine', d, r);
    tone(210, 62, 0.14, 0.45 * g, 'triangle', d, r);
  },
  tech: (d, g, r) => {
    tone(980, 420, 0.08, 0.38 * g, 'square', d, r);
    tone(1400, 820, 0.06, 0.25 * g, 'triangle', d + 0.03, r);
  },
  reversal: (d, g, r) => {
    tone(180, 720, 0.18, 0.42 * g, 'sawtooth', d, r);
    tone(520, 120, 0.24, 0.32 * g, 'triangle', d + 0.08, r);
  },
  antiair: (d, g, r) => {
    tone(260, 860, 0.12, 0.45 * g, 'triangle', d, r);
    tone(1100, 620, 0.14, 0.28 * g, 'square', d + 0.02, r);
  },
  damage: (d, g, r) => {
    tone(190, 58, 0.18, 0.65 * g, 'sawtooth', d, r);
  },
  jumpWhoosh: (d, g, r) => tone(260, 620, 0.12, 0.18 * g, 'sine', d, r),
  whiffSwing: (d, g, r) => tone(360, 110, 0.15, 0.22 * g, 'triangle', d, r),
  offenseReady: (d, g, r) => {
    tone(660, 880, 0.09, 0.25 * g, 'triangle', d, r);
    tone(1320, 1320, 0.16, 0.18 * g, 'sine', d + 0.04, r);
  },
  gong: (d, g, r) => {
    tone(196, 192, 0.9, 0.55 * g, 'sine', d, r);
    tone(392, 384, 0.65, 0.28 * g, 'triangle', d, r);
  },
  uiClick: (d, g, r) => tone(1100, 760, 0.035, 0.16 * g, 'triangle', d, r),
  uiConfirm: (d, g, r) => {
    tone(520, 680, 0.06, 0.26 * g, 'triangle', d, r);
    tone(1040, 1180, 0.08, 0.18 * g, 'sine', d + 0.03, r);
  },
  readSuccess: (d, g, r) => {
    tone(1040, 1560, 0.14, 0.42 * g, 'triangle', d, r);
    tone(2080, 2640, 0.22, 0.3 * g, 'sine', d + 0.03, r);
  },
  readFail: (d, g, r) => {
    tone(150, 96, 0.18, 0.48 * g, 'sawtooth', d, r);
    tone(110, 72, 0.16, 0.36 * g, 'square', d, r);
  },
  gradeGain: (d, g, r) => {
    tone(780, 1040, 0.12, 0.34 * g, 'triangle', d, r);
    tone(1560, 1560, 0.14, 0.2 * g, 'sine', d + 0.02, r);
  },
  gradeNone: (d, g, r) => tone(420, 320, 0.06, 0.28 * g, 'triangle', d, r),
};

export function play(sound: Sound, opts?: PlayOptions): void {
  if (!enabled || !context) return;
  startPreload(context);
  const rate = opts?.rate ?? 1;
  const gainMul = opts?.gain ?? 1;
  const delaySec = Math.max(0, opts?.delaySec ?? 0);
  const sample = samples[sound];
  if (sample) {
    const when = context.currentTime + delaySec;
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = sample.buffer;
    source.playbackRate.value = rate;
    const targetGain = sample.normGain * sampleConfig[sound].gain * gainMul;
    gain.gain.setValueAtTime(targetGain, when);
    source.connect(gain).connect(getMasterBus(context));
    source.start(when, sample.offsetSec);
    if (opts?.maxDurationSec !== undefined && opts.maxDurationSec > 0) {
      const stopAt = when + opts.maxDurationSec;
      const fadeStart = Math.max(when, stopAt - 0.035);
      gain.gain.setValueAtTime(targetGain, fadeStart);
      gain.gain.linearRampToValueAtTime(0.0001, stopAt);
      source.stop(stopAt);
    }
    return;
  }
  fallbackSounds[sound](delaySec, gainMul, rate);
}
