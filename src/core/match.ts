import { InputGate, type Control } from '../input/gate';
import { candidates, cellOf, judge, remember, streak, type Observed, type Verdict } from './judge';
import { answerTask, makeTask, taskLimits, type NeutralTask } from './neutral';
import { dealHabits, mulberry32, nextInterval, pickSlot, slotsFor, type Rng, type Tempo } from './scheduler';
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
};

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
  lastTask: { result: 'hit' | 'miss'; at: number } | null = null;
  neutralHits = 0;
  neutralMisses = 0;
  /** A voided match keeps playing but never counts as a record. */
  voided = false;
  private events: MatchEvent[] = [{ type: 'roundStart' }];
  private rng: Rng;
  private nextCutInAt = 0;
  private nextTaskAt = 0;
  private taskShownAt = -Infinity;
  private decideFrom = 0;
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
          this.roundEndsAt = now + timing.round;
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
    if (this.phase === 'neutral' && this.task) {
      const result = answerTask(this.task, control, this.gate.held('down'), this.gate.held('back'));
      if (result) this.finishTask(result, now);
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
    this.nextCutInAt = now + nextInterval(this.config.tempo, this.rng);
  }

  private tickNeutral(now: number): void {
    if (now >= this.roundEndsAt) {
      this.endRound(now);
    } else if (now >= this.nextCutInAt) {
      this.cutIn(now);
    } else if (this.task) {
      if (now - this.task.shownAt >= taskLimits[this.task.kind]) this.finishTask('miss', now);
    } else if (now >= this.nextTaskAt) {
      this.task = makeTask(now, this.rng);
      this.taskShownAt = now;
    }
  }

  private finishTask(result: 'hit' | 'miss', now: number): void {
    if (result === 'hit') this.neutralHits += 1;
    else this.neutralMisses += 1;
    this.task = null;
    this.lastTask = { result, at: now };
    const [min, max] = timing.taskGap;
    this.nextTaskAt = now + min + this.rng() * (max - min);
    this.events.push({ type: 'task', result });
  }

  private cutIn(now: number): void {
    this.slot = pickSlot(this.slots, this.shown, this.rng);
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
      this.adapt(slot.id, option, next);
    }
    this.lastSeenAt[slot.id] = now;
    this.decisions.push(decision);
    this.enter('result', now);
    this.events.push({ type: 'decided', decision });
  }

  private adapt(slotId: string, option: OptionId, history: readonly Observed[]): void {
    const rule = this.pack.adaptations.find((a) => a.option === option && a.from.includes(this.habits[slotId]!));
    if (!rule) return;
    const chance = Math.min(0.7, 0.35 * (streak(history, option) - 1));
    if (chance > 0 && this.rng() < chance) this.habits[slotId] = rule.to;
  }

  private endRound(now: number): void {
    this.task = null;
    this.slot = null;
    const last = this.round >= this.config.rounds;
    this.enter(last ? 'matchResult' : 'roundBreak', now);
    this.events.push({ type: last ? 'matchResult' : 'roundBreak' });
  }
}
