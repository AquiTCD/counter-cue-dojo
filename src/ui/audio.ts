export type Sound = 'clapper' | 'taiko' | 'hit' | 'bad' | 'read' | 'soft' | 'poke' | 'bright';

let context: AudioContext | null = null;
let enabled = true;

export function setSoundEnabled(on: boolean): void {
  enabled = on;
}

/** Must run from a user gesture: browsers start audio suspended, iOS again after backgrounding. */
export function unlockAudio(): void {
  context ??= new AudioContext();
  if (context.state !== 'running') void context.resume();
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

const sounds: Record<Sound, () => void> = {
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
  // The everyday "you read that right" confirmation: brighter and a touch longer than `soft` (a
  // neutral non-event like a guarded keisei), but well under `poke`/`read` so the rarer wins
  // still stand out.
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
};

export function play(sound: Sound): void {
  if (enabled) sounds[sound]();
}
