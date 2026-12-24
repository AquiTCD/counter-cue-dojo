import { mulberry32 } from './scheduler';

/** Tunable shape of the opponent's spacing wobble. Numbers are a first guess, tuned after a real playtest. */
export interface SpacingConfig {
  /** ms between target re-picks. */
  readonly retarget: readonly [number, number];
  /** ms; how fast distance eases toward its current target (exponential time constant). */
  readonly tau: number;
  /** Distance units of small, continuous jitter layered on top of the eased curve. */
  readonly noiseAmp: number;
  /** Keeps re-picked targets away from the 0/100 edges by this many units. */
  readonly margin: number;
}

export const defaultSpacingConfig: SpacingConfig = {
  retarget: [1200, 3200],
  tau: 900,
  noiseAmp: 3,
  margin: 12,
};

/** A conservative upper bound on |d/dt distanceAt|, for tests and for callers that need a speed cap. */
export function maxSpacingSpeed(config: SpacingConfig = defaultSpacingConfig): number {
  const easeSpeed = 100 / config.tau;
  // Each noise wave's slope is amp * 2*pi*freq; freqs are drawn under noiseFreqMax (see below).
  const noiseSpeed = config.noiseAmp * 2 * Math.PI * noiseFreqMax * noiseWaveCount;
  return easeSpeed + noiseSpeed;
}

const noiseWaveCount = 3;
const noiseFreqMin = 0.0007; // ~1/1400ms
const noiseFreqMax = 0.002; // ~1/500ms

interface Keyframe {
  /** ms, when this segment starts easing from `from` toward `to`. */
  at: number;
  from: number;
  to: number;
  /** ms, how long this segment lasts before the next re-pick. */
  duration: number;
}

interface NoiseWave {
  freq: number;
  phase: number;
  amp: number;
}

/**
 * A deterministic, cadence-invariant model of the opponent's distance during neutral.
 * `distanceAt(t)` is a pure function of elapsed time: calling it with any tick granularity,
 * or jumping far ahead in one call, gives the same curve. Randomness is consumed only at
 * construction (noise shape) and at each retarget event (never once per tick).
 */
export class Spacing {
  private readonly rng: () => number;
  private readonly noiseWaves: NoiseWave[];
  private keyframes: Keyframe[];

  constructor(
    seed: number,
    private readonly config: SpacingConfig = defaultSpacingConfig,
    start = 50,
  ) {
    this.rng = mulberry32((seed ^ 0x9e3779b9) >>> 0);
    this.noiseWaves = Array.from({ length: noiseWaveCount }, () => ({
      freq: noiseFreqMin + this.rng() * (noiseFreqMax - noiseFreqMin),
      phase: this.rng() * Math.PI * 2,
      amp: (config.noiseAmp * (0.6 + 0.4 * this.rng())) / noiseWaveCount,
    }));
    const to = this.drawTarget();
    this.keyframes = [{ at: 0, from: start, to, duration: this.drawGap() }];
  }

  private drawTarget(): number {
    const { margin } = this.config;
    return margin + this.rng() * (100 - margin * 2);
  }

  private drawGap(): number {
    const [min, max] = this.config.retarget;
    return min + this.rng() * (max - min);
  }

  private easedValue(kf: Keyframe, t: number): number {
    return kf.to + (kf.from - kf.to) * Math.exp(-(t - kf.at) / this.config.tau);
  }

  /** Extends the keyframe schedule, one retarget event at a time, until it covers `t`. */
  private ensureCoverage(t: number): void {
    let last = this.keyframes[this.keyframes.length - 1]!;
    while (t >= last.at + last.duration) {
      const at = last.at + last.duration;
      const from = this.easedValue(last, at);
      const to = this.drawTarget();
      last = { at, from, to, duration: this.drawGap() };
      this.keyframes.push(last);
    }
  }

  private keyframeAt(t: number): Keyframe {
    for (let i = this.keyframes.length - 1; i >= 0; i -= 1) {
      if (this.keyframes[i]!.at <= t) return this.keyframes[i]!;
    }
    return this.keyframes[0]!;
  }

  private noiseAt(t: number): number {
    return this.noiseWaves.reduce((sum, w) => sum + w.amp * Math.sin(2 * Math.PI * w.freq * t + w.phase), 0);
  }

  /** The opponent's distance at time `t` (ms since this Spacing was created), clamped to [0, 100]. */
  distanceAt(t: number): number {
    if (t < 0) return this.clamp(this.easedValue(this.keyframes[0]!, 0) + this.noiseAt(0));
    this.ensureCoverage(t);
    const kf = this.keyframeAt(t);
    return this.clamp(this.easedValue(kf, t) + this.noiseAt(t));
  }

  private clamp(v: number): number {
    return Math.max(0, Math.min(100, v));
  }
}
