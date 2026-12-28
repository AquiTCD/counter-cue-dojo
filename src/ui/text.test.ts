import { expect, test } from 'vitest';
import { sf6 } from '../packs/sf6';
import { drillBadge, rivalAction } from './text';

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

test('the drill badge never calls a loss correct', () => {
  const record = { verdict: 'read', grade: 'big', correct: true } as const;
  expect(drillBadge(record)).toBe('正解！');
  expect(drillBadge({ ...record, verdict: 'foresee' })).toBe('先読み！');
  expect(drillBadge({ verdict: 'safe', grade: 'none', correct: true })).toBe('正解！');
  expect(drillBadge({ verdict: 'safe', grade: 'loss', correct: false })).toBe('判断は妥当・相手が変化');
  expect(drillBadge({ verdict: 'miss', grade: 'loss', correct: false })).toBe('最適逃し');
  expect(drillBadge({ verdict: 'timeout', grade: 'loss', correct: false })).toBe('時間切れ');
  expect(drillBadge({ verdict: 'miss', grade: 'loss', correct: false, shimmyFailed: 'late' })).toBe('確反ミス');
});
