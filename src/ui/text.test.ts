import { expect, test } from 'vitest';
import { sf6 } from '../packs/sf6';
import { rivalActionLabels } from './text';

test('a landed throw does not name a habit, since several lose to it alike', () => {
  const thrown = sf6.habits.filter((h) => sf6.matrix[h.id]!.throw.observation === 'thrown').map((h) => h.id);
  expect(thrown).toEqual(['guard', 'mash', 'fuzzyMash', 'fuzzyJump']);
  expect(rivalActionLabels.thrown).toMatchObject({ ja: '相手：投げられた！', short: '投げられた' });
});
