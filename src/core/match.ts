import { InputGate, type Control } from '../input/gate';
import { adaptedHabit, candidates, cellOf, judge, remember, type Observed, type Verdict } from './judge';
import { answerTask, canKeisei, makeTask, taskLimits, type NeutralTask, type TaskKind } from './neutral';
import { dealHabits, mulberry32, pickSlot, slotsFor, type Rng, type Tempo } from './scheduler';
import type { Grade, Level, OptionId, Pack, Slot } from './types';

export const timing = {
  roundStart: 1500,
  round: 60_000,
  cutIn: 250,
  /** Lets a reaction aimed at the neutral task land before choices are accepted. */
  afterTask: 700,
  decide: 1800,
  delayedFrom: 900,
  result: 1100,
  resume: 300,
  roundBreak: 4000,
  taskGap: [500, 1100] as const,
  /** How long the offense button stays lit after winning a neutral exchange. */
  offenseWindow: 800,
  /** Extra round length for the intro level, so first-timers aren't rushed. */
  introBonusTime: 15_000,
  /** The intro level's first stretch of each round is neutral tasks only, no offense. */
  introGrace: 15_000,
};

/**
 * Which slot a won neutral exchange opens the offense window on. Tied to this pack's
 * convention that slot 'A' is the knockdown situation and 'B' is the guard-advantage one;
 * a future pack with different slot ids would need this made configurable.
 */
const routeSlot: Record<TaskKind, string> = { jump: 'A', rush: 'B', whiff: 'A' };

export type Phase = 'roundStart' | 'neutral' | 'cutIn' | 'decide' | 'result' | 'resume' | 'roundBreak' | 'matchResult';

export interface MatchConfig {
  levelId: string;
  rounds: number;
  tempo: Tempo;
  seed: number;
}

export interface Decision {
  round: number;
  slotId: string;
  habitId: string;
  option: OptionId | null;
  grade: Grade | null;
  observation: string | null;
  verdict: Verdict;
  /** Whether anything had been seen in this slot before the choice. */
  informed: boolean;
  /** Candidates left before the choice. */
  candidates: number;
  /** 1 for the first time this slot appears. */
  appearance: number;
  sinceLastMs: number | null;
  pressedAtMs: number | null;
  neutralHits: number;
  neutralMisses: number;
}

export type MatchEvent =
  | { type: 'roundStart' | 'cutIn' | 'roundBreak' | 'matchResult' }
  | { type: 'task'; result: 'hit' | 'miss' }
  | { type: 'keisei'; result: 'guard' | 'hit' }
  | { type: 'decided'; decision: Decision };

const optionFor: Partial<Record<Control, OptionId>> = { light: 'meaty', throw: 'throw', back: 'shimmy' };

/** A whole match, driven by an externally supplied game clock in milliseconds. */
export class Match {
  readonly level: Level;
  readonly slots: Slot[];
  readonly habits: Record<string, string>;
  readonly gate = new InputGate();
  readonly decisions: Decision[] = [];
  phase: Phase = 'roundStart';
  phaseStartedAt: number;
  round = 1;
  roundEndsAt = 0;
  slot: Slot | null = null;
  task: NeutralTask | null = null;
  lastTask: { result: 'hit' | 'miss'; at: number; kind: TaskKind; reason?: 'late' | 'wrongButton' } | null = null;
  neutralHits = 0;
  neutralMisses = 0;
  /** Set once a neutral exchange is won; press 'offense' before it lapses to cut in. */
  offenseWindowUntil: number | null = null;
  /** How many keisei pokes landed (display only; never affects read rate). */
  keiseiHits = 0;
  lastKeisei: { result: 'guard' | 'hit'; at: number } | null = null;
  /** A voided match keeps playing but never counts as a record. */
  voided = false;
  private events: MatchEvent[] = [{ type: 'roundStart' }];
  private rng: Rng;
  private nextTaskAt = 0;
  private taskShownAt = -Infinity;
  private decideFrom = 0;
  private offenseSlotId: string | null = null;
  private lastKeiseiAt = -Infinity;
  private roundNeutralStartedAt = -Infinity;
  private shown: string[] = [];
  private history: Record<string, Observed[]> = {};
  private lastSeenAt: Record<string, number> = {};

  constructor(
    readonly pack: Pack,
    readonly config: MatchConfig,
    now: number,
  ) {
    const level = pack.levels.find((l) => l.id === config.levelId);
    if (!level) throw new Error(`unknown level: ${config.levelId}`);
    this.level = level;
    this.rng = mulberry32(config.seed);
    this.slots = slotsFor(pack, config.rounds);
    this.habits = dealHabits(pack, level, this.slots, this.rng);
    this.phaseStartedAt = now;
  }

  drainEvents(): MatchEvent[] {
    return this.events.splice(0);
  }

  lastDecision(): Decision | undefined {
    return this.decisions[this.decisions.length - 1];
  }

  tick(now: number): void {
    const elapsed = now - this.phaseStartedAt;
    switch (this.phase) {
      case 'roundStart':
        if (elapsed >= timing.roundStart) {
          const bonus = this.level.id === 'intro' ? timing.introBonusTime : 0;
          this.roundEndsAt = now + timing.round + bonus;
          this.roundNeutralStartedAt = now;
          this.enterNeutral(now);
        }
        break;
      case 'neutral':
        this.tickNeutral(now);
        break;
      case 'cutIn':
        if (now >= this.decideFrom) this.enter('decide', now);
        break;
      case 'decide':
        if (elapsed >= timing.decide) this.decide(null, now);
        break;
      case 'result':
        if (elapsed >= timing.result) this.enter('resume', now);
        break;
      case 'resume':
        if (elapsed >= timing.resume) {
          if (now >= this.roundEndsAt) this.endRound(now);
          else this.enterNeutral(now);
        }
        break;
      case 'roundBreak':
        if (elapsed >= timing.roundBreak) {
          this.round += 1;
          this.enter('roundStart', now);
          this.events.push({ type: 'roundStart' });
        }
        break;
      case 'matchResult':
        break;
    }
  }

  press(control: Control, now: number): void {
    if (!this.gate.press(control)) return;
    if (this.phase === 'neutral' && control === 'offense') {
      this.tryOffense(now);
    } else if (this.phase === 'neutral' && this.task) {
      const result = answerTask(this.task, control, this.gate.held('down'), this.gate.held('back'));
      if (result) this.finishTask(result, now, result === 'miss' ? 'wrongButton' : undefined);
    } else if (this.phase === 'neutral' && control === 'light' && this.canPokeNow(now)) {
      this.keisei(now);
    } else if (this.phase === 'decide') {
      let option = optionFor[control];
      if (!option) return;
      const late = now - this.phaseStartedAt >= timing.delayedFrom;
      if (option === 'meaty' && late && this.level.optionIds.includes('delayed')) option = 'delayed';
      this.decide(option, now);
    }
  }

  release(control: Control): void {
    this.gate.release(control);
  }

  /**
   * Drops an interrupt cut short by a pause, so it never counts as seen.
   * Pausing by hand while a choice is pending would buy thinking time, so it voids the match.
   */
  interrupt(now: number, byHand = false): void {
    this.gate.reset();
    if (this.phase === 'cutIn' || this.phase === 'decide') {
      if (byHand) this.voided = true;
      this.shown.pop();
      this.slot = null;
      this.enter('resume', now);
    } else if (this.phase === 'neutral') {
      this.task = null;
      this.nextTaskAt = now + timing.taskGap[1];
      this.offenseWindowUntil = null;
      this.offenseSlotId = null;
    }
  }

  private enter(phase: Phase, now: number): void {
    this.phase = phase;
    this.phaseStartedAt = now;
    this.gate.invalidate();
  }

  private enterNeutral(now: number): void {
    this.enter('neutral', now);
    this.slot = null;
    this.task = null;
    this.nextTaskAt = now + timing.taskGap[0];
    this.offenseWindowUntil = null;
    this.offenseSlotId = null;
  }

  private tickNeutral(now: number): void {
    if (this.offenseWindowUntil !== null && now > this.offenseWindowUntil) {
      this.offenseWindowUntil = null;
      this.offenseSlotId = null;
    }
    if (now >= this.roundEndsAt) {
      this.endRound(now);
    } else if (this.task) {
      if (now - this.task.shownAt >= taskLimits[this.task.kind]) this.finishTask('miss', now, 'late');
    } else if (now >= this.nextTaskAt) {
      this.task = makeTask(now, this.rng);
      this.taskShownAt = now;
    }
  }

  /** Whether the intro level's opening stretch of this round should stay task-only, no offense. */
  private inGrace(now: number): boolean {
    return this.level.id === 'intro' && now - this.roundNeutralStartedAt < timing.introGrace;
  }

  /** Whether a fresh light press right now would land as a keisei poke. The UI hints off this too. */
  canPokeNow(now: number): boolean {
    return (
      this.phase === 'neutral' &&
      this.task === null &&
      (this.offenseWindowUntil === null || now > this.offenseWindowUntil) &&
      !this.inGrace(now) &&
      canKeisei(now, false, this.lastTask?.at ?? -Infinity, this.lastKeiseiAt)
    );
  }

  private finishTask(result: 'hit' | 'miss', now: number, reason?: 'late' | 'wrongButton'): void {
    const kind = this.task!.kind;
    if (result === 'hit') this.neutralHits += 1;
    else this.neutralMisses += 1;
    this.task = null;
    this.lastTask = reason ? { result, at: now, kind, reason } : { result, at: now, kind };
    const [min, max] = timing.taskGap;
    this.nextTaskAt = now + min + this.rng() * (max - min);
    // Pushes nextTaskAt out past the window too, so it opens after finishTask sets it.
    if (result === 'hit' && !this.inGrace(now)) this.openOffenseWindow(now, routeSlot[kind]);
    this.events.push({ type: 'task', result });
  }

  /** A poke thrown into empty neutral: lands on whichever of B/C hasn't been visited lately. */
  private keisei(now: number): void {
    this.lastKeiseiAt = now;
    const choices = this.slots.filter((s) => s.id !== 'A');
    const slot = choices.length > 1 ? pickSlot(choices, this.shown, this.rng) : choices[0]!;
    const result = slot.id === 'C' ? 'hit' : 'guard';
    if (result === 'hit') this.keiseiHits += 1;
    this.lastKeisei = { result, at: now };
    this.openOffenseWindow(now, slot.id);
    this.events.push({ type: 'keisei', result });
  }

  /** Lights the offense button up until `timing.offenseWindow` passes, holding off the next task meanwhile. */
  private openOffenseWindow(now: number, slotId: string): void {
    this.offenseWindowUntil = now + timing.offenseWindow;
    this.offenseSlotId = slotId;
    this.nextTaskAt = Math.max(this.nextTaskAt, this.offenseWindowUntil);
  }

  private tryOffense(now: number): void {
    if (this.offenseWindowUntil === null || now > this.offenseWindowUntil) return;
    const slotId = this.offenseSlotId!;
    this.offenseWindowUntil = null;
    this.offenseSlotId = null;
    this.cutIn(now, slotId);
  }

  private cutIn(now: number, slotId: string): void {
    this.slot = this.slots.find((s) => s.id === slotId)!;
    this.shown.push(this.slot.id);
    this.task = null;
    this.decideFrom = Math.max(now + timing.cutIn, this.taskShownAt + timing.afterTask);
    this.enter('cutIn', now);
    this.events.push({ type: 'cutIn' });
  }

  private decide(option: OptionId | null, now: number): void {
    const slot = this.slot!;
    const habitId = this.habits[slot.id]!;
    const history = (this.history[slot.id] ??= []);
    const pool = candidates(this.pack, this.level, history);
    const cell = option ? cellOf(this.pack, habitId, option) : null;
    const lastSeen = this.lastSeenAt[slot.id];
    const decision: Decision = {
      round: this.round,
      slotId: slot.id,
      habitId,
      option,
      grade: cell?.grade ?? null,
      observation: cell?.observation ?? null,
      verdict: option ? judge(this.pack, this.level, history, habitId, option) : 'timeout',
      informed: history.length > 0,
      candidates: pool.length,
      appearance: this.shown.filter((id) => id === slot.id).length,
      sinceLastMs: lastSeen === undefined ? null : now - lastSeen,
      pressedAtMs: option ? now - this.phaseStartedAt : null,
      neutralHits: this.neutralHits,
      neutralMisses: this.neutralMisses,
    };
    if (option && cell) {
      const next = remember(this.pack, this.level, history, { option, observation: cell.observation });
      this.history[slot.id] = next;
      this.habits[slot.id] = adaptedHabit(this.pack, habitId, next, option, this.rng);
    }
    this.lastSeenAt[slot.id] = now;
    this.decisions.push(decision);
    this.enter('result', now);
    this.events.push({ type: 'decided', decision });
  }

  private endRound(now: number): void {
    this.task = null;
    this.slot = null;
    this.offenseWindowUntil = null;
    this.offenseSlotId = null;
    const last = this.round >= this.config.rounds;
    this.enter(last ? 'matchResult' : 'roundBreak', now);
    this.events.push({ type: last ? 'matchResult' : 'roundBreak' });
  }
}
