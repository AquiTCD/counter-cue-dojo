import { describe, expect, it } from 'vitest';
import { defaultSpacingConfig, maxSpacingSpeed, Spacing } from './spacing';

const HORIZON = 120_000; // 2 minutes, longer than a round plus its break

function sampleAt(seed: number, times: readonly number[]): number[] {
  const spacing = new Spacing(seed);
  return times.map((t) => spacing.distanceAt(t));
}

describe('Spacing', () => {
  it('stays within [0, 100] over a long horizon, at any step size', () => {
    for (const seed of [1, 2, 3, 7, 42]) {
      const spacing = new Spacing(seed);
      for (let t = 0; t <= HORIZON; t += 137) {
        const d = spacing.distanceAt(t);
        expect(d).toBeGreaterThanOrEqual(0);
        expect(d).toBeLessThanOrEqual(100);
      }
    }
  });

  it('gives the same distanceAt(t) regardless of tick cadence', () => {
    const times: number[] = [];
    for (let t = 0; t <= HORIZON; t += 997) times.push(t);

    for (const seed of [1, 2, 3, 7, 42]) {
      // Same seed, three different "cadences": fine, coarse, and querying in a single jump.
      const fine = new Spacing(seed);
      const coarse = new Spacing(seed);
      const jump = new Spacing(seed);

      // Touch every 10ms tick first, to simulate a fast device walking the whole curve.
      for (let t = 0; t <= HORIZON; t += 10) fine.distanceAt(t);
      // Touch every ~16.67ms, an irregular 60Hz-ish cadence.
      for (let t = 0; t <= HORIZON; t += 16.6666) coarse.distanceAt(t);
      // `jump` never ticks in between at all; it only ever answers the sample points directly.

      for (const t of times) {
        const a = fine.distanceAt(t);
        const b = coarse.distanceAt(t);
        const c = jump.distanceAt(t);
        expect(a).toBeCloseTo(b, 9);
        expect(a).toBeCloseTo(c, 9);
      }
    }
  });

  it('never changes faster than the analytic speed cap', () => {
    const vmax = maxSpacingSpeed(defaultSpacingConfig);
    for (const seed of [1, 2, 3, 7, 42]) {
      const spacing = new Spacing(seed);
      let prev = spacing.distanceAt(0);
      for (let t = 1; t <= HORIZON; t += 29) {
        const d = spacing.distanceAt(t);
        expect(Math.abs(d - prev)).toBeLessThanOrEqual(vmax * 29 + 1e-9);
        prev = d;
      }
    }
  });

  it('starts near the given initial value (within the noise amplitude)', () => {
    const spacing = new Spacing(1, defaultSpacingConfig, 73);
    expect(Math.abs(spacing.distanceAt(0) - 73)).toBeLessThanOrEqual(defaultSpacingConfig.noiseAmp);
  });

  it('is stable outside the horizon it was queried at, when re-created fresh for a new round', () => {
    // A fresh Spacing per round is how Match will use this: no state carries over.
    const roundOne = new Spacing(5, defaultSpacingConfig, 50);
    roundOne.distanceAt(60_000);
    const roundTwo = new Spacing(5, defaultSpacingConfig, 50);
    expect(Math.abs(roundTwo.distanceAt(0) - 50)).toBeLessThanOrEqual(defaultSpacingConfig.noiseAmp);
  });

  it('does not miss retarget events when one call jumps across many of them at once', () => {
    const seed = 11;
    const checkpoints = [1000, 20_000, 60_000, 90_000, HORIZON]; // many retargets apart (retarget max is 3200ms)

    const stepwise = new Spacing(seed);
    const stepwiseSamples = checkpoints.map((checkpoint) => {
      for (let t = 0; t < checkpoint; t += 50) stepwise.distanceAt(t);
      return stepwise.distanceAt(checkpoint);
    });

    const bigJump = new Spacing(seed);
    // Each call below jumps straight to the checkpoint, crossing many retarget events at once.
    const jumpSamples = checkpoints.map((checkpoint) => bigJump.distanceAt(checkpoint));

    expect(jumpSamples).toEqual(stepwiseSamples);
  });

  it('is reproducible: same seed gives the same full sequence', () => {
    const times = [0, 500, 1500, 10_000, 59_999];
    expect(sampleAt(9, times)).toEqual(sampleAt(9, times));
  });

  it('gives different sequences for different seeds', () => {
    const times = [0, 500, 1500, 10_000, 59_999];
    expect(sampleAt(1, times)).not.toEqual(sampleAt(2, times));
  });
});
