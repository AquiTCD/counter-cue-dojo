import { expect, test } from 'vitest';
import { sf6 } from '../packs/sf6';
import { rivalAction } from './text';

const seen = sf6.habits.flatMap((habit) =>
  sf6.options.map(({ id: option }) => ({ habit, option, ...sf6.matrix[habit.id]![option] })),
);

test('a landed throw does not name a habit, since several lose to it alike', () => {
  const thrown = seen.filter((s) => s.observation === 'thrown').map((s) => s.habit.id);
  expect(thrown).toEqual(['guard', 'mash', 'fuzzyMash', 'fuzzyJump']);
  expect(rivalAction('throw', 'thrown')).toMatchObject({ ja: '相手：投げられた！', short: '投げられた' });
});

test('a counter hit is captioned by what the strike caught', () => {
  expect(rivalAction('meaty', 'counterHit')).toMatchObject({ ja: '相手：最速暴れ！', short: '最速暴れ' });
  // The fuzzy tech and the fuzzy mash get hit alike.
  expect(rivalAction('delayed', 'counterHit')).toMatchObject({ ja: '相手：ファジー行動！', short: 'ファジー行動' });
});

test('a caption never names a habit the opponent does not have', () => {
  for (const { habit, option, observation } of seen) {
    const { short } = rivalAction(option, observation)!;
    // ガード is what a blocked strike looks like, whatever the opponent does after it.
    const named = sf6.habits.find((h) => h.label === short && h.id !== 'guard');
    if (named) expect(named.label, `${habit.id} x ${option}`).toBe(habit.label);
  }
});
