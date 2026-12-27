import { InputGate, type Control } from '../input/gate';
import { adaptedHabit, bestOptions, cellOf, judge, remember, type Observed, type Verdict } from './judge';
import type { ShimmyPrompt } from './match';
import { dealHabits, mulberry32, pickSlot, type Rng } from './scheduler';
import { judgeShimmyConfirm } from './shimmy';
import type { Cell, Grade, Level, OptionId, Pack, Slot } from './types';

export type DrillMode = 'reflex' | 'memory';
export type DrillPhase = 'scout' | 'ready' | 'prompt' | 'shimmyConfirm' | 'result' | 'done';
export type DrillPresetId = 'basic' | 'standard' | 'full';

export const drillPresets: Record<DrillPresetId, { label: string; short: string; habitIds: readonly string[] }> = {
  basic: { label: '初級セット', short: '初級', habitIds: ['guard', 'delayTech', 'mash', 'reversal'] },
  standard: { label: '中級セット', short: '中級', habitIds: ['guard', 'delayTech', 'mash', 'reversal', 'fuzzyMash', 'parry'] },
  full: {
    label: '上級セット', short: '上級',
    habitIds: ['guard', 'delayTech', 'mash', 'reversal', 'fuzzyMash', 'parry', 'fastJump', 'fuzzyJump'],
  },
};

export const drillTiming = {
  promptByLevel: {
    intro: 2400,
    middle: 2000,
    advanced: 1800,
    expert: 1800,
  } as Record<string, number>,
  delayedFrom: 900,
  /** The beat between leaving a pause and the next prompt, to get the hands back on the pad. */
  ready: 800,
  shimmyConfirm: 950,
  introShimmyConfirm: 1200,
  resultCorrect: 950,
  resultMiss: 1500,
};

export interface DrillRecord {
  index: number;
  slotId: string;
  habitId: string;
  option: OptionId | null;
  correct: boolean;
  grade: Grade;
  observation: string | null;
  verdict: Verdict;
  reactionMs: number | null;
  isRetry: boolean;
  shimmyConfirmed?: boolean;
  shimmyFailed?: 'wrongButton' | 'late';
}

export interface DrillHabitStat {
  habitId: string;
  attempts: number;
  correct: number;
  accuracy: number;
  avgMs: number | null;
}

export interface DrillSummary {
  mode: DrillMode;
  levelId: string;
  targetReps: number;
  totalAttempts: number;
  correctCount: number;
  accuracy: number;
  avgMs: number | null;
  bestStreak: number;
  habitStats: DrillHabitStat[];
}

export type DrillEvent =
  | { type: 'shimmyBait'; prompt: ShimmyPrompt }
  | { type: 'resolved'; record: DrillRecord };

const optionFor: Partial<Record<Control, OptionId>> = {
  light: 'meaty',
  heavy: 'delayed',
  throw: 'throw',
  back: 'shimmy',
};

/**
 * Zero-neutral, fighting-pad drill engine supporting two training modes:
 * - `reflex` (型打ち): instant habit -> counter knocks with reaction speed & miss-retry.
 * - `memory` (記憶連戦): rapid slot-cycling memory sparring with adaptation & zero neutral wait.
 */
export class Drill {
  readonly level: Level;
  readonly slots: Slot[];
  readonly scout: Record<string, Observed> = {};
  readonly gate = new InputGate();
  readonly records: DrillRecord[] = [];
  readonly targetReps: number;

  phase: DrillPhase;
  phaseStartedAt: number;
  slot: Slot;
  habitId: string;
  completed = 0;
  streak = 0;
  bestStreak = 0;
  isRetry = false;
  shimmyPrompt: ShimmyPrompt | null = null;

  private rng: Rng;
  private events: DrillEvent[] = [];
  private habits: Record<string, string> = {};
  private history: Record<string, Observed[]> = {};
  private shown: string[] = [];
  private missCounts: Record<string, number> = {};
  private pendingRetryHabit: string | null = null;
  private pendingShimmy: {
    slot: Slot;
    habitId: string;
    cell: Cell;
    reactionMs: number;
    isRetry: boolean;
  } | null = null;

  constructor(
    readonly pack: Pack,
    levelId: string,
    readonly mode: DrillMode,
    seed: number,
    now = 0,
    targetReps?: number,
    habitIds?: readonly string[],
  ) {
    const baseLevel = pack.levels.find((l) => l.id === levelId);
    if (!baseLevel) throw new Error(`unknown level: ${levelId}`);
    if (habitIds && habitIds.length > 0) {
      const basicSet = new Set(drillPresets.basic.habitIds);
      const validIds = habitIds.filter((id) => pack.habits.some((h) => h.id === id));
      const chosen = validIds.length > 0 ? validIds : [...drillPresets.basic.habitIds];
      const weightSource = pack.levels.find((l) => l.id === 'expert')?.habitWeights ?? baseLevel.habitWeights;
      const habitWeights = Object.fromEntries(chosen.map((id) => [id, weightSource[id] ?? baseLevel.habitWeights[id] ?? 15]));
      const needsDelayed = chosen.some((id) => !basicSet.has(id));
      const wanted: OptionId[] = needsDelayed ? ['meaty', 'delayed', 'throw', 'shimmy'] : ['meaty', 'throw', 'shimmy'];
      const optionIds = wanted.filter((o) => pack.options.some((p) => p.id === o));
      this.level = {
        ...baseLevel,
        optionIds,
        habitWeights,
      };
    } else {
      this.level = baseLevel;
    }
    this.slots = pack.slots;
    this.rng = mulberry32(seed);
    this.targetReps = targetReps ?? 20;
    this.phaseStartedAt = now;

    if (mode === 'memory') {
      this.habits = dealHabits(pack, this.level, this.slots, this.rng);
      const probe: OptionId = this.level.optionIds.includes('meaty') ? 'meaty' : this.level.optionIds[0]!;
      for (const s of this.slots) {
        const { observation } = cellOf(pack, this.habits[s.id]!, probe);
        const seen: Observed = { option: probe, observation, scouted: true, habit: this.habits[s.id]! };
        this.scout[s.id] = seen;
        this.history[s.id] = [seen];
      }
      this.slot = this.slots[0]!;
      this.habitId = this.habits[this.slot.id]!;
      this.phase = 'scout';
    } else {
      this.slot = this.slots[0]!;
      this.habitId = this.pickReflexHabit(null);
      this.phase = 'prompt';
    }
  }

  promptLimitMs(): number {
    return drillTiming.promptByLevel[this.level.id] ?? 2000;
  }

  resultDurationMs(): number {
    const last = this.lastRecord();
    if (!last) return drillTiming.resultCorrect;
    return last.correct ? drillTiming.resultCorrect : drillTiming.resultMiss;
  }

  lastRecord(): DrillRecord | undefined {
    return this.records[this.records.length - 1];
  }

  slotHistory(slotId: string): readonly Observed[] {
    return this.history[slotId] ?? [];
  }

  drainEvents(): DrillEvent[] {
    return this.events.splice(0);
  }

  press(control: Control, now: number): void {
    if (!this.gate.press(control)) return;

    if (this.phase === 'scout') {
      if (now - this.phaseStartedAt >= 400 && (control === 'light' || control === 'heavy' || control === 'throw' || control === 'back')) {
        this.beginNextPrompt(now);
      }
      return;
    }

    if (this.phase === 'result') {
      // Allow players to skip straight to the next rep once the result has lingered briefly.
      if (now - this.phaseStartedAt >= 260 && (control === 'light' || control === 'heavy' || control === 'throw' || control === 'back' || control === 'offense')) {
        this.advanceAfterResult(now);
      }
      return;
    }

    if (this.phase === 'prompt') {
      const option = optionFor[control];
      if (!option || !this.level.optionIds.includes(option)) return;
      const elapsed = Math.max(0, now - this.phaseStartedAt);
      this.submitOption(option, elapsed, now);
      return;
    }

    if (this.phase === 'shimmyConfirm') {
      if (control === 'light' || control === 'heavy' || control === 'throw') {
        this.resolveShimmy(control, now);
      }
    }
  }

  release(control: Control): void {
    this.gate.release(control);
  }

  /** For a pause, when release events may never arrive. The caller stops the clock until `resume`. */
  interrupt(): void {
    this.gate.reset();
  }

  /**
   * Leaves a pause. An unanswered prompt was in view with the clock stopped, so it is dropped
   * unrecorded and another is dealt with its full time, after a ready beat. Any of them can
   * come, the dropped one included, or the next answer could be prepared while paused.
   */
  resume(now: number): void {
    if (this.phase === 'prompt' || this.phase === 'shimmyConfirm') {
      this.shimmyPrompt = null;
      this.pendingShimmy = null;
      this.shown.pop();
    } else if (this.phase !== 'ready') {
      return;
    }
    this.enter('ready', now);
  }

  /** Leaves the memory mode's opening briefing, which waits for the player. */
  begin(now: number): void {
    if (this.phase === 'scout') this.beginNextPrompt(now);
  }

  tick(now: number): void {
    const elapsed = now - this.phaseStartedAt;
    if (this.phase === 'ready' && elapsed >= drillTiming.ready) {
      this.beginNextPrompt(now, true);
    } else if (this.phase === 'prompt' && elapsed >= this.promptLimitMs()) {
      this.submitOption(null, null, now);
    } else if (this.phase === 'shimmyConfirm' && this.shimmyPrompt && now >= this.shimmyPrompt.deadlineAt) {
      this.resolveShimmy(null, now);
    } else if (this.phase === 'result' && elapsed >= this.resultDurationMs()) {
      this.advanceAfterResult(now);
    }
  }

  summarize(): DrillSummary {
    const totalAttempts = this.records.length;
    const correctCount = this.records.filter((r) => r.correct).length;
    const timed = this.records.filter((r) => r.reactionMs !== null);
    const avgMs = timed.length > 0 ? Math.round(timed.reduce((s, r) => s + r.reactionMs!, 0) / timed.length) : null;

    const byHabit = new Map<string, DrillRecord[]>();
    for (const r of this.records) {
      const list = byHabit.get(r.habitId) ?? [];
      list.push(r);
      byHabit.set(r.habitId, list);
    }

    const habitStats: DrillHabitStat[] = [...byHabit.entries()].map(([habitId, list]) => {
      const hits = list.filter((r) => r.correct).length;
      const rTimes = list.filter((r) => r.reactionMs !== null);
      return {
        habitId,
        attempts: list.length,
        correct: hits,
        accuracy: list.length === 0 ? 0 : hits / list.length,
        avgMs: rTimes.length > 0 ? Math.round(rTimes.reduce((s, r) => s + r.reactionMs!, 0) / rTimes.length) : null,
      };
    });

    // Weakest first: lowest accuracy, then slowest average reaction time.
    habitStats.sort((a, b) => a.accuracy - b.accuracy || (b.avgMs ?? 0) - (a.avgMs ?? 0));

    return {
      mode: this.mode,
      levelId: this.level.id,
      targetReps: this.targetReps,
      totalAttempts,
      correctCount,
      accuracy: totalAttempts === 0 ? 0 : correctCount / totalAttempts,
      avgMs,
      bestStreak: this.bestStreak,
      habitStats,
    };
  }

  private enter(phase: DrillPhase, now: number): void {
    this.phase = phase;
    this.phaseStartedAt = now;
    this.gate.invalidate();
  }

  private pickReflexHabit(exclude: string | null): string {
    const ids = Object.keys(this.level.habitWeights);
    const pool = ids.length > 1 && exclude ? ids.filter((id) => id !== exclude) : ids;
    const weights = pool.map((id) => (this.level.habitWeights[id] ?? 1) * (1 + (this.missCounts[id] ?? 0) * 2.5));
    const total = weights.reduce((a, b) => a + b, 0);
    let roll = this.rng() * total;
    for (let i = 0; i < pool.length; i += 1) {
      roll -= weights[i]!;
      if (roll <= 0) return pool[i]!;
    }
    return pool[pool.length - 1]!;
  }

  /** `redeal` draws without looking at what was asked before, which would give the next one away. */
  private beginNextPrompt(now: number, redeal = false): void {
    if (this.mode === 'reflex') {
      if (this.pendingRetryHabit) {
        this.habitId = this.pendingRetryHabit;
        this.pendingRetryHabit = null;
        this.isRetry = true;
      } else {
        this.habitId = this.pickReflexHabit(redeal ? null : this.habitId);
        this.isRetry = false;
      }
      this.slot = this.slots[0]!;
    } else {
      this.slot = pickSlot(this.slots, redeal ? [] : this.shown, this.rng);
      this.shown.push(this.slot.id);
      this.habitId = this.habits[this.slot.id]!;
      this.isRetry = false;
    }
    this.enter('prompt', now);
  }

  private advanceAfterResult(now: number): void {
    if (this.completed >= this.targetReps) {
      this.enter('done', now);
    } else {
      this.beginNextPrompt(now);
    }
  }

  private submitOption(option: OptionId | null, reactionMs: number | null, now: number): void {
    const cell = option ? cellOf(this.pack, this.habitId, option) : null;

    if (
      option === 'shimmy' &&
      cell &&
      (cell.observation === 'techWhiff' || cell.observation === 'parryWhiff' || cell.observation === 'reversalWhiff')
    ) {
      const requiredControl: 'heavy' | 'throw' = cell.observation === 'parryWhiff' ? 'throw' : 'heavy';
      const dur = this.level.id === 'intro' ? drillTiming.introShimmyConfirm : drillTiming.shimmyConfirm;
      this.shimmyPrompt = {
        observation: cell.observation,
        requiredControl,
        startedAt: now,
        deadlineAt: now + dur,
      };
      this.pendingShimmy = {
        slot: this.slot,
        habitId: this.habitId,
        cell,
        reactionMs: reactionMs ?? 0,
        isRetry: this.isRetry,
      };
      this.enter('shimmyConfirm', now);
      this.events.push({ type: 'shimmyBait', prompt: this.shimmyPrompt });
      return;
    }

    if (this.mode === 'reflex') {
      const correct = option !== null && bestOptions(this.pack, this.level, this.habitId).includes(option);
      const grade: Grade = cell?.grade ?? 'loss';
      const verdict: Verdict = option === null ? 'timeout' : correct ? 'read' : grade === 'loss' ? 'miss' : 'probe';
      this.finalizeRecord(
        {
          index: this.records.length,
          slotId: this.slot.id,
          habitId: this.habitId,
          option,
          correct,
          grade,
          observation: cell?.observation ?? null,
          verdict,
          reactionMs: reactionMs === null ? null : Math.round(reactionMs),
          isRetry: this.isRetry,
        },
        cell,
        now,
      );
      return;
    }

    const history = this.slotHistory(this.slot.id);
    const verdict: Verdict = option ? judge(this.pack, this.level, history, this.habitId, option) : 'timeout';
    const correct = verdict === 'read' || verdict === 'safe';
    this.finalizeRecord(
      {
        index: this.records.length,
        slotId: this.slot.id,
        habitId: this.habitId,
        option,
        correct,
        grade: cell?.grade ?? 'loss',
        observation: cell?.observation ?? null,
        verdict,
        reactionMs: reactionMs === null ? null : Math.round(reactionMs),
        isRetry: false,
      },
      cell,
      now,
    );
  }

  private resolveShimmy(control: Control | null, now: number): void {
    const prompt = this.shimmyPrompt!;
    const pending = this.pendingShimmy!;
    this.shimmyPrompt = null;
    this.pendingShimmy = null;

    const { confirmed, mark } = judgeShimmyConfirm(prompt.requiredControl, control);
    let verdict: Verdict;
    let correct: boolean;
    if (this.mode === 'reflex') {
      const isBest = bestOptions(this.pack, this.level, pending.habitId).includes('shimmy');
      correct = confirmed && isBest;
      verdict = !confirmed ? (control === null ? 'timeout' : 'miss') : isBest ? 'read' : 'probe';
    } else {
      const history = this.slotHistory(pending.slot.id);
      const baseVerdict = judge(this.pack, this.level, history, pending.habitId, 'shimmy');
      correct = confirmed && (baseVerdict === 'read' || baseVerdict === 'safe');
      verdict = confirmed ? baseVerdict : control === null ? 'timeout' : 'miss';
    }

    const grade: Grade = confirmed ? pending.cell.grade : 'loss';
    this.finalizeRecord(
      {
        index: this.records.length,
        slotId: pending.slot.id,
        habitId: pending.habitId,
        option: 'shimmy',
        correct,
        grade,
        observation: pending.cell.observation,
        verdict,
        reactionMs: Math.round(pending.reactionMs),
        isRetry: pending.isRetry,
        ...mark,
      },
      pending.cell,
      now,
      confirmed,
    );
  }

  private finalizeRecord(record: DrillRecord, cell: Cell | null, now: number, allowAdapt = true): void {
    if (this.mode === 'reflex') {
      if (record.correct) {
        this.streak += 1;
        this.bestStreak = Math.max(this.bestStreak, this.streak);
        if (!record.isRetry) this.completed += 1;
      } else {
        this.streak = 0;
        this.missCounts[record.habitId] = (this.missCounts[record.habitId] ?? 0) + 1;
        this.pendingRetryHabit = record.habitId;
      }
    } else {
      if (record.option && cell) {
        const prev = this.slotHistory(record.slotId);
        const next = remember(this.pack, this.level, prev, { option: record.option, observation: cell.observation });
        this.history[record.slotId] = next;
        if (allowAdapt) {
          this.habits[record.slotId] = adaptedHabit(this.pack, this.level, record.habitId, next, record.option, this.rng);
        }
      }
      if (record.correct) {
        this.streak += 1;
        this.bestStreak = Math.max(this.bestStreak, this.streak);
      } else {
        this.streak = 0;
      }
      this.completed += 1;
    }

    this.records.push(record);
    this.enter('result', now);
    this.events.push({ type: 'resolved', record });
  }
}
