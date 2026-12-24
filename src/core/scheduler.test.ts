import { describe, expect, it } from 'vitest';
import { mulberry32, nextTaskGap, taskGapByTempo } from './scheduler';

describe('nextTaskGap', () => {
  it('stays within [base.min, long.max] for every draw, and leans long roughly longChance of the time', () => {
    for (const tempo of ['fast', 'slow'] as const) {
      const cfg = taskGapByTempo[tempo];
      const rng = mulberry32(777);
      const n = 10_000;
      let longCount = 0;
      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < n; i++) {
        const gap = nextTaskGap(rng, tempo);
        min = Math.min(min, gap);
        max = Math.max(max, gap);
        if (gap > cfg.base[1]) longCount += 1;
      }
      expect(min).toBeGreaterThanOrEqual(cfg.base[0]);
      expect(max).toBeLessThanOrEqual(cfg.long[1]);
      expect(Math.abs(longCount / n - cfg.longChance)).toBeLessThan(0.02);
    }
  });

  it('is deterministic for a given rng stream', () => {
    const gaps = (seed: number) => {
      const rng = mulberry32(seed);
      return Array.from({ length: 20 }, () => nextTaskGap(rng, 'fast'));
    };
    expect(gaps(5)).toEqual(gaps(5));
  });
});
