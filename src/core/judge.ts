import type { Cell, Grade, Level, OptionId, Pack } from './types';

export type Verdict = 'read' | 'safe' | 'probe' | 'repeat' | 'lucky' | 'miss' | 'timeout';

export interface Observed {
  option: OptionId;
  observation: string;
  /** Shown by the game, not chosen by the player: it informs reads but never counts as an attack. */
  scouted?: boolean;
}

const value: Record<Grade, number> = { loss: -1, none: 0, gain: 1, big: 2 };

export function cellOf(pack: Pack, habitId: string, option: OptionId): Cell {
  const cell = pack.matrix[habitId]?.[option];
  if (!cell) throw new Error(`missing matrix cell: ${habitId} x ${option}`);
  return cell;
}

/** Habits of the level that would answer `option` with this observation, in the pack's order. */
export function habitsShowing(pack: Pack, level: Level, option: OptionId, observation: Cell['observation']): string[] {
  return pack.habits
    .map((habit) => habit.id)
    .filter((id) => id in level.habitWeights && cellOf(pack, id, option).observation === observation);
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

/** How many times in a row the player has just used this option in the slot. */
export function streak(history: readonly Observed[], option: OptionId): number {
  let count = 0;
  while (count < history.length) {
    const seen = history[history.length - 1 - count]!;
    if (seen.option !== option || seen.scouted) break;
    count += 1;
  }
  return count;
}

/** Adds what was just seen. A reaction no habit explains means the opponent changed. */
export function remember(pack: Pack, level: Level, history: readonly Observed[], seen: Observed): Observed[] {
  const next = [...history, seen];
  return candidates(pack, level, next).length > 0 ? next : [seen];
}

/** The habit the opponent holds after this choice, given the pack's adaptation rules and level profile. */
export function adaptedHabit(
  pack: Pack,
  level: Level,
  habitId: string,
  history: readonly Observed[],
  option: OptionId,
  rng: () => number,
): string {
  const rule = pack.adaptations.find((a) => a.option === option && a.from.includes(habitId));
  if (!rule) return habitId;
  const targets = rule.to.filter((id) => id in level.habitWeights);
  if (targets.length === 0) return habitId;

  let chance = 0;
  if (rule.trigger === 'big') {
    const cell = cellOf(pack, habitId, option);
    const painful = cell.grade === 'big' || cell.observation === 'parryWhiff';
    if (!painful) return habitId;
    const hitCount = Math.max(1, history.filter((seen) => seen.option === option && !seen.scouted).length);
    chance = hitCount === 1 ? level.adaptProfile.bigFirstChance : level.adaptProfile.bigRepeatChance;
  } else {
    chance = Math.min(0.85, level.adaptProfile.repeatChancePerStreak * (streak(history, option) - 1));
  }

  if (chance > 0 && rng() < chance) {
    return targets[Math.min(targets.length - 1, Math.floor(rng() * targets.length))]!;
  }
  return habitId;
}

/** The choices that are sound with what is known, without peeking at the habit. */
export function advise(pack: Pack, level: Level, history: readonly Observed[]): OptionId[] {
  const pool = candidates(pack, level, history);
  const informed = pool.length < Object.keys(level.habitWeights).length;
  const needsEvidence = (option: OptionId) => pack.options.find((o) => o.id === option)?.requiresEvidence === true;
  const grades = (option: OptionId) => pool.map((habit) => cellOf(pack, habit, option).grade);

  // With nothing seen, every choice is a fair way to find out.
  if (!informed) return level.optionIds;
  const agreed = commonBest(pack, level, pool);
  if (agreed.length > 0) return agreed;
  const safe = level.optionIds.filter(
    (o) => !needsEvidence(o) && grades(o).every((g) => value[g] >= 0) && grades(o).some((g) => value[g] > 0),
  );
  if (safe.length > 0) return safe;
  return level.optionIds.filter((o) => grades(o).every((g) => value[g] >= 0));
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

  // Seeing your own repetition coming back at you is a read too.
  const anticipated = pack.adaptations.some(
    (a) => a.to.includes(habitId) && streak(history, a.option) >= 2 && bestOptions(pack, level, habitId).includes(option),
  );
  if (anticipated && landed) return 'read';

  const agreed = commonBest(pack, level, pool);
  if (agreed.length > 0) {
    if (agreed.includes(option)) return 'read';
    return landed && !justified ? 'lucky' : 'miss';
  }
  if (landed && !justified) return 'lucky';

  const noRisk = grades.every((grade) => grade !== 'loss');
  if (!noRisk) return 'miss';
  if (needsEvidence || !grades.some((grade) => value[grade] > 0)) return 'probe';

  // A choice that cannot narrow things down is a safe cover once, not a habit.
  const narrows = new Set(pool.map((habit) => cellOf(pack, habit, option).observation)).size > 1;
  const covered = history.some(
    (seen, i) => seen.option === option && candidates(pack, level, history.slice(0, i)).join() === pool.join(),
  );
  return !narrows && covered ? 'repeat' : 'safe';
}

/** Read rate: justified choices over every decision made after something was seen. */
export function readRate(decisions: readonly { verdict: Verdict; informed: boolean }[]): number | null {
  const judged = decisions.filter((d) => d.informed);
  if (judged.length === 0) return null;
  return judged.filter((d) => d.verdict === 'read' || d.verdict === 'safe').length / judged.length;
}
