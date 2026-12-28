import { expect, test } from 'vitest';
import { advise, bestOptions } from '../core/judge';
import { sf6 } from './sf6';

const middle = sf6.levels.find((l) => l.id === 'middle')!;

test('waiting out a parry is as good as throwing it', () => {
  expect(bestOptions(sf6, middle, 'parry')).toEqual(['throw', 'shimmy']);
  expect(sf6.matrix.parry!.shimmy).toEqual({ grade: 'big', observation: 'parryWhiff' });
  // A blocked delayed strike could be a parry or a jump-free miss; the shimmy covers both.
  expect(advise(sf6, middle, [{ option: 'delayed', observation: 'parried' }])).toEqual(['throw', 'shimmy']);
  // A changed matrix is a new series in the records.
  expect(sf6.version).toBe(5);
});

test('a delayed defence is called fuzzy, a delayed attack is not', () => {
  const names = [...sf6.habits, ...sf6.options].map(({ id, label }) => [id, label]);
  expect(Object.fromEntries(names)).toMatchObject({
    delayTech: 'ファジー投げ抜け',
    fuzzyMash: 'ファジー暴れ',
    fuzzyJump: 'ファジージャンプ',
    delayed: '遅らせ打撃',
  });
});
