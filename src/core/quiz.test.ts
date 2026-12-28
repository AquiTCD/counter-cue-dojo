import { describe, expect, test } from 'vitest';
import { sf6 } from '../packs/sf6';
import { switchWeights } from './judge';
import { bestChoices, expectedValues, forecast, initialMix, percents, type Mix } from './quiz';
import type { Level } from './types';

const level = (id: string): Level => sf6.levels.find((l) => l.id === id)!;
const intro = level('intro');

const total = (mix: Mix) => Object.values(mix).reduce((a, b) => a + b, 0);

/** A mix with everything on one habit, so what one habit does stands out. */
const only = (l: Level, habit: string): Mix =>
  Object.fromEntries(Object.keys(l.habitWeights).map((id) => [id, id === habit ? 1 : 0]));

describe('the opponent mix', () => {
  test('starts from the normalised weights of the level', () => {
    for (const l of sf6.levels) {
      const mix = initialMix(l);
      expect(Object.keys(mix)).toEqual(Object.keys(l.habitWeights));
      expect(total(mix)).toBeCloseTo(1);
    }
    expect(initialMix(intro).guard).toBeCloseTo(0.28);
  });

  test('weighs each option by what it wins and loses', () => {
    const values = expectedValues(sf6, intro, initialMix(intro));
    expect(Object.keys(values)).toEqual(intro.optionIds);
    // mash is worth 2, the reversal costs 1.
    expect(values.meaty).toBeCloseTo(0.29 * 2 - 0.15);
    expect(values.throw).toBeCloseTo(0.28 + 0.29 - 0.15);
    expect(values.shimmy).toBeCloseTo(0.28 * 2 - 0.29 + 0.15 * 2);
  });

  test('marks every option that ties at the precision shown', () => {
    expect(bestChoices(sf6, intro, initialMix(intro))).toEqual(['shimmy']);
    expect(bestChoices(sf6, intro, only(intro, 'reversal'))).toEqual(['shimmy']);
    expect(bestChoices(sf6, intro, only(intro, 'guard'))).toEqual(['throw']);
    // 0.43 and 0.42 both read as 0.4 on screen.
    const mix: Mix = { guard: 0.28, delayTech: 0.28, mash: 0.29, reversal: 0.15 };
    const values = expectedValues(sf6, intro, mix);
    expect(values.meaty).not.toBeCloseTo(values.throw!);
    expect(bestChoices(sf6, { ...intro, optionIds: ['meaty', 'throw'] }, mix)).toEqual(['meaty', 'throw']);
  });

  test('rounds the shares so they add up to 100', () => {
    expect(Object.values(percents({ a: 1 / 3, b: 1 / 3, c: 1 / 3 }))).toEqual([34, 33, 33]);
    for (const l of sf6.levels) {
      expect(total(percents(initialMix(l)))).toBe(100);
    }
  });

  test('takes the counters from the adaptation rules', () => {
    expect(switchWeights(sf6, intro, 'guard', 'throw')).toEqual({ delayTech: 1 });
    // Parry is not part of the intro level.
    expect(switchWeights(sf6, intro, 'mash', 'meaty')).toEqual({ guard: 1, reversal: 1 });
    expect(switchWeights(sf6, level('advanced'), 'fuzzyJump', 'delayed')).toEqual({ guard: 1, parry: 1 });
    // Kept up for good, the throw is mostly jumped and now and then teched.
    expect(switchWeights(sf6, level('advanced'), 'guard', 'throw')).toEqual({ fastJump: 4, delayTech: 1 });
  });

  test('never counters a meaty that caught a jump with mash, which loses to it too', () => {
    const advanced = level('advanced');
    expect(switchWeights(sf6, advanced, 'fastJump', 'meaty')).toEqual({ guard: 2, parry: 1 });
    const { parry: _, ...habitWeights } = advanced.habitWeights;
    expect(switchWeights(sf6, { ...advanced, habitWeights }, 'fastJump', 'meaty')).toEqual({ guard: 2 });
    expect(forecast(sf6, advanced, only(advanced, 'fastJump'), 'meaty').mash).toBe(0);
  });
});

describe('the forecast for keeping one option up', () => {
  test('moves most of a habit it beats to the counters, and all of one it punishes', () => {
    expect(forecast(sf6, intro, only(intro, 'guard'), 'throw')).toEqual({
      guard: expect.closeTo(0.3),
      delayTech: expect.closeTo(0.7),
      mash: 0,
      reversal: 0,
    });
    expect(forecast(sf6, intro, only(intro, 'delayTech'), 'shimmy')).toEqual({
      guard: expect.closeTo(0.5),
      delayTech: 0,
      mash: expect.closeTo(0.5),
      reversal: 0,
    });
  });

  test('splits what moves by how likely each counter is', () => {
    const advanced = level('advanced');
    const after = forecast(sf6, advanced, only(advanced, 'guard'), 'throw');
    expect(after.guard).toBeCloseTo(0.3);
    expect(after.fastJump).toBeCloseTo(0.7 * 0.8);
    expect(after.delayTech).toBeCloseTo(0.7 * 0.2);
  });

  test('moves every beaten habit at once and leaves the others their share', () => {
    // The shimmy punishes the tech and the reversal (0.43 together); guard and mash split what they leave.
    expect(forecast(sf6, intro, initialMix(intro), 'shimmy')).toEqual({
      guard: expect.closeTo(0.28 + 0.215),
      delayTech: expect.closeTo(0),
      mash: expect.closeTo(0.29 + 0.215),
      reversal: expect.closeTo(0),
    });
  });

  test('changes nothing where the option beats nobody', () => {
    for (const habit of ['guard', 'reversal']) {
      expect(forecast(sf6, intro, only(intro, habit), 'meaty')).toEqual(only(intro, habit));
    }
  });

  test('leaves the mix it was given alone', () => {
    const mix = initialMix(intro);
    forecast(sf6, intro, mix, 'throw');
    expect(mix).toEqual(initialMix(intro));
  });

  test('always adds up to one, however often it is applied', () => {
    for (const l of sf6.levels) {
      for (const first of l.optionIds) {
        for (const second of l.optionIds) {
          const next = forecast(sf6, l, forecast(sf6, l, initialMix(l), first), second);
          expect(total(next), `${l.id} ${first} ${second}`).toBeCloseTo(1, 10);
          expect(Object.keys(next)).toEqual(Object.keys(l.habitWeights));
          expect(Math.min(...Object.values(next))).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  test('makes an option worth less the longer it is kept up', () => {
    for (const l of sf6.levels) {
      for (const option of l.optionIds) {
        const before = expectedValues(sf6, l, initialMix(l))[option]!;
        const after = expectedValues(sf6, l, forecast(sf6, l, initialMix(l), option))[option]!;
        expect(after, `${l.id} ${option}`).toBeLessThan(before);
      }
    }
  });

  test('never leaves the recommended option the only best one for long', () => {
    for (const l of sf6.levels) {
      let mix = initialMix(l);
      let run = 0;
      for (let step = 0; step < 50; step++) {
        const best = bestChoices(sf6, l, mix);
        mix = forecast(sf6, l, mix, best[0]!);
        run = bestChoices(sf6, l, mix).join() === best.join() ? run + 1 : 0;
        expect(run, `${l.id} step ${step}`).toBeLessThan(3);
      }
    }
  });
});
