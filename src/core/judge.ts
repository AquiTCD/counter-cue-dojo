import type { Cell, Grade, Level, OptionId, Pack } from './types';

export type Verdict = 'foresee' | 'read' | 'safe' | 'probe' | 'repeat' | 'lucky' | 'miss' | 'timeout';

export interface Observed {
  option: OptionId;
  observation: string;
  /** Shown by the game, not chosen by the player: it informs reads but never counts as an attack. */
  scouted?: boolean;
  /** Set when the game stated the habit itself, not only how it reacted. */
  habit?: string;
  /** The opening was seen but the punish failed, so the opponent was not beaten. */
  unpunished?: boolean;
}

/** The player had the opponent read: on what was seen, or by foreseeing the switch. */
export const isRead = (verdict: Verdict | null | undefined): boolean => verdict === 'read' || verdict === 'foresee';

/** A choice that counts toward the read rate. */
export const isSuccess = (verdict: Verdict): boolean => isRead(verdict) || verdict === 'safe';

const value: Record<Grade, number> = { loss: -1, none: 0, gain: 1, big: 2 };

export function cellOf(pack: Pack, habitId: string, option: OptionId): Cell {
  const cell = pack.matrix[habitId]?.[option];
  if (!cell) throw new Error(`missing matrix cell: ${habitId} x ${option}`);
  return cell;
}

const wins = (pack: Pack, habitId: string, option: OptionId): boolean => value[cellOf(pack, habitId, option).grade] > 0;

/** What the reactions seen in one slot leave possible, given that a beaten opponent may have switched. */
interface Belief {
  /** What the opponent held at the last success, or may still hold. */
  held: string[];
  /** What it may have turned to since that success, with nothing seen that settles whether it did. */
  turned: string[];
  /** The option of that success. */
  wonWith: OptionId | null;
  /** That success was the last thing seen. */
  fresh: boolean;
  /** Where in the history a switch was last seen to have happened. */
  switchSeenAt: number;
}

function believe(pack: Pack, level: Level, history: readonly Observed[]): Belief {
  const belief: Belief = {
    held: Object.keys(level.habitWeights),
    turned: [],
    wonWith: null,
    fresh: false,
    switchSeenAt: -1,
  };
  history.forEach((seen, i) => {
    const agrees = (habit: string) =>
      (seen.habit ?? habit) === habit && cellOf(pack, habit, seen.option).observation === seen.observation;
    const stayed = belief.held.filter(agrees);
    const moved = belief.turned.filter(agrees);
    if (stayed.length === 0) belief.switchSeenAt = i;

    // One option and observation always carry one grade, so whatever is left was beaten alike.
    const left = [...stayed, ...moved];
    belief.fresh = !seen.scouted && !seen.unpunished && left.some((habit) => wins(pack, habit, seen.option));
    if (belief.fresh) {
      belief.held = left;
      belief.turned = [...new Set(left.flatMap((habit) => switchesFrom(pack, level, habit, seen.option)))];
      belief.wonWith = seen.option;
    } else if (stayed.length === 0) {
      belief.held = moved;
      belief.turned = [];
    } else {
      belief.held = stayed;
      belief.turned = moved;
    }
  });
  return belief;
}

/**
 * Habits of the level that agree with everything seen in one slot. Right after a success these are the
 * habits it beat; once another reaction has been seen, the switches that also explain it join them.
 */
export function candidates(pack: Pack, level: Level, history: readonly Observed[]): string[] {
  const { held, turned, fresh } = believe(pack, level, history);
  return Object.keys(level.habitWeights).filter((habit) => held.includes(habit) || (!fresh && turned.includes(habit)));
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

/**
 * How many times in a row the player has just used this option in the slot to the same reaction.
 * A failed punish or a new reaction ends the run.
 */
export function streak(history: readonly Observed[], option: OptionId): number {
  const last = history[history.length - 1];
  let count = 0;
  while (count < history.length) {
    const seen = history[history.length - 1 - count]!;
    if (seen.option !== option || seen.observation !== last!.observation || seen.scouted || seen.unpunished) break;
    count += 1;
  }
  return count;
}

/** Adds what was just seen. A reaction neither staying nor switching explains starts over from itself. */
export function remember(pack: Pack, level: Level, history: readonly Observed[], seen: Observed): Observed[] {
  const next = [...history, seen];
  return candidates(pack, level, next).length > 0 ? next : [seen];
}

/** The habits of the level the opponent may turn to once `option` has beaten `habitId`. */
export function switchesFrom(pack: Pack, level: Level, habitId: string, option: OptionId): string[] {
  const rule = pack.adaptations.find((a) => a.option === option && a.from.includes(habitId));
  return rule?.to.filter((id) => id in level.habitWeights) ?? [];
}

/** What the player can expect a switch to, if the last choice in the slot beat the opponent. */
export function switchTargets(pack: Pack, level: Level, history: readonly Observed[]): string[] {
  const { turned, fresh } = believe(pack, level, history);
  return fresh ? turned : [];
}

/** Even a success repeated over and over can work once more. */
const maxSwitchChance = 0.95;

/** How likely the opponent is to switch after this many successes of one option in a row. */
export function switchChance(level: Level, successes: number): number {
  const { firstChance, chancePerRepeat } = level.adaptProfile;
  return Math.min(maxSwitchChance, firstChance + chancePerRepeat * (successes - 1));
}

/** The habit the opponent holds after this choice: being beaten may make it switch. `history` includes the choice. */
export function adaptedHabit(
  pack: Pack,
  level: Level,
  habitId: string,
  history: readonly Observed[],
  option: OptionId,
  rng: () => number,
): string {
  if (!wins(pack, habitId, option)) return habitId;
  const targets = switchesFrom(pack, level, habitId, option);
  if (targets.length === 0 || rng() >= switchChance(level, Math.max(1, streak(history, option)))) return habitId;
  return targets[Math.min(targets.length - 1, Math.floor(rng() * targets.length))]!;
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
  const gradeAgainst = (habit: string) => cellOf(pack, habit, option).grade;
  const grades = pool.map(gradeAgainst);
  const landed = value[gradeAgainst(habitId)] > 0;
  const needsEvidence = pack.options.find((o) => o.id === option)?.requiresEvidence === true;
  const justified = !needsEvidence || grades.every((grade) => value[grade] > 0);
  const informed = pool.length < Object.keys(level.habitWeights).length;

  // The option that won, taken again, expects no switch even if it happens to beat one.
  const { turned, wonWith, switchSeenAt } = believe(pack, level, history);
  const targets = wonWith === option ? [] : turned;
  if (landed && targets.includes(habitId)) return 'foresee';

  if (!informed) return landed && !justified ? 'lucky' : 'probe';

  const agreed = commonBest(pack, level, pool);
  // The best answer to all that was known only fails when the opponent has switched since.
  if (agreed.includes(option)) return landed ? 'read' : 'safe';
  if (landed && !justified) return 'lucky';

  const noRisk = grades.every((grade) => grade !== 'loss');
  // A choice that cannot narrow things down is fair once, not a habit.
  const narrows = new Set(pool.map((habit) => cellOf(pack, habit, option).observation)).size > 1;
  const covered = history.some(
    (seen, i) =>
      i > switchSeenAt && seen.option === option && candidates(pack, level, history.slice(0, i)).join() === pool.join(),
  );
  const worn = !narrows && covered;
  if (agreed.length === 0 && noRisk && !needsEvidence && grades.some((grade) => value[grade] > 0)) {
    return worn ? 'repeat' : 'safe';
  }

  // Aimed at a switch that did not come: fair to try as long as nothing expected could beat it.
  if (targets.some((habit) => value[gradeAgainst(habit)] > 0)) {
    return noRisk && targets.every((habit) => gradeAgainst(habit) !== 'loss') ? 'probe' : 'miss';
  }
  if (agreed.length > 0 || !noRisk) return 'miss';
  return worn ? 'repeat' : 'probe';
}

/** Read rate: justified choices over every decision made after something was seen. */
export function readRate(decisions: readonly { verdict: Verdict; informed: boolean }[]): number | null {
  const judged = decisions.filter((d) => d.informed);
  if (judged.length === 0) return null;
  return judged.filter((d) => isSuccess(d.verdict)).length / judged.length;
}
