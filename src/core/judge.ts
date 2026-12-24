import type { Cell, Grade, Level, OptionId, Pack } from './types';

export type Verdict = 'read' | 'safe' | 'probe' | 'lucky' | 'miss' | 'timeout';

export interface Observed {
  option: OptionId;
  observation: string;
}

const value: Record<Grade, number> = { loss: -1, none: 0, gain: 1, big: 2 };

export function cellOf(pack: Pack, habitId: string, option: OptionId): Cell {
  const cell = pack.matrix[habitId]?.[option];
  if (!cell) throw new Error(`missing matrix cell: ${habitId} x ${option}`);
  return cell;
}

/** Habits of the level that agree with everything seen in one slot. */
export function candidates(pack: Pack, level: Level, history: readonly Observed[]): string[] {
  return Object.keys(level.habitWeights).filter((habit) =>
    history.every((seen) => cellOf(pack, habit, seen.option).observation === seen.observation),
  );
}

export function bestOptions(pack: Pack, level: Level, habitId: string): OptionId[] {
  const scores = level.optionIds.map((option) => value[cellOf(pack, habitId, option).grade]);
  const top = Math.max(...scores);
  return level.optionIds.filter((_, i) => scores[i] === top);
}

/** Options that are best against every one of the given habits. */
export function commonBest(pack: Pack, level: Level, habitIds: readonly string[]): OptionId[] {
  return level.optionIds.filter((option) =>
    habitIds.every((habit) => bestOptions(pack, level, habit).includes(option)),
  );
}

/** Judges a choice by what the player could know before making it. */
export function judge(
  pack: Pack,
  level: Level,
  history: readonly Observed[],
  habitId: string,
  option: OptionId,
): Verdict {
  const pool = candidates(pack, level, history);
  const grades = pool.map((habit) => cellOf(pack, habit, option).grade);
  const landed = value[cellOf(pack, habitId, option).grade] > 0;
  const needsEvidence = pack.options.find((o) => o.id === option)?.requiresEvidence === true;
  const justified = !needsEvidence || grades.every((grade) => value[grade] > 0);
  const informed = pool.length < Object.keys(level.habitWeights).length;

  if (!informed) return landed && !justified ? 'lucky' : 'probe';

  const agreed = commonBest(pack, level, pool);
  if (agreed.length > 0) {
    if (agreed.includes(option)) return 'read';
    return landed && !justified ? 'lucky' : 'miss';
  }
  if (landed && !justified) return 'lucky';

  const noRisk = grades.every((grade) => grade !== 'loss');
  if (!noRisk) return 'miss';
  return !needsEvidence && grades.some((grade) => value[grade] > 0) ? 'safe' : 'probe';
}

/** Read rate: justified choices over every decision made after something was seen. */
export function readRate(decisions: readonly { verdict: Verdict; informed: boolean }[]): number | null {
  const judged = decisions.filter((d) => d.informed);
  if (judged.length === 0) return null;
  return judged.filter((d) => d.verdict === 'read' || d.verdict === 'safe').length / judged.length;
}
