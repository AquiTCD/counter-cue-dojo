import { InputGate, type Control } from '../input/gate';
import { cellOf } from './judge';
import { timing } from './match';
import { answerTask, type NeutralTask, type TaskKind, type TaskResult } from './neutral';
import type { Grade, OptionId, Pack } from './types';

export type TutorialStep = 'intro' | (typeof tutorialSteps)[number] | 'bridge' | 'bridge2' | 'done';

/** The steps the player acts in, in order: the guessing game, the counters that open it, then the pokes. */
export const tutorialParts = [
  ['probe', 'exploit', 'again', 'shimmy', 'confirm'],
  ['task', 'chase', 'rush', 'rushChase', 'whiff', 'whiffChase'],
  ['poke', 'pokeChase', 'heavy', 'heavyChase'],
] as const;

export const tutorialSteps = [...tutorialParts[0], ...tutorialParts[1], ...tutorialParts[2]] as const;

const chain: readonly TutorialStep[] = [
  'intro',
  ...tutorialParts[0],
  'bridge',
  ...tutorialParts[1],
  'bridge2',
  ...tutorialParts[2],
  'done',
];

const stepAfter = (step: TutorialStep): TutorialStep => chain[chain.indexOf(step) + 1] ?? 'done';

/** The steps that show a neutral task, judged as a match judges it. */
const taskOf: Partial<Record<TutorialStep, TaskKind>> = { task: 'jump', rush: 'rush', whiff: 'whiff' };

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

/** The one control that is right on each step without a task. */
const wanted: Partial<Record<TutorialStep, Control>> = {
  probe: tutorialReads.probe.control,
  exploit: tutorialReads.exploit.control,
  again: tutorialReads.again.control,
  shimmy: tutorialReads.shimmy.control,
  confirm: tutorialReads.confirm.control,
  poke: 'light',
  heavy: 'heavy',
  chase: 'offense',
  rushChase: 'offense',
  whiffChase: 'offense',
  pokeChase: 'offense',
  heavyChase: 'offense',
};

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
  /** Stepped back on this step, so the heavy of a whiff punish may follow without holding. */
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
    if (this.reviewing || this.step === 'bridge' || this.step === 'bridge2') this.enter(stepAfter(this.step), now);
  }

  press(control: Control, now: number): void {
    if (!this.gate.press(control)) return;
    const { step } = this;
    if (step === 'intro' || step === 'bridge' || step === 'bridge2' || step === 'done' || this.reviewing || this.cutting(now)) return;

    const kind = taskOf[step];
    const result = kind ? this.answerTaskStep(kind, control) : this.answerStep(control);
    if (!result) return;

    if (result === 'miss') {
      this.miss = control;
      this.misses += 1;
    } else if (step !== 'task' && step !== 'shimmy') {
      this.reviewing = true;
      this.miss = null;
      this.enteredAt = now;
      this.gate.invalidate();
    } else {
      this.enter(stepAfter(step), now);
    }
  }

  private answerTaskStep(kind: TaskKind, control: Control): TaskResult {
    const task: NeutralTask = { kind, shownAt: this.enteredAt, backed: this.backed };
    const result = answerTask(task, control, this.gate.held('down'), this.gate.held('back'));
    this.backed = task.backed;
    return result;
  }

  private answerStep(control: Control): TaskResult {
    const { step } = this;
    // Back is the shimmy, so it is a choice only while choosing; other movement is free.
    const choosing = step === 'probe' || step === 'exploit' || step === 'again' || step === 'shimmy';
    if (control === 'forward' || control === 'down' || control === 'up' || (control === 'back' && !choosing)) return null;
    return control === wanted[step] ? 'hit' : 'miss';
  }

  release(control: Control): void {
    this.gate.release(control);
  }

  private enter(step: TutorialStep, now: number): void {
    // A back already held when the whiff step opens counts, as it would in a match.
    this.backed = this.gate.held('back');
    this.step = step;
    this.reviewing = false;
    this.miss = null;
    this.enteredAt = now;
    this.gate.invalidate();
  }
}
