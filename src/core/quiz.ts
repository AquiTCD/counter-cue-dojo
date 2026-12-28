import { cellOf } from './judge';
import type { Grade, Level, OptionId, Pack } from './types';

/** How likely the opponent is to take each habit of the level on a wake-up. */
export type Mix = Record<string, number>;

const points: Record<Grade, number> = { loss: -1, none: 0, gain: 1, big: 2 };

/** How much of a habit that keeps losing moves to its counters; the rest stays on it. */
const counterShare = { gain: 0.7, big: 1 };
const fallbackCounters = ['guard', 'mash'];

export function initialMix(level: Level): Mix {
  const sum = Object.values(level.habitWeights).reduce((a, b) => a + b, 0);
  return Object.fromEntries(Object.entries(level.habitWeights).map(([habit, weight]) => [habit, weight / sum]));
}

export function expectedValues(pack: Pack, level: Level, mix: Mix): Partial<Record<OptionId, number>> {
  return Object.fromEntries(
    level.optionIds.map((option) => [
      option,
      Object.entries(mix).reduce((sum, [habit, p]) => sum + p * points[cellOf(pack, habit, option).grade], 0),
    ]),
  );
}

/** An expected value at the one decimal the player sees. */
export const rounded = (value: number): number => Math.round(value * 10) / 10 || 0;

/** The options with the highest value as shown, so equal-looking numbers are marked alike. */
export function bestChoices(pack: Pack, level: Level, mix: Mix): OptionId[] {
  const values = expectedValues(pack, level, mix);
  const top = Math.max(...level.optionIds.map((option) => rounded(values[option]!)));
  return level.optionIds.filter((option) => rounded(values[option]!) === top);
}

/** Whole percentages that add up to 100, handing the leftover to the largest remainders. */
export function percents(mix: Mix): Record<string, number> {
  const shares = Object.entries(mix).map(([habit, p]) => ({ habit, floor: Math.floor(p * 100), rest: (p * 100) % 1 }));
  const left = 100 - shares.reduce((sum, s) => sum + s.floor, 0);
  const raised = new Set([...shares].sort((a, b) => b.rest - a.rest).slice(0, left));
  return Object.fromEntries(shares.map((s) => [s.habit, s.floor + (raised.has(s) ? 1 : 0)]));
}

/** What the opponent switches to after this option beat this habit. */
export function counterHabits(pack: Pack, level: Level, habit: string, option: OptionId): string[] {
  const rule = pack.adaptations.find((a) => a.option === option && a.from.includes(habit));
  const inLevel = (ids: readonly string[]) => ids.filter((id) => id in level.habitWeights);
  const targets = inLevel(rule?.to ?? []);
  if (targets.length > 0) return targets;
  // Mash loses to the same meaty that caught the jump, so it is no answer to it.
  return inLevel(habit === 'fastJump' && option === 'meaty' ? ['guard', 'parry'] : fallbackCounters);
}

/** Where the mix settles if the player keeps taking one option: what it beats moves to the counters. */
export function forecast(pack: Pack, level: Level, mix: Mix, option: OptionId): Mix {
  const next: Mix = { ...mix };
  for (const [habit, p] of Object.entries(mix)) {
    const { grade } = cellOf(pack, habit, option);
    if (p === 0 || grade === 'none' || grade === 'loss') continue;
    const counters = counterHabits(pack, level, habit, option).filter((id) => grade !== 'big' || id !== habit);
    if (counters.length === 0) continue;
    const moved = p * counterShare[grade];
    next[habit] = next[habit]! - moved;
    for (const id of counters) next[id] = next[id]! + moved / counters.length;
  }
  return next;
}
