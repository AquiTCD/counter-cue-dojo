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
  | 'rushTell';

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
};

let context: AudioContext | null = null;
let enabled = true;
let preloadStarted = false;
const samples: Partial<Record<Sound, LoadedSample>> = {};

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
  context ??= new AudioContext();
  if (context.state !== 'running') void context.resume();
  startPreload(context);
}

function tone(from: number, to: number, duration: number, gain: number, type: OscillatorType, delay = 0): void {
  if (!context) return;
  const start = context.currentTime + delay;
  const osc = context.createOscillator();
  const amp = context.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, start);
  osc.frequency.exponentialRampToValueAtTime(to, start + duration);
  amp.gain.setValueAtTime(gain, start);
  amp.gain.exponentialRampToValueAtTime(0.001, start + duration);
  osc.connect(amp).connect(context.destination);
  osc.start(start);
  osc.stop(start + duration);
}

const fallbackSounds: Record<Sound, () => void> = {
  clapper: () => {
    tone(1800, 1400, 0.06, 0.35, 'square');
    tone(1800, 1400, 0.06, 0.35, 'square', 0.14);
  },
  taiko: () => {
    tone(150, 48, 0.35, 0.9, 'sine');
    tone(320, 90, 0.08, 0.4, 'triangle');
  },
  hit: () => tone(240, 70, 0.12, 0.6, 'triangle'),
  bad: () => tone(130, 90, 0.22, 0.25, 'sawtooth'),
  soft: () => tone(520, 420, 0.07, 0.2, 'sine'),
  bright: () => {
    tone(620, 760, 0.05, 0.3, 'triangle');
    tone(930, 1040, 0.08, 0.22, 'sine', 0.04);
  },
  poke: () => {
    tone(700, 900, 0.05, 0.3, 'square');
    tone(900, 700, 0.1, 0.4, 'triangle', 0.05);
  },
  read: () => {
    tone(150, 48, 0.4, 1, 'sine');
    tone(880, 880, 0.18, 0.3, 'triangle', 0.06);
    tone(1320, 1320, 0.3, 0.3, 'triangle', 0.16);
  },
  heavyWindup: () => tone(180, 320, 0.16, 0.18, 'triangle'),
  rushTell: () => {
    tone(520, 980, 0.09, 0.25, 'triangle');
  },
};

export function play(sound: Sound): void {
  if (!enabled) return;
  if (!context) return;
  startPreload(context);
  const sample = samples[sound];
  if (sample) {
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = sample.buffer;
    gain.gain.value = sample.normGain * sampleConfig[sound].gain;
    source.connect(gain).connect(context.destination);
    source.start(0, sample.offsetSec);
    return;
  }
  fallbackSounds[sound]();
}
