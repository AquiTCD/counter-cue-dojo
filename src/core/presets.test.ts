import { describe, expect, test } from 'vitest';
import { sf6 } from '../packs/sf6';
import { Match, timing, type MatchConfig } from './match';
import type { TaskKind } from './neutral';
import { levelFor, presetFor, type CustomRules } from './presets';
import { canDeal, slotsFor } from './scheduler';
import { autoplayStep } from './testSupport';

const rules = (over: Partial<CustomRules> = {}): CustomRules => ({
  roundMs: 30_000,
  habits: ['guard', 'mash'],
  taskKinds: ['jump'],
  ...over,
});

const base = (id: string) => sf6.levels.find((l) => l.id === id)!;

test('each level has a fixed length and tempo', () => {
  expect(presetFor('intro')).toEqual({ rounds: 2, tempo: 'slow' });
  expect(presetFor('middle')).toEqual({ rounds: 2, tempo: 'slow' });
  expect(presetFor('advanced')).toEqual({ rounds: 2, tempo: 'fast' });
  expect(presetFor('expert')).toEqual({ rounds: 2, tempo: 'fast' });
});

describe('levelFor', () => {
  test('without custom rules it is the level itself', () => {
    expect(levelFor(sf6, { levelId: 'middle' })).toBe(base('middle'));
    expect(() => levelFor(sf6, { levelId: 'nope' })).toThrow();
  });

  test('takes weights from the base level, and from expert only for habits it lacks', () => {
    const level = levelFor(sf6, { levelId: 'intro', custom: rules({ habits: ['fastJump', 'guard'] }) });
    expect(level.habitWeights).toEqual({ guard: 28, fastJump: base('expert').habitWeights.fastJump });
    expect(level.id).toBe('intro');
    expect(level.adaptProfile).toEqual(base('intro').adaptProfile);
  });

  test('adds the delayed strike, in order, only for habits outside the basic four', () => {
    const options = (habits: string[], levelId = 'intro') =>
      levelFor(sf6, { levelId, custom: rules({ habits }) }).optionIds;
    expect(options(['guard', 'delayTech', 'mash', 'reversal'])).toEqual(['meaty', 'throw', 'shimmy']);
    expect(options(['guard', 'parry'])).toEqual(['meaty', 'delayed', 'throw', 'shimmy']);
    expect(options(['guard'], 'middle')).toEqual(['meaty', 'delayed', 'throw', 'shimmy']);
  });

  test('drops unknown habits and keeps the level when none are left', () => {
    expect(Object.keys(levelFor(sf6, { levelId: 'intro', custom: rules({ habits: ['guard', 'x'] }) }).habitWeights)).toEqual([
      'guard',
    ]);
    expect(levelFor(sf6, { levelId: 'intro', custom: rules({ habits: ['x'] }) }).habitWeights).toEqual(
      base('intro').habitWeights,
    );
  });

  test('its result can be checked for being dealable', () => {
    const slots = slotsFor(sf6, 2);
    const deals = (habits: string[]) => canDeal(sf6, levelFor(sf6, { levelId: 'intro', custom: rules({ habits }) }), slots);
    expect(deals(['guard'])).toBe(false);
    expect(deals(['guard', 'reversal'])).toBe(true);
  });
});

describe('custom match', () => {
  const custom = rules({ habits: ['fastJump', 'parry'], taskKinds: ['whiff'] });
  const config: MatchConfig = { levelId: 'intro', rounds: 2, tempo: 'fast', seed: 7, custom };

  test('round length follows the custom rules', () => {
    expect(new Match(sf6, config, 0).roundLengthMs).toBe(30_000);
    expect(new Match(sf6, { ...config, custom: undefined }, 0).roundLengthMs).toBe(timing.round);
  });

  test('plays to the result with only the chosen habits and task kinds', () => {
    for (let seed = 0; seed < 10; seed++) {
      const match = new Match(sf6, { ...config, seed }, 0);
      const kinds = new Set<TaskKind>();
      const habits = new Set(Object.values(match.habits));
      let now = 0;
      let startedAt = -1;
      while (match.phase !== 'matchResult') {
        now += 10;
        autoplayStep(match, now);
        if (startedAt < 0) {
          startedAt = now;
          expect(match.roundEndsAt).toBe(now + 30_000);
        }
        if (match.upcomingTask) kinds.add(match.upcomingTask.kind);
        // Interrupting a shown task draws another, which must be filtered too.
        if (match.phase === 'neutral' && now % 5000 === 0) match.interrupt(now);
        if (match.phase === 'decide') {
          match.press('heavy', now);
          match.release('heavy');
        }
        Object.values(match.habits).forEach((h) => habits.add(h));
        if (now > 1_000_000) throw new Error('match stalled');
      }
      expect(match.round).toBe(2);
      expect([...kinds]).toEqual(['whiff']);
      expect([...habits].every((h) => custom.habits.includes(h))).toBe(true);
      expect(match.decisions.length).toBeGreaterThan(0);
      expect(match.decisions.some((d) => d.option === 'delayed')).toBe(true);
    }
  });
});
