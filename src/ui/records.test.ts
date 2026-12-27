import { expect, test } from 'vitest';
import type { DrillCondition, MatchCondition } from '../storage';
import { chartX, chartY, conditionLabel, habitTrail, pickCondition } from './records';

const intro: MatchCondition = { kind: 'match', levelId: 'intro', rounds: 2, tempo: 'slow', packVersion: 3, hints: true };
const drill: DrillCondition = {
  kind: 'drill',
  mode: 'memory',
  preset: 'basic',
  levelId: 'middle',
  packVersion: 3,
  cheatSheet: false,
};
const series = [
  { condition: intro, lastPlayedAt: '2026-01-02T00:00:00Z' },
  { condition: drill, lastPlayedAt: '2026-01-03T00:00:00Z' },
];

test('conditions that split a series are told apart in words', () => {
  expect(conditionLabel(intro, 3)).toEqual({ title: '実戦・入門', detail: '2戦・遅い・ヒントあり' });
  expect(conditionLabel({ ...intro, hints: false }, 3).detail).toBe('2戦・遅い・ヒントなし');
  expect(conditionLabel({ ...intro, levelId: 'middle', hints: false }, 3).detail).toBe('2戦・遅い');
  expect(conditionLabel(drill, 3)).toEqual({ title: '記憶連戦・中級', detail: '初級セット・カンペなし' });
  expect(conditionLabel({ ...drill, mode: 'reflex' }, 3)).toEqual({ title: '型打ち・中級', detail: '初級セット' });
  expect(conditionLabel(intro, 4).detail).toBe('2戦・遅い・ヒントあり・旧版');
});

test('the preferred condition wins, otherwise the one played last', () => {
  expect(pickCondition(series, intro)).toBe(intro);
  expect(pickCondition(series)).toBe(drill);
  // A run that was not recorded has no series to show.
  expect(pickCondition(series, { ...intro, rounds: 3 })).toBe(drill);
  expect(pickCondition([], intro)).toBeNull();
});

test('a single run sits in the middle and a series spans the width', () => {
  expect(chartX(0, 1, 10, 110)).toBe(60);
  expect([0, 1, 2].map((i) => chartX(i, 3, 10, 110))).toEqual([10, 60, 110]);
  expect([0, 0.5, 1].map((rate) => chartY(rate, 20, 120))).toEqual([120, 70, 20]);
});

test('a long chain of habits keeps only the latest ones', () => {
  expect(habitTrail(['a', 'b', 'c'])).toEqual(['a', 'b', 'c']);
  expect(habitTrail(['a', 'b', 'c', 'd', 'e'])).toEqual(['…', 'c', 'd', 'e']);
});
