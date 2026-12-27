import { describe, expect, test } from 'vitest';
import { observationLabels, sf6 } from '../packs/sf6';
import { advise, bestOptions, candidates, cellOf, habitsShowing, judge, readRate, type Observed, type Verdict } from './judge';
import { dealHabits, mulberry32, pickSlot, slotsFor } from './scheduler';
import type { Level, OptionId } from './types';

const intro = sf6.levels[0]!;
const seen = (habit: string, option: OptionId): Observed => ({
  option,
  observation: cellOf(sf6, habit, option).observation,
});

describe('pack data', () => {
  test.each(sf6.levels)('$id: every cell exists and is labelled', (level) => {
    for (const habit of Object.keys(level.habitWeights)) {
      expect(sf6.habits.some((h) => h.id === habit)).toBe(true);
      for (const option of sf6.options) {
        expect(observationLabels[cellOf(sf6, habit, option.id).observation]).toBeDefined();
      }
    }
  });

  test.each(sf6.levels)('$id: no option is never better than another', (level) => {
    const rank = { loss: -1, none: 0, gain: 1, big: 2 };
    const habits = Object.keys(level.habitWeights);
    const column = (o: OptionId) => habits.map((h) => rank[cellOf(sf6, h, o).grade]);
    for (const a of level.optionIds) {
      for (const b of level.optionIds) {
        if (a !== b) expect(column(a).some((v, i) => v > column(b)[i]!)).toBe(true);
      }
    }
  });

  test('one option and observation never carry two grades', () => {
    for (const { id } of sf6.options) {
      const grades = new Map<string, string>();
      for (const habit of sf6.habits) {
        const cell = cellOf(sf6, habit.id, id);
        expect(grades.get(cell.observation) ?? cell.grade).toBe(cell.grade);
        grades.set(cell.observation, cell.grade);
      }
    }
  });
});

describe('judge', () => {
  test('first shimmy that lands is only luck', () => {
    expect(judge(sf6, intro, [], 'delayTech', 'shimmy')).toBe('lucky');
  });

  test('first attack is a probe', () => {
    expect(judge(sf6, intro, [], 'guard', 'throw')).toBe('probe');
  });

  test('throw, get teched, then shimmy is a read', () => {
    expect(judge(sf6, intro, [seen('delayTech', 'throw')], 'delayTech', 'shimmy')).toBe('read');
  });

  test('ignoring what was seen is a miss', () => {
    expect(judge(sf6, intro, [seen('delayTech', 'throw')], 'delayTech', 'throw')).toBe('miss');
  });

  test('covering both remaining habits without risk is safe', () => {
    const history = [seen('guard', 'throw')];
    expect(candidates(sf6, intro, history)).toEqual(['guard', 'mash']);
    expect(judge(sf6, intro, history, 'guard', 'throw')).toBe('safe');
  });

  test('shimmy that lands without enough evidence is luck', () => {
    const history = [seen('delayTech', 'meaty')];
    expect(judge(sf6, intro, history, 'delayTech', 'shimmy')).toBe('lucky');
  });

  test('read rate ignores decisions made with nothing seen', () => {
    expect(readRate([{ verdict: 'probe', informed: false }])).toBeNull();
    expect(
      readRate([
        { verdict: 'probe', informed: false },
        { verdict: 'read', informed: true },
        { verdict: 'miss', informed: true },
      ]),
    ).toBe(0.5);
  });
});

/** Plays many matches and returns the overall read rate of a strategy. */
function simulate(level: Level, choose: (history: Observed[]) => OptionId): number {
  const rng = mulberry32(7);
  const decisions: { verdict: Verdict; informed: boolean }[] = [];
  for (let game = 0; game < 2000; game++) {
    const slots = slotsFor(sf6, 3);
    const habits = dealHabits(sf6, level, slots, rng);
    const histories: Record<string, Observed[]> = {};
    const shown: string[] = [];
    for (let i = 0; i < 15; i++) {
      const slot = pickSlot(slots, shown, rng);
      shown.push(slot.id);
      const history = (histories[slot.id] ??= []);
      const habit = habits[slot.id]!;
      const option = choose(history);
      decisions.push({ verdict: judge(sf6, level, history, habit, option), informed: history.length > 0 });
      history.push(seen(habit, option));
    }
  }
  return readRate(decisions)!;
}

describe('balance', () => {
  const reader = (history: Observed[]): OptionId => {
    const pool = candidates(sf6, intro, history);
    const common = intro.optionIds.filter((o) => pool.every((h) => bestOptions(sf6, intro, h).includes(o)));
    if (common[0]) return common[0];
    // A safe choice must avoid every loss and still be able to pay off.
    const safe = intro.optionIds.filter(
      (o) =>
        o !== 'shimmy' &&
        pool.every((h) => cellOf(sf6, h, o).grade !== 'loss') &&
        pool.some((h) => cellOf(sf6, h, o).grade !== 'none'),
    );
    return safe[0] ?? 'meaty';
  };

  test('a player who remembers and reads scores at least 90%', () => {
    expect(simulate(intro, reader)).toBeGreaterThanOrEqual(0.9);
  });

  test('shimmy spam stays at 55% or below', () => {
    expect(simulate(intro, () => 'shimmy')).toBeLessThanOrEqual(0.55);
  });

  test('dealt habits never share one answer', () => {
    const rng = mulberry32(1);
    for (let i = 0; i < 500; i++) {
      const habits = Object.values(dealHabits(sf6, intro, slotsFor(sf6, 1), rng));
      const shared = intro.optionIds.filter((o) => habits.every((h) => bestOptions(sf6, intro, h).includes(o)));
      expect(shared).toEqual([]);
    }
  });

  test('the same slot never appears three times running', () => {
    const rng = mulberry32(3);
    const shown: string[] = [];
    for (let i = 0; i < 2000; i++) shown.push(pickSlot(slotsFor(sf6, 3), shown, rng).id);
    expect(shown.join('')).not.toMatch(/(.)\1\1/);
  });
});

describe('advise', () => {
  test('accepts anything before anything is seen', () => {
    expect(advise(sf6, intro, [])).toEqual(intro.optionIds);
  });

  test('gives the answer once the habit is known', () => {
    expect(advise(sf6, intro, [{ option: 'throw', observation: 'teched' }])).toEqual(['shimmy']);
  });

  test('suggests the safe cover while two habits remain', () => {
    // Guard or mash: neither a meaty strike nor a throw can lose.
    expect(advise(sf6, intro, [{ option: 'throw', observation: 'thrown' }])).toEqual(['meaty', 'throw']);
    expect(advise(sf6, intro, [{ option: 'meaty', observation: 'blocked' }])).toEqual(['throw']);
  });
});

describe('what an opening reaction says about the habit', () => {
  const [intro, , advanced] = sf6.levels as [Level, Level, Level];

  test('names the one habit that answers a meaty that way', () => {
    expect(habitsShowing(sf6, intro, 'meaty', cellOf(sf6, 'mash', 'meaty').observation)).toEqual(['mash']);
  });

  test('lists every habit of the level when the reaction does not tell them apart', () => {
    const { observation } = cellOf(sf6, 'guard', 'meaty');
    expect(habitsShowing(sf6, intro, 'meaty', observation)).toEqual(['guard', 'delayTech']);
    expect(habitsShowing(sf6, advanced, 'meaty', observation)).toEqual(['guard', 'delayTech', 'fuzzyMash', 'fuzzyJump']);
  });
});
