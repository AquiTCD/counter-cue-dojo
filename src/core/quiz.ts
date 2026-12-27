import { advise, candidates, cellOf, commonBest, judge, type Observed, type Verdict } from './judge';
import { dealHabits, mulberry32, pickSlot, type Rng } from './scheduler';
import type { Grade, Level, OptionId, Pack, Slot } from './types';

/**
 * The advice for a fixed habit: an option already tried can only repeat its reaction, so unless it
 * beats every candidate it is not recommended again while something untried is sound.
 */
export function recommend(pack: Pack, level: Level, history: readonly Observed[]): OptionId[] {
  const advised = advise(pack, level, history);
  if (commonBest(pack, level, candidates(pack, level, history)).length > 0) return advised;
  const untried = advised.filter((option) => !history.some((seen) => seen.option === option));
  return untried.length > 0 ? untried : advised;
}

/** Graded questions in one set. */
export const setSize = 10;

export interface Explanation {
  slotId: string;
  habitId: string;
  option: OptionId;
  correct: boolean;
  verdict: Verdict;
  grade: Grade;
  observation: string;
  advised: OptionId[];
  /** Habits that were still possible before the choice, and whether anything had been seen. */
  candidates: string[];
  informed: boolean;
  /** What had been seen in the slot before the choice. */
  seen: readonly Observed[];
  /** The choice beat every habit still possible, so the next question faces a new opponent. */
  solved: boolean;
}

/** Self-paced practice: no clock and no neutral game, with the reasoning shown after each answer. */
export class Quiz {
  readonly level: Level;
  slot: Slot;
  answered = 0;
  correct = 0;
  explanation: Explanation | null = null;
  /** Every graded answer of the set, oldest first. */
  readonly log: Explanation[] = [];
  private rng: Rng;
  private habits: Record<string, string>;
  private history: Record<string, Observed[]> = {};
  private shown: string[] = [];

  constructor(
    readonly pack: Pack,
    levelId: string,
    seed: number,
  ) {
    const level = pack.levels.find((l) => l.id === levelId);
    if (!level) throw new Error(`unknown level: ${levelId}`);
    this.level = level;
    this.rng = mulberry32(seed);
    this.habits = dealHabits(pack, level, pack.slots, this.rng);
    this.slot = this.draw();
  }

  get done(): boolean {
    return this.answered >= setSize;
  }

  /** What has been seen in the current slot. */
  get seen(): readonly Observed[] {
    return this.history[this.slot.id] ?? [];
  }

  /** `scouted` marks the opening demonstration, which the player did not choose. */
  answer(option: OptionId, { scouted = false } = {}): Explanation {
    if (this.explanation) return this.explanation;
    const history = this.seen;
    const habitId = this.habits[this.slot.id]!;
    const pool = candidates(this.pack, this.level, history);
    const advised = recommend(this.pack, this.level, history);
    const { grade, observation } = cellOf(this.pack, habitId, option);
    // Nothing is known while every habit of the level is still possible.
    const informed = pool.length < Object.keys(this.level.habitWeights).length;
    const correct = advised.includes(option);
    const explanation: Explanation = {
      slotId: this.slot.id,
      habitId,
      option,
      correct,
      verdict: judge(this.pack, this.level, history, habitId, option),
      grade,
      observation,
      advised,
      candidates: pool,
      informed,
      seen: history,
      solved: informed && commonBest(this.pack, this.level, pool).includes(option),
    };
    // The habit is fixed, so an option already tried can only show the same reaction again.
    if (!history.some((seen) => seen.option === option)) {
      this.history[this.slot.id] = [...history, { option, observation, scouted }];
    }
    // A first look has no wrong answer, so it is not counted.
    if (informed) {
      this.answered += 1;
      if (correct) this.correct += 1;
      this.log.push(explanation);
    }
    this.explanation = explanation;
    return explanation;
  }

  /** Stays on the last answer once the set is done. */
  next(): void {
    if (!this.explanation || this.done) return;
    if (this.explanation.solved) {
      this.habits = dealHabits(this.pack, this.level, this.pack.slots, this.rng);
      this.history = {};
    }
    this.explanation = null;
    this.slot = this.draw();
  }

  private draw(): Slot {
    const slot = pickSlot(this.pack.slots, this.shown, this.rng);
    this.shown.push(slot.id);
    return slot;
  }
}
