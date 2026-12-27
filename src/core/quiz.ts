import { adaptedHabit, advise, candidates, cellOf, judge, remember, type Observed, type Verdict } from './judge';
import { dealHabits, mulberry32, pickSlot, type Rng } from './scheduler';
import type { Grade, Level, OptionId, Pack, Slot } from './types';

export interface Explanation {
  option: OptionId;
  correct: boolean;
  verdict: Verdict;
  grade: Grade;
  observation: string;
  advised: OptionId[];
  /** Habits that were still possible before the choice, and whether anything had been seen. */
  candidates: string[];
  informed: boolean;
}

/** Self-paced practice: no clock and no neutral game, with the reasoning shown after each answer. */
export class Quiz {
  readonly level: Level;
  slot: Slot;
  answered = 0;
  correct = 0;
  explanation: Explanation | null = null;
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
    const advised = advise(this.pack, this.level, history);
    const { grade, observation } = cellOf(this.pack, habitId, option);
    const informed = history.length > 0;
    const explanation: Explanation = {
      option,
      correct: advised.includes(option),
      verdict: judge(this.pack, this.level, history, habitId, option),
      grade,
      observation,
      advised,
      candidates: pool,
      informed,
    };
    const next = remember(this.pack, this.level, history, { option, observation, scouted });
    this.history[this.slot.id] = next;
    this.habits[this.slot.id] = adaptedHabit(this.pack, this.level, habitId, next, option, this.rng);
    // A first look has no wrong answer, so it is not counted.
    if (informed) {
      this.answered += 1;
      if (explanation.correct) this.correct += 1;
    }
    this.explanation = explanation;
    return explanation;
  }

  next(): void {
    if (!this.explanation) return;
    this.explanation = null;
    this.slot = this.draw();
  }

  private draw(): Slot {
    const slot = pickSlot(this.pack.slots, this.shown, this.rng);
    this.shown.push(slot.id);
    return slot;
  }
}
