import { expect, test } from 'vitest';
import type { DrillCondition, MatchCondition } from '../storage';
import { chartX, chartY, conditionLabel, habitTrail, newestFirst, pickCondition, resultStatus, runNotices, unsavedReason } from './records';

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
  // The level fixes the length and tempo of current records, so they are not repeated.
  expect(conditionLabel(intro, 3)).toEqual({ title: '実戦・入門', detail: 'ヒントあり' });
  expect(conditionLabel({ ...intro, hints: false }, 3).detail).toBe('ヒントなし');
  expect(conditionLabel({ ...intro, levelId: 'middle', hints: false }, 3).detail).toBe('');
  expect(conditionLabel(drill, 3)).toEqual({ title: '記憶連戦・中級', detail: '初級セット・カンペなし' });
  expect(conditionLabel({ ...drill, mode: 'reflex' }, 3)).toEqual({ title: '型打ち・中級', detail: '初級セット' });
  expect(conditionLabel(intro, 4).detail).toBe('2本・ゆっくり・ヒントあり・旧版');
  expect(conditionLabel({ ...intro, levelId: 'expert', rounds: 3, tempo: 'fast' }, 4).detail).toBe('3本・速い・旧版');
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

test('the list runs from the condition played last', () => {
  expect(newestFirst(series).map((s) => s.condition)).toEqual([drill, intro]);
});

test('a run that was not saved is not passed off as part of the chart', () => {
  const run = { condition: intro, unsaved: 'unofficial' as const };
  const unsaved = '今回は参考記録（または無効試合）のため、推移に含まれません。';
  // Older records of the same condition are on screen, so it has to be said even then.
  expect(runNotices(run, series, false)).toEqual([unsaved]);
  expect(runNotices({ condition: intro, unsaved: 'noReadRate' }, series, false)).toEqual([
    '今回は読み率が出ていないため、推移に含まれません。',
  ]);
  expect(runNotices(run, [], false)).toEqual([unsaved]);
  expect(runNotices({ condition: intro, unsaved: 'interrupted' }, series, false)).toEqual([
    '今回は選択中の中断が3回以上あり参考記録になったため、推移に含まれません。',
  ]);
});

test('the reason a match was not saved tells interruptions from a pause by hand', () => {
  const official = { voided: false, interruptedTooOften: false, official: true };
  expect(unsavedReason(official)).toBe('noReadRate');
  expect(unsavedReason({ ...official, official: false })).toBe('unofficial');
  const interrupted = { ...official, official: false, interruptedTooOften: true };
  expect(unsavedReason(interrupted)).toBe('interrupted');
  expect(unsavedReason({ ...interrupted, voided: true })).toBe('unofficial');
});

test('the result says why a match is not a record', () => {
  const official = { voided: false, interruptedTooOften: false, official: true };
  expect(resultStatus(official, 0.6)).toEqual({ kind: 'official', text: '自己最高 60%' });
  const reference = { ...official, official: false };
  expect(resultStatus(reference, null)).toEqual({ kind: 'ref', text: '参考記録 (差し合い 70% 未満)' });
  const interrupted = { ...reference, interruptedTooOften: true };
  expect(resultStatus(interrupted, null)).toEqual({ kind: 'ref', text: '参考記録 (選択中の中断が3回以上)' });
  expect(resultStatus({ ...interrupted, voided: true }, null)).toEqual({ kind: 'void', text: '無効試合' });
});

test('another condition shown in place of this one is announced until the player switches', () => {
  const run = { condition: { ...intro, rounds: 3 }, unsaved: null };
  expect(runNotices(run, series, false)).toEqual(['今回の条件はまだ記録がないため、別の条件を表示しています。']);
  expect(runNotices(run, series, true)).toEqual([]);
  // Picking some other condition by hand says nothing about this one.
  expect(runNotices({ condition: intro, unsaved: null }, series, true)).toEqual([]);
  expect(runNotices(undefined, series, false)).toEqual([]);
});
