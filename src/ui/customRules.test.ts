import { expect, test } from 'vitest';
import { defaultSettings, type Settings } from '../storage';
import { blockedReason, customMatch, rulesOf, withLevel, withRules } from './customRules';

const settings = (patch: Partial<Settings> = {}): Settings => ({ ...defaultSettings, ...patch });

test('untouched rules follow the selected level', () => {
  expect(rulesOf(settings())).toEqual({
    roundMs: 90_000,
    habits: ['guard', 'delayTech', 'mash', 'reversal'],
    taskKinds: ['jump', 'rush', 'whiff'],
  });
  expect(rulesOf(settings({ levelId: 'expert' })).habits).toHaveLength(8);
});

test('a change is stored, and changing it back follows the level again', () => {
  const short = withRules(settings(), { roundMs: 30_000 });
  expect(short.customRules?.roundMs).toBe(30_000);
  expect(withRules(short, { roundMs: 90_000 }).customRules).toBeNull();
});

test('a new base level brings its habits and keeps the other choices', () => {
  const changed = withRules(settings(), { roundMs: 30_000, habits: ['guard', 'mash'], taskKinds: ['jump'] });
  const expert = withLevel(changed, 'expert');
  expect(rulesOf(expert).habits).toHaveLength(8);
  expect(rulesOf(expert)).toMatchObject({ roundMs: 30_000, taskKinds: ['jump'] });
  // Tapping the level already chosen keeps the hand-picked habits.
  expect(withLevel(changed, 'intro')).toEqual(changed);
});

test('a new base level brings its tempo, whether or not rules were changed', () => {
  expect(withLevel(settings(), 'expert').tempo).toBe('fast');
  expect(withLevel(settings({ levelId: 'expert', tempo: 'fast' }), 'intro').tempo).toBe('slow');
  // Tapping the level already chosen keeps a hand-picked tempo.
  expect(withLevel(settings({ tempo: 'fast' }), 'intro').tempo).toBe('fast');
});

test('a match from the custom screen carries its rules even when nothing was changed', () => {
  expect(customMatch(settings({ rounds: 3, tempo: 'fast' }), 7)).toEqual({
    levelId: 'intro',
    rounds: 3,
    tempo: 'fast',
    seed: 7,
    custom: rulesOf(settings()),
  });
});

test('a set that cannot be played says why', () => {
  expect(blockedReason(settings())).toBeNull();
  expect(blockedReason(withRules(settings(), { habits: [] }))).toBe('相手の癖を1つ以上選んでください');
  expect(blockedReason(withRules(settings(), { taskKinds: [] }))).toBe('立ち回りを1つ以上選んでください');
  expect(blockedReason(withRules(settings(), { habits: ['guard'] }))).toBe(
    '1つの手で全部取れる組です。癖を足してください',
  );
});
