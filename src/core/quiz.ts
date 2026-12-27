import { cellOf } from './judge';
import { mulberry32, type Rng } from './scheduler';
import type { Grade, Level, OptionId, Pack } from './types';

/** How likely the opponent is to take each habit of the level on this wake-up. */
export type Mix = Record<string, number>;

const points: Record<Grade, number> = { loss: -1, none: 0, gain: 1, big: 2 };

/** Share of the counters once the player has scored; the rest stays on the same habit. */
const counterShare = { gain: 0.7, big: 1 };
/** Share of the habit that just beat the player. */
const repeatShare = 0.6;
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

/** The mix on the next wake-up, once the opponent has seen how this one went. */
export function nextMix(pack: Pack, level: Level, mix: Mix, habit: string, option: OptionId): Mix {
  const { grade } = cellOf(pack, habit, option);
  if (grade === 'none') return mix;

  const next: Mix = Object.fromEntries(Object.keys(level.habitWeights).map((id) => [id, 0]));
  if (grade === 'loss') {
    const others = Object.entries(initialMix(level)).filter(([id]) => id !== habit);
    const sum = others.reduce((total, [, p]) => total + p, 0);
    for (const [id, p] of others) next[id] = ((1 - repeatShare) * p) / sum;
    next[habit] = repeatShare;
    return next;
  }

  const share = counterShare[grade];
  const counters = counterHabits(pack, level, habit, option).filter((id) => grade !== 'big' || id !== habit);
  for (const id of counters) next[id] = next[id]! + share / counters.length;
  next[habit] = next[habit]! + (1 - share);
  return next;
}

/** One choice and what came of it. */
export interface Turn {
  option: OptionId;
  habit: string;
  grade: Grade;
  observation: string;
  /** The habits the opponent reacts with when this choice scores. */
  counters: string[];
  before: Mix;
  after: Mix;
}

/** Wake-up pressure as a lesson: the odds are open, and every result moves them. */
export class Quiz {
  readonly level: Level;
  mix: Mix;
  /** The turn that produced the current mix; null on the opening wake-up. */
  cause: Turn | null = null;
  /** The choice just made, until `next`. */
  turn: Turn | null = null;
  private rng: Rng;

  constructor(
    readonly pack: Pack,
    levelId: string,
    seed: number,
  ) {
    const level = pack.levels.find((l) => l.id === levelId);
    if (!level) throw new Error(`unknown level: ${levelId}`);
    this.level = level;
    this.mix = initialMix(level);
    this.rng = mulberry32(seed);
  }

  choose(option: OptionId, rng: Rng = this.rng): Turn {
    if (this.turn) return this.turn;
    const habit = sample(this.mix, rng);
    const { grade, observation } = cellOf(this.pack, habit, option);
    this.turn = {
      option,
      habit,
      grade,
      observation,
      counters: counterHabits(this.pack, this.level, habit, option),
      before: this.mix,
      after: nextMix(this.pack, this.level, this.mix, habit, option),
    };
    return this.turn;
  }

  next(): void {
    if (!this.turn) return;
    this.mix = this.turn.after;
    this.cause = this.turn;
    this.turn = null;
  }
}

function sample(mix: Mix, rng: Rng): string {
  const habits = Object.entries(mix).filter(([, p]) => p > 0);
  let roll = rng();
  for (const [habit, p] of habits) {
    roll -= p;
    if (roll < 0) return habit;
  }
  return habits.at(-1)![0];
}
