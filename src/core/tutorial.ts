import { InputGate, type Control } from '../input/gate';
import { cellOf } from './judge';
import { timing } from './match';
import { judgeShimmyConfirm } from './shimmy';
import type { Grade, OptionId, Pack } from './types';

export type TutorialStep = 'intro' | (typeof tutorialSteps)[number] | 'bridge' | 'bridge2' | 'done';

/** The steps the player acts in, in order: the guessing game, the counters that open it, then the pokes. */
export const tutorialParts = [
  ['probe', 'exploit', 'again', 'shimmy', 'confirm'],
  ['task', 'chase', 'rush', 'rushChase', 'whiff', 'whiffChase'],
  ['poke', 'pokeChase', 'heavy', 'heavyChase'],
] as const;

export const tutorialSteps = [...tutorialParts[0], ...tutorialParts[1], ...tutorialParts[2]] as const;

const following: Record<TutorialStep, TutorialStep> = {
  intro: 'probe',
  probe: 'exploit',
  exploit: 'again',
  again: 'shimmy',
  shimmy: 'confirm',
  confirm: 'bridge',
  bridge: 'task',
  task: 'chase',
  chase: 'rush',
  rush: 'rushChase',
  rushChase: 'whiff',
  whiff: 'whiffChase',
  whiffChase: 'bridge2',
  bridge2: 'poke',
  poke: 'pokeChase',
  pokeChase: 'heavy',
  heavy: 'heavyChase',
  heavyChase: 'done',
  done: 'done',
};

/**
 * The scripted opponent blocks, takes one throw, then techs the same throw repeated. A real match
 * adapts only from the second throw on; the script shows the tech on that second one to stay short.
 */
export const tutorialReads = {
  probe: { control: 'light', option: 'meaty', habit: 'guard' },
  exploit: { control: 'throw', option: 'throw', habit: 'guard' },
  again: { control: 'throw', option: 'throw', habit: 'delayTech' },
  shimmy: { control: 'back', option: 'shimmy', habit: 'delayTech' },
  confirm: { control: 'heavy', option: 'shimmy', habit: 'delayTech' },
} as const;

export interface Reaction {
  option: OptionId;
  grade: Grade;
  observation: string;
}

/** A self-paced walk through one exchange. Nothing times out, and a wrong input changes nothing. */
export class Tutorial {
  step: TutorialStep = 'intro';
  /** Showing what the last choice caused, until `next`. */
  reviewing = false;
  /** The last wrong input on this step. */
  miss: Control | null = null;
  /** Counts every wrong input, so that repeating one can still be answered. */
  misses = 0;
  /** When the current step, or its review, began. */
  enteredAt = 0;
  readonly gate = new InputGate();
  /** Stepped back on the whiff step, so the heavy may follow without holding. */
  private backed = false;

  constructor(readonly pack: Pack) {}

  /** What the opponent did about this step's choice. */
  get reaction(): Reaction | null {
    const { step } = this;
    if (step !== 'probe' && step !== 'exploit' && step !== 'again' && step !== 'shimmy' && step !== 'confirm') return null;
    if (!this.reviewing && step !== 'confirm') return null;
    const { option, habit } = tutorialReads[step];
    const { grade, observation } = cellOf(this.pack, habit, option);
    return { option, grade, observation };
  }

  /** The follow-up attack is still animating into the first choice. */
  cutting(now: number): boolean {
    return this.step === 'probe' && !this.reviewing && now - this.enteredAt < timing.cutIn;
  }

  start(now: number): void {
    if (this.step === 'intro') this.enter('probe', now);
  }

  next(now: number): void {
    if (this.reviewing || this.step === 'bridge' || this.step === 'bridge2') this.enter(following[this.step], now);
  }

  press(control: Control, now: number): void {
    if (!this.gate.press(control)) return;
    const { step } = this;
    if (step === 'intro' || step === 'bridge' || step === 'bridge2' || step === 'done' || this.reviewing || this.cutting(now)) return;

    const read = step === 'probe' || step === 'exploit' || step === 'again' || step === 'shimmy';
    if (step === 'whiff' && control === 'back') this.backed = true;
    // Back is the shimmy, so it is a choice only while choosing; other movement is free.
    if (control === 'forward' || control === 'down' || control === 'up' || (control === 'back' && !read)) return;

    let right: boolean;
    if (step === 'rush') right = control === 'light';
    else if (step === 'whiff') right = control === 'heavy' && (this.backed || this.gate.held('back'));
    else if (step === 'task') right = control === 'heavy' && this.gate.held('down');
    else if (step === 'poke') right = control === 'light';
    else if (step === 'heavy') right = control === 'heavy';
    else if (step === 'chase' || step === 'rushChase' || step === 'whiffChase' || step === 'pokeChase' || step === 'heavyChase')
      right = control === 'offense';
    else if (step === 'confirm') right = judgeShimmyConfirm(tutorialReads.confirm.control, control).confirmed;
    else right = control === tutorialReads[step].control;

    if (!right) {
      this.miss = control;
      this.misses += 1;
    } else if (step !== 'task' && step !== 'shimmy') {
      this.reviewing = true;
      this.miss = null;
      this.enteredAt = now;
      this.gate.invalidate();
    } else {
      this.enter(following[step], now);
    }
  }

  release(control: Control): void {
    this.gate.release(control);
  }

  private enter(step: TutorialStep, now: number): void {
    // A back already held when the whiff step opens counts, as it would in a match.
    this.backed = step === 'whiff' && this.gate.held('back');
    this.step = step;
    this.reviewing = false;
    this.miss = null;
    this.enteredAt = now;
    this.gate.invalidate();
  }
}
