import { describe, expect, it } from 'vitest';
import { mulberry32 } from './scheduler';
import { canKeisei, keiseiCooldown, keiseiCooldownAfterTask, pickTaskKind, taskWeights } from './neutral';

describe('canKeisei', () => {
  it('refuses while a task is on screen, however much time has passed', () => {
    expect(canKeisei(100_000, true, -Infinity, -Infinity)).toBe(false);
  });

  it('refuses right after a task ends', () => {
    const taskEndedAt = 1000;
    expect(canKeisei(taskEndedAt + keiseiCooldownAfterTask - 1, false, taskEndedAt, -Infinity)).toBe(false);
  });

  it('refuses right after the previous keisei', () => {
    const lastKeiseiAt = 1000;
    expect(canKeisei(lastKeiseiAt + keiseiCooldown - 1, false, -Infinity, lastKeiseiAt)).toBe(false);
  });

  it('allows a fresh poke once no task is shown and both cooldowns have passed', () => {
    const taskEndedAt = 1000;
    const lastKeiseiAt = 1000;
    const now = Math.max(taskEndedAt + keiseiCooldownAfterTask, lastKeiseiAt + keiseiCooldown);
    expect(canKeisei(now, false, taskEndedAt, lastKeiseiAt)).toBe(true);
  });
});

describe('pickTaskKind with allowed kinds', () => {
  it('only picks allowed kinds, with one draw either way', () => {
    const rng = mulberry32(5);
    const picked = new Set(Array.from({ length: 500 }, () => pickTaskKind(rng, 50, ['jump', 'whiff'])));
    expect([...picked].sort()).toEqual(['jump', 'whiff']);
    const a = mulberry32(9);
    const b = mulberry32(9);
    pickTaskKind(a, 50, ['rush']);
    pickTaskKind(b, 50);
    expect(a()).toBe(b());
  });

  it('treats an empty or invalid list as all kinds', () => {
    for (const allowed of [[], ['nope' as never]]) {
      const a = mulberry32(3);
      const b = mulberry32(3);
      for (let i = 0; i < 50; i++) expect(pickTaskKind(a, 50, allowed)).toBe(pickTaskKind(b, 50));
    }
  });
});

describe('taskWeights', () => {
  it('fixes known values at distance 0, 50 and 100 (regression)', () => {
    const expectClose = (actual: ReturnType<typeof taskWeights>, expected: ReturnType<typeof taskWeights>) => {
      expect(actual.jump).toBeCloseTo(expected.jump, 9);
      expect(actual.rush).toBeCloseTo(expected.rush, 9);
      expect(actual.whiff).toBeCloseTo(expected.whiff, 9);
    };
    expectClose(taskWeights(0), { jump: 0.72, rush: 0.72, whiff: 0.12 });
    expectClose(taskWeights(50), { jump: 0.42, rush: 0.42, whiff: 0.57 });
    expectClose(taskWeights(100), { jump: 0.12, rush: 0.12, whiff: 1.02 });
  });

  it('keeps jump/rush non-increasing and whiff non-decreasing as distance grows', () => {
    let prevClose = Infinity;
    let prevFar = -Infinity;
    for (let d = 0; d <= 100; d += 5) {
      const w = taskWeights(d);
      expect(w.jump).toBeLessThanOrEqual(prevClose + 1e-9);
      expect(w.rush).toBeLessThanOrEqual(prevClose + 1e-9);
      expect(w.whiff).toBeGreaterThanOrEqual(prevFar - 1e-9);
      prevClose = Math.min(w.jump, w.rush);
      prevFar = w.whiff;
    }
  });

  it('never drops any kind down to a zero weight, at any distance', () => {
    for (let d = 0; d <= 100; d += 5) {
      const w = taskWeights(d);
      expect(w.jump).toBeGreaterThan(0);
      expect(w.rush).toBeGreaterThan(0);
      expect(w.whiff).toBeGreaterThan(0);
    }
  });

  it('samples close to the theoretical weights at distance 10 and 90', () => {
    for (const distance of [10, 90]) {
      const rng = mulberry32(1234);
      const counts = { jump: 0, rush: 0, whiff: 0 };
      const n = 5000;
      for (let i = 0; i < n; i++) counts[pickTaskKind(rng, distance)] += 1;
      const w = taskWeights(distance);
      const total = w.jump + w.rush + w.whiff;
      for (const kind of ['jump', 'rush', 'whiff'] as const) {
        const observed = counts[kind] / n;
        const expected = w[kind] / total;
        expect(Math.abs(observed - expected)).toBeLessThan(0.03);
      }
    }
  });
});
