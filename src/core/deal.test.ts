import { describe, expect, it } from 'vitest';
import { sf6 } from '../packs/sf6';
import { Drill } from './drill';
import { commonBest } from './judge';
import { canDeal, dealHabits, mulberry32 } from './scheduler';
import type { Level, OptionId } from './types';

const expert = sf6.levels.find((l) => l.id === 'expert')!;
const habitIds = sf6.habits.map((h) => h.id);
const subsets = Array.from({ length: 2 ** habitIds.length }, (_, mask) => habitIds.filter((_, i) => mask & (1 << i))).filter(
  (ids) => ids.length >= 1,
);
const optionSets: OptionId[][] = [
  ['meaty', 'throw', 'shimmy'],
  ['meaty', 'delayed', 'throw', 'shimmy'],
];
const levelWith = (ids: string[], optionIds: OptionId[]): Level => ({
  ...expert,
  optionIds,
  habitWeights: Object.fromEntries(ids.map((id) => [id, expert.habitWeights[id]!])),
});

describe('dealing a narrowed set of habits', () => {
  it('always ends, and deals apart exactly when the set allows it', () => {
    for (const optionIds of optionSets) {
      for (const ids of subsets) {
        const level = levelWith(ids, optionIds);
        const dealt = dealHabits(sf6, level, sf6.slots, mulberry32(1));
        const apart = commonBest(sf6, level, Object.values(dealt)).length === 0;
        expect(apart, `${ids.join('+')} / ${optionIds.join(',')}`).toBe(canDeal(sf6, level, sf6.slots));
      }
    }
  });

  it('opens a memory drill on a set that one choice answers', () => {
    const drill = new Drill(sf6, 'expert', 'memory', 1, 0, 10, ['delayTech', 'reversal']);
    expect(drill.phase).toBe('scout');
    expect(canDeal(sf6, drill.level, sf6.slots)).toBe(false);
  });
});
