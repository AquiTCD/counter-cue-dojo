import { describe, expect, test } from 'vitest';
import { cellOf, switchWeights } from '../core/judge';
import { sf6 } from './sf6';

describe('a custom set of habits', () => {
  test('never pins a fast jump the meaty strike keeps beating', () => {
    const ids = sf6.habits.map((habit) => habit.id);
    for (let bits = 0; bits < 1 << ids.length; bits++) {
      const chosen = ids.filter((_, i) => bits & (1 << i));
      // With nothing the meaty strike fails against, the set is refused anyway.
      if (!chosen.includes('fastJump') || chosen.every((id) => ['gain', 'big'].includes(cellOf(sf6, id, 'meaty').grade))) continue;
      const level = { ...sf6.levels.at(-1)!, habitWeights: Object.fromEntries(chosen.map((id) => [id, 1])) };
      expect(Object.keys(switchWeights(sf6, level, 'fastJump', 'meaty')), chosen.join()).not.toEqual([]);
    }
  });
});
