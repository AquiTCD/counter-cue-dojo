import { describe, expect, test } from 'vitest';
import { sf6 } from '../packs/sf6';
import { bestChoices, counterHabits, expectedValues, initialMix, nextMix, percents, Quiz, type Mix } from './quiz';
import { mulberry32, type Rng } from './scheduler';
import type { Level, OptionId } from './types';

const level = (id: string): Level => sf6.levels.find((l) => l.id === id)!;
const intro = level('intro');
const seeds = Array.from({ length: 100 }, (_, i) => i + 1);

const total = (mix: Mix) => Object.values(mix).reduce((a, b) => a + b, 0);
const live = (mix: Mix) => Object.keys(mix).filter((habit) => mix[habit]! > 0);

/** A mix with everything on one habit, so the sampled habit is known. */
const only = (l: Level, habit: string): Mix =>
  Object.fromEntries(Object.keys(l.habitWeights).map((id) => [id, id === habit ? 1 : 0]));

/** Draws that land on the given habits in turn. */
function rigged(quiz: Quiz, habits: string[]): Rng {
  return () => {
    const habit = habits.shift()!;
    let below = 0;
    for (const [id, p] of Object.entries(quiz.mix)) {
      if (id === habit) return below + p / 2;
      below += p;
    }
    throw new Error(`unknown habit: ${habit}`);
  };
}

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

  test('takes the counters from the adaptation rules, or guard and mash without one', () => {
    expect(counterHabits(sf6, intro, 'guard', 'throw')).toEqual(['delayTech']);
    // Parry is not part of the intro level.
    expect(counterHabits(sf6, intro, 'mash', 'meaty')).toEqual(['guard', 'reversal']);
    expect(counterHabits(sf6, level('advanced'), 'fuzzyJump', 'delayed')).toEqual(['guard', 'mash']);
    // Guard and mash lose to the throw as well, so neither answers it.
    expect(counterHabits(sf6, level('advanced'), 'fuzzyJump', 'throw')).toEqual(['delayTech']);
  });

  test('never counters a meaty that caught a jump with mash, which loses to it too', () => {
    const advanced = level('advanced');
    expect(counterHabits(sf6, advanced, 'fastJump', 'meaty')).toEqual(['guard', 'parry']);
    const { parry: _, ...habitWeights } = advanced.habitWeights;
    expect(counterHabits(sf6, { ...advanced, habitWeights }, 'fastJump', 'meaty')).toEqual(['guard']);
    expect(nextMix(sf6, advanced, initialMix(advanced), 'fastJump', 'meaty').mash).toBe(0);
  });

  test('leans to the counter after the player scores', () => {
    const next = nextMix(sf6, intro, only(intro, 'guard'), 'guard', 'throw');
    expect(next).toEqual({ guard: expect.closeTo(0.3), delayTech: expect.closeTo(0.7), mash: 0, reversal: 0 });
  });

  test('drops the habit entirely after a big punish', () => {
    const next = nextMix(sf6, intro, initialMix(intro), 'delayTech', 'shimmy');
    expect(next).toEqual({ guard: expect.closeTo(0.5), delayTech: 0, mash: expect.closeTo(0.5), reversal: 0 });
  });

  test('keeps the habit that just worked for the opponent', () => {
    const next = nextMix(sf6, intro, initialMix(intro), 'reversal', 'meaty');
    expect(next.reversal).toBeCloseTo(0.6);
    expect(next.guard).toBeCloseTo((0.4 * 28) / 85);
    expect(next.mash).toBeCloseTo((0.4 * 29) / 85);
  });

  test('changes nothing when nobody scores', () => {
    const mix = initialMix(intro);
    expect(nextMix(sf6, intro, mix, 'guard', 'meaty')).toEqual(mix);
  });

  test('always adds up to one', () => {
    for (const l of sf6.levels) {
      for (const habit of Object.keys(l.habitWeights)) {
        for (const option of l.optionIds) {
          const next = nextMix(sf6, l, initialMix(l), habit, option);
          expect(total(next), `${l.id} ${habit} ${option}`).toBeCloseTo(1, 10);
          expect(Object.keys(next)).toEqual(Object.keys(l.habitWeights));
          expect(Math.min(...Object.values(next))).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });
});

describe('quiz', () => {
  test('keeps the read going: thrown, so they tech; shimmied, so they stop teching', () => {
    const quiz = new Quiz(sf6, 'intro', 1);
    const rng = rigged(quiz, ['guard', 'delayTech']);

    const thrown = quiz.choose('throw', rng);
    expect(thrown).toMatchObject({ habit: 'guard', grade: 'gain', observation: 'thrown', counters: ['delayTech'] });
    expect(thrown.after.delayTech).toBeCloseTo(0.7);
    // The table still shows what the choice was made against.
    expect(quiz.mix).toEqual(initialMix(intro));
    quiz.next();
    expect(quiz.mix).toEqual(thrown.after);
    expect(quiz.cause).toBe(thrown);
    expect(bestChoices(sf6, intro, quiz.mix)).toContain('shimmy');

    const punished = quiz.choose('shimmy', rng);
    expect(punished).toMatchObject({ habit: 'delayTech', grade: 'big' });
    quiz.next();
    expect(quiz.mix.delayTech).toBe(0);
  });

  test('ignores a second choice and a next without a choice', () => {
    const quiz = new Quiz(sf6, 'intro', 1);
    quiz.next();
    expect(quiz.turn).toBeNull();
    expect(quiz.cause).toBeNull();
    const turn = quiz.choose('throw');
    expect(quiz.choose('meaty')).toBe(turn);
  });

  test('only draws habits the opponent may actually have', () => {
    for (const l of sf6.levels) {
      for (const seed of seeds.slice(0, 20)) {
        const quiz = new Quiz(sf6, l.id, seed);
        const rng = mulberry32(seed + 1000);
        for (let step = 0; step < 100; step++) {
          const turn = quiz.choose(l.optionIds[Math.floor(rng() * l.optionIds.length)]!);
          expect(live(turn.before)).toContain(turn.habit);
          expect(total(turn.after)).toBeCloseTo(1, 10);
          quiz.next();
        }
      }
    }
  });

  test('never lets one option stay the single best', () => {
    for (const l of sf6.levels) {
      // A level only ever reaches a handful of mixes, so each is weighed once.
      const known = new Map<string, OptionId[]>();
      const bestOf = (mix: Mix): OptionId[] => {
        const key = Object.values(mix).join();
        const best = known.get(key) ?? bestChoices(sf6, l, mix);
        known.set(key, best);
        return best;
      };
      for (const seed of seeds) {
        const quiz = new Quiz(sf6, l.id, seed);
        const seen = new Set<string>();
        let previous: OptionId | null = null;
        let run = 0;
        let longest = 0;
        // Always taking the recommended option is the strongest way to try to hold the opponent still.
        for (let step = 0; step < 300; step++) {
          const best = bestOf(quiz.mix);
          const single = best.length === 1 ? best[0]! : null;
          run = single && single === previous ? run + 1 : single ? 1 : 0;
          longest = Math.max(longest, run);
          previous = single;
          seen.add(best.join());
          quiz.choose(best[0]!);
          quiz.next();
        }
        expect(seen.size, `${l.id} seed ${seed}`).toBeGreaterThan(1);
        expect(longest, `${l.id} seed ${seed}`).toBeLessThan(30);
      }
    }
  });
});

test('a shimmy that punishes a parry is a ◎: the opponent drops the parry', () => {
  const middle = level('middle');
  const after = nextMix(sf6, middle, only(middle, 'parry'), 'parry', 'shimmy');
  expect(after.parry).toBe(0);
  expect(live(after).sort()).toEqual(['guard', 'mash']);
  expect(expectedValues(sf6, middle, only(middle, 'parry')).shimmy).toBe(2);
});
