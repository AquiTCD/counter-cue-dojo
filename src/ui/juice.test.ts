import { describe, expect, it } from 'vitest';
import { StageJuice } from './juice';

const hit = { trauma: 0.5, stopMs: 60, stopTarget: 'foe', flashColor: 0x112233, flashAlpha: 0.3 } as const;

describe('StageJuice', () => {
  it('holds the drawn time during a hit-stop while the real time runs on', () => {
    const juice = new StageJuice(false);
    juice.add(hit, 1000);
    expect(juice.stageProps(1030, 0)).toMatchObject({ now: 1000, realNow: 1030, hitStopTarget: 'foe' });
    expect(juice.stageProps(1060, 0)).toMatchObject({ now: 1060, realNow: 1060, hitStopTarget: null });
  });

  it('keeps the longer of two overlapping stops', () => {
    const juice = new StageJuice(false);
    juice.add({ ...hit, stopMs: 100 }, 1000);
    juice.add({ ...hit, stopMs: 20, stopTarget: 'me' }, 1010);
    expect(juice.stageProps(1050, 0)).toMatchObject({ now: 1000, hitStopTarget: 'foe' });
  });

  it('keeps the brighter flash and fades it out', () => {
    const juice = new StageJuice(false);
    juice.add(hit, 0);
    juice.add({ ...hit, flashColor: 0x445566, flashAlpha: 0.1 }, 0);
    expect(juice.stageProps(0, 0)).toMatchObject({ flashColor: 0x112233, flashAlpha: 0.3 });
    juice.decay(50);
    expect(juice.stageProps(50, 0).flashAlpha).toBeCloseTo(0.2);
    juice.decay(1000);
    expect(juice.stageProps(1050, 0).flashAlpha).toBe(0);
  });

  it('shakes with the trauma and settles', () => {
    const juice = new StageJuice(false);
    juice.add(hit, 0);
    expect(juice.stageProps(0, 0).shakeY).toBeCloseTo(0.25 * 8);
    juice.decay(1000);
    expect(juice.stageProps(0, 0)).toMatchObject({ shakeX: 0, shakeY: 0 });
  });

  it('starts over on reset, even back at time zero', () => {
    const juice = new StageJuice(false);
    juice.add({ ...hit, issen: true }, 5000);
    juice.reset();
    expect(juice.stageProps(10, 0)).toMatchObject({ now: 10, flashAlpha: 0, issenAlpha: 0, hitStopTarget: null });
  });

  it('adds nothing and stops the drawn clock when motion is reduced', () => {
    const juice = new StageJuice(true);
    juice.add({ ...hit, issen: true }, 1000);
    expect(juice.stageProps(1010, 0.8)).toMatchObject({
      now: 0,
      realNow: 0,
      impact: 0,
      flashAlpha: 0,
      issenAlpha: 0,
      hitStopTarget: null,
    });
    expect(juice.visualNow(1010)).toBe(1010);
  });
});
