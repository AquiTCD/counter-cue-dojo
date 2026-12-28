import { expect, test } from 'vitest';
import { defaultSettings, type CustomSettings } from '../storage';
import { blockedReason, customMatch, customOf, rulesOf, withLevel, withRules } from './customRules';

const custom = (patch: Partial<CustomSettings> = {}): CustomSettings => ({
  ...customOf(defaultSettings),
  ...patch,
});

test('the custom screen opens on the level of the normal setup until it has choices of its own', () => {
  expect(customOf({ ...defaultSettings, levelId: 'expert' })).toEqual({
    levelId: 'expert',
    rounds: 2,
    tempo: 'fast',
    rules: null,
  });
  const chosen = custom({ levelId: 'middle', rounds: 3 });
  expect(customOf({ ...defaultSettings, levelId: 'expert', custom: chosen })).toEqual(chosen);
});

test('untouched rules follow the selected level', () => {
  expect(rulesOf(custom())).toEqual({
    roundMs: 90_000,
    habits: ['guard', 'delayTech', 'mash', 'reversal'],
    taskKinds: ['jump', 'rush', 'whiff'],
  });
  expect(rulesOf(custom({ levelId: 'expert' })).habits).toHaveLength(8);
});

test('a change is stored, and changing it back follows the level again', () => {
  const short = withRules(custom(), { roundMs: 30_000 });
  expect(short.rules?.roundMs).toBe(30_000);
  expect(withRules(short, { roundMs: 90_000 }).rules).toBeNull();
});

test('a new base level brings its habits and keeps the other choices', () => {
  const changed = withRules(custom(), { roundMs: 30_000, habits: ['guard', 'mash'], taskKinds: ['jump'] });
  const expert = withLevel(changed, 'expert');
  expect(rulesOf(expert).habits).toHaveLength(8);
  expect(rulesOf(expert)).toMatchObject({ roundMs: 30_000, taskKinds: ['jump'] });
  // Tapping the level already chosen keeps the hand-picked habits.
  expect(withLevel(changed, 'intro')).toEqual(changed);
});

test('a new base level brings its tempo, whether or not rules were changed', () => {
  expect(withLevel(custom(), 'expert').tempo).toBe('fast');
  expect(withLevel(custom({ levelId: 'expert', tempo: 'fast' }), 'intro').tempo).toBe('slow');
  // Tapping the level already chosen keeps a hand-picked tempo.
  expect(withLevel(custom({ tempo: 'fast' }), 'intro').tempo).toBe('fast');
});

test('a match from the custom screen carries its rules even when nothing was changed', () => {
  expect(customMatch(custom({ rounds: 3, tempo: 'fast' }), 7)).toEqual({
    levelId: 'intro',
    rounds: 3,
    tempo: 'fast',
    seed: 7,
    custom: rulesOf(custom()),
  });
});

test('a set that cannot be played says why', () => {
  expect(blockedReason(custom())).toBeNull();
  expect(blockedReason(withRules(custom(), { habits: [] }))).toBe('相手の癖を1つ以上選んでください');
  expect(blockedReason(withRules(custom(), { taskKinds: [] }))).toBe('立ち回りを1つ以上選んでください');
  expect(blockedReason(withRules(custom(), { habits: ['guard'] }))).toBe(
    '1つの手で全部取れる組です。癖を足してください',
  );
});
