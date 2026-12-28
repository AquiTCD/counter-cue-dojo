import { weightedPick } from './random';
import type { Adaptation, Cell, Grade, Level, OptionId, Pack } from './types';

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
      const successes = streak(history.slice(0, i + 1), seen.option);
      belief.held = left;
      belief.turned = [...new Set(left.flatMap((habit) => Object.keys(switchWeights(pack, level, habit, seen.option, successes))))];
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
 * A failed punish or a new reaction ends the run. It only decides when a `worn` way out opens up:
 * how likely a switch is goes by `punishes`.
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

/**
 * How many times an opponent holding `habitId` has been punished since it took that habit up, whatever
 * was chosen in between. No switch passes for staying, so the last reaction the habit does not explain
 * marks where it was taken up, and the reactions alone give the count.
 */
export function punishes(pack: Pack, habitId: string, history: readonly Observed[]): number {
  let count = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const seen = history[i]!;
    if (cellOf(pack, habitId, seen.option).observation !== seen.observation) break;
    if (!seen.scouted && !seen.unpunished && wins(pack, habitId, seen.option)) count += 1;
  }
  return count;
}

/** Adds what was just seen. A reaction neither staying nor switching explains starts over from itself. */
export function remember(pack: Pack, level: Level, history: readonly Observed[], seen: Observed): Observed[] {
  const next = [...history, seen];
  return candidates(pack, level, next).length > 0 ? next : [seen];
}

const ruleFor = (pack: Pack, level: Level, habitId: string, option: OptionId): Adaptation | undefined =>
  pack.adaptations.find(
    (a) => a.option === option && a.from.includes(habitId) && (a.needs === undefined || a.needs in level.habitWeights),
  );

/**
 * What the opponent may turn to once `option` has beaten `habitId`, by relative likelihood.
 * `successes` is how many times in a row it has won by now; left out, the option is kept up for good.
 */
export function switchWeights(
  pack: Pack,
  level: Level,
  habitId: string,
  option: OptionId,
  successes = Infinity,
): Record<string, number> {
  const rule = ruleFor(pack, level, habitId, option);
  if (!rule) return {};
  const targets = { ...rule.to, ...(rule.worn && successes >= rule.worn.after ? rule.worn.to : {}) };
  const held = (from: Record<string, number>) =>
    Object.fromEntries(Object.entries(from).filter(([id]) => id in level.habitWeights));
  const found = held(targets);
  return Object.keys(found).length > 0 ? found : held(rule.otherwise ?? {});
}

/** What the player can expect a switch to, if the last choice in the slot beat the opponent. */
export function switchTargets(pack: Pack, level: Level, history: readonly Observed[]): string[] {
  const { turned, fresh } = believe(pack, level, history);
  return fresh ? turned : [];
}

/** Even a habit punished over and over can be held once more. */
const maxSwitchChance = 0.95;

/** How likely an opponent holding `habitId` is to switch, now that the last choice in `history` has beaten it. */
export function switchChance(pack: Pack, level: Level, habitId: string, history: readonly Observed[]): number {
  const { option } = history[history.length - 1]!;
  const { firstChance, chancePerRepeat } = level.adaptProfile;
  let chance = firstChance + chancePerRepeat * (Math.max(1, punishes(pack, habitId, history)) - 1);
  const reluctance = ruleFor(pack, level, habitId, option)?.reluctance;
  if (reluctance) {
    const { factor, wary } = reluctance;
    const shown = history.slice(-wary.within).some((seen) => seen.option === wary.option && !seen.scouted);
    chance *= shown ? factor * wary.factor : factor;
  }
  return Math.min(maxSwitchChance, chance);
}

/** The habit the opponent holds after the last choice in `history`: being beaten by it may make it switch. */
export function adaptedHabit(
  pack: Pack,
  level: Level,
  habitId: string,
  history: readonly Observed[],
  rng: () => number,
): string {
  const { option } = history[history.length - 1]!;
  if (!wins(pack, habitId, option)) return habitId;
  const weights = switchWeights(pack, level, habitId, option, Math.max(1, streak(history, option)));
  const targets = Object.keys(weights);
  if (targets.length === 0 || rng() >= switchChance(pack, level, habitId, history)) return habitId;
  return weightedPick(targets, (id) => weights[id]!, rng);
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

/**
 * How likely `option` is, on what the player has seen, to beat a switch right after a success.
 * Zero when nothing was just won, or for the option that won, which expects no switch.
 */
export function foresightOdds(pack: Pack, level: Level, history: readonly Observed[], option: OptionId): number {
  if (switchTargets(pack, level, history).length === 0) return 0;
  const last = history[history.length - 1]!.option;
  if (option === last) return 0;
  const beaten = candidates(pack, level, history);
  return beaten.reduce((sum, habit) => {
    const weights = Object.entries(switchWeights(pack, level, habit, last, streak(history, last)));
    const total = (list: typeof weights) => list.reduce((all, [, weight]) => all + weight, 0);
    if (weights.length === 0) return sum;
    const share = total(weights.filter(([to]) => wins(pack, to, option))) / total(weights);
    return sum + (switchChance(pack, level, habit, history) * share) / beaten.length;
  }, 0);
}

/**
 * Whether a choice was an attempt at foresight that did not come, could not lose, and was at least as
 * likely as not to land. Anything less likely is a guess, and stays in the read rate.
 */
export function soundAttempt(
  pack: Pack,
  level: Level,
  history: readonly Observed[],
  option: OptionId,
  verdict: Verdict,
): boolean {
  return verdict === 'probe' && foresightOdds(pack, level, history, option) >= 0.5;
}

/**
 * Read rate: justified choices over every decision made after something was seen,
 * leaving out sound attempts at foresight that did not come.
 */
export function readRate(
  decisions: readonly { verdict: Verdict; informed: boolean; unmetForesight?: boolean }[],
): number | null {
  const judged = decisions.filter((d) => d.informed && !d.unmetForesight);
  if (judged.length === 0) return null;
  return judged.filter((d) => isSuccess(d.verdict)).length / judged.length;
}
