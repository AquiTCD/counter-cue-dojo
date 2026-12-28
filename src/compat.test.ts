import { expect, test } from 'vitest';
import { sf6 } from './packs/sf6';
import { hasUnusableData, listConditions, type MatchCondition, type Store } from './storage';
import { conditionLabel } from './ui/records';

const condition: MatchCondition = {
  kind: 'match',
  levelId: 'intro',
  rounds: 2,
  tempo: 'slow',
  packVersion: sf6.version - 1,
  hints: false,
};
const entry = { runId: 'a', playedAt: '2026-01-01T00:00:00.000Z', readRate: 0.5, neutralRate: 0.8 };
const stored = (series: unknown): Store => ({
  getItem: (key) => (key === 'ccd.v1.history' ? JSON.stringify(series) : null),
  setItem: () => {},
});

test('records from earlier rules are still readable, so they are kept and marked', () => {
  const store = stored([{ condition, entries: [entry] }]);
  expect(hasUnusableData(store)).toBe(false);
  expect(listConditions(store)).toEqual([condition]);
  expect(conditionLabel(condition).detail).toContain('旧版');
  expect(conditionLabel({ ...condition, packVersion: sf6.version }).detail).not.toContain('旧版');
});

test('records the app cannot read still ask to be deleted', () => {
  expect(hasUnusableData(stored([{ condition: { ...condition, packVersion: 'x' }, entries: [entry] }]))).toBe(true);
});
