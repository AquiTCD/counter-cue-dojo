import { InputGate, type Control } from '../input/gate';
import { adaptedHabit, advise, candidates, cellOf, judge, remember, type Observed, type Verdict } from './judge';
import {
  answerTask,
  canKeisei,
  drawWindupMs,
  heavyPokeCooldown,
  heavyPokeHitRecoveryMs,
  heavyPokeReach,
  heavyPokeStartupMs,
  heavyPokeWhiffLockMs,
  keiseiCooldownAfterTask,
  keiseiReach,
  keiseiWhiffLockMs,
  pickTaskKind,
  taskLimits,
  type NeutralTask,
  type TaskKind,
} from './neutral';
import { levelFor, type CustomRules } from './presets';
import { dealHabits, mulberry32, nextTaskGap, pickSlot, slotsFor, type Rng, type Tempo } from './scheduler';
import { judgeShimmyConfirm } from './shimmy';
import { Spacing } from './spacing';
import type { Cell, Grade, Level, OptionId, Pack, Slot } from './types';

export const maxOffenseGauge = 2;
export const offenseEmptyLockMs = 520;

export const timing = {
  roundStart: 1500,
  round: 90_000,
  cutIn: 760,
  /** The knockdown combo runs longer, so the foe is seen floating before it lands. */
  sweepCutIn: 1200,
  /** Lets a reaction aimed at the neutral task land before choices are accepted. */
  afterTask: 700,
  decide: 1800,
  /** Legacy timing constant kept for flow contract; `delayed` now uses the dedicated `heavy` button. */
  delayedFrom: 900,
  shimmyConfirm: 950,
  introShimmyConfirm: 1200,
  result: 1400,
  introResult: 2400,
  resume: 300,
  /** The least time after a pause before the foe's next motion can show, so resuming is no ambush. */
  resumeMargin: 600,
  roundBreak: 4000,
  taskGap: [500, 1100] as const,
  /** How long the offense button stays lit after winning a neutral exchange. */
  offenseWindow: 1400,
  /** Extra round length for the intro level, so first-timers aren't rushed. */
  introBonusTime: 0,
};

const forwardSpeed = 55; // distance units / sec
const backSpeed = 45; // distance units / sec

export type CutInKind = 'antiairDash' | 'sweepCombo' | 'guardString';

/** All neutral task counters route to Slot A (knockdown oki). */
const routeSlot: Record<TaskKind, string> = { jump: 'A', rush: 'A', whiff: 'A' };
export const cutInMs = (kind: CutInKind | null): number => (kind === 'sweepCombo' ? timing.sweepCutIn : timing.cutIn);

const routeCutIn: Record<TaskKind, CutInKind> = {
  jump: 'antiairDash',
  rush: 'sweepCombo',
  whiff: 'sweepCombo',
};

export type Phase =
  | 'roundStart'
  | 'neutral'
  | 'cutIn'
  | 'decide'
  | 'shimmyConfirm'
  | 'result'
  | 'resume'
  | 'roundBreak'
  | 'matchResult';

/** Why a neutral task was missed; `paused` is a pause by hand once the foe's motion showed. */
export type MissReason = 'late' | 'wrongButton' | 'early' | 'paused';

export interface ShimmyPrompt {
  observation: 'techWhiff' | 'parryWhiff' | 'reversalWhiff';
  requiredControl: 'heavy' | 'throw';
  startedAt: number;
  deadlineAt: number;
}

export interface MatchConfig {
  levelId: string;
  rounds: number;
  tempo: Tempo;
  seed: number;
  /** Free-form practice rules; a match with them is never recorded. */
  custom?: CustomRules;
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
  shimmyFailed?: 'wrongButton' | 'late';
  shimmyConfirmed?: boolean;
}

export type MatchEvent =
  | { type: 'roundStart' | 'cutIn' | 'roundBreak' | 'matchResult' | 'heavyWindup' | 'rushTell' | 'offenseEmpty' }
  | { type: 'shimmyBait'; prompt: ShimmyPrompt }
  | { type: 'task'; result: 'hit' | 'miss' }
  | { type: 'keisei'; result: 'guard' | 'hit' | 'whiff'; strength: 'light' | 'heavy' }
  | { type: 'decided'; decision: Decision };

const optionFor: Partial<Record<Control, OptionId>> = {
  light: 'meaty',
  heavy: 'delayed',
  throw: 'throw',
  back: 'shimmy',
};

/** A whole match, driven by an externally supplied game clock in milliseconds. */
const briefingHoldMs = 400;

export class Match {
  readonly level: Level;
  readonly slots: Slot[];
  readonly habits: Record<string, string>;
  /** Fair opening scouting observation given for every slot before Round 1 starts. */
  readonly scout: Record<string, Observed> = {};
  readonly gate = new InputGate();
  readonly decisions: Decision[] = [];
  phase: Phase = 'roundStart';
  phaseStartedAt: number;
  round = 1;
  roundEndsAt = 0;
  slot: Slot | null = null;
  task: NeutralTask | null = null;
  lastTask: { result: 'hit' | 'miss'; at: number; kind: TaskKind; reason?: MissReason } | null = null;
  neutralHits = 0;
  neutralMisses = 0;
  /** Set once a neutral exchange is won; press 'offense' before it lapses to cut in. */
  offenseWindowUntil: number | null = null;
  /** Chase gauge: self-initiated pokes spend 1 bar; neutral task counters are free and restore +1. */
  offenseGauge = maxOffenseGauge;
  lastOffenseEmptyAt = -Infinity;
  /** Active shimmy punish-confirm prompt when a bait catches throw/parry/reversal whiff. */
  shimmyPrompt: ShimmyPrompt | null = null;
  /** How many keisei pokes landed (display only; never affects read rate). */
  keiseiHits = 0;
  lastKeisei: { result: 'guard' | 'hit' | 'whiff'; at: number; strength: 'light' | 'heavy' } | null = null;
  /** A voided match keeps playing but never counts as a record. */
  voided = false;
  private events: MatchEvent[] = [{ type: 'roundStart' }];
  private rng: Rng;
  private spacing: Spacing;
  /** Distance offset driven by player walk input during neutral; resets each round. */
  private playerDistanceOffset = 0;
  /** ms accumulated only while phase is 'neutral'; frozen (not reset) outside it. Feeds `distance`. */
  private neutralElapsedMs = 0;
  private neutralTickAt = -Infinity;
  /** Recovery lock after a poke whiff or hit follow-through. */
  private whiffLockUntil = -Infinity;
  private whiffLockDurationMs = 0;
  private pendingHeavyPoke: { startedAt: number; landsAt: number } | null = null;
  private lastHeavyPokeAt = -Infinity;
  private lastPlayerAction: {
    kind: 'poke' | 'pokeWhiff' | 'heavyStartup' | 'heavyHit' | 'heavyWhiff' | 'counter';
    at: number;
    taskKind?: TaskKind;
  } | null = null;
  /** The next task's kind and timing, drawn before the task exists, so its wind-up can be a real tell. */
  private upcomingTaskInfo: { kind: TaskKind; at: number; windupMs: number; eased?: boolean } | null = null;
  /** When a chase window dropped by a pause would have closed: no new poke before then, as if it were still open. */
  private droppedWindowUntil = -Infinity;
  private taskShownAt = -Infinity;
  private decideFrom = 0;
  private offenseSlotId: string | null = null;
  private offenseCutInKind: CutInKind | null = null;
  private activeCutInKind: CutInKind | null = null;
  private offenseWindowCost: 0 | 1 = 0;
  /** What the running chase paid, to give back if an interrupt discards the exchange. */
  private chaseCost: 0 | 1 = 0;
  private pendingShimmy: {
    slot: Slot;
    habitId: string;
    cell: Cell;
    pressedAtMs: number;
    sinceLastMs: number | null;
    poolLen: number;
    appearance: number;
  } | null = null;
  private lastKeiseiAt = -Infinity;
  private shown: string[] = [];
  private history: Record<string, Observed[]> = {};
  private lastSeenAt: Record<string, number> = {};

  constructor(
    readonly pack: Pack,
    readonly config: MatchConfig,
    now: number,
  ) {
    const level = levelFor(pack, config);
    this.level = level;
    this.rng = mulberry32(config.seed);
    this.slots = slotsFor(pack, config.rounds);
    this.habits = dealHabits(pack, level, this.slots, this.rng);
    const probe: OptionId = level.optionIds.includes('meaty') ? 'meaty' : level.optionIds[0]!;
    for (const slot of this.slots) {
      const { observation } = cellOf(pack, this.habits[slot.id]!, probe);
      const seen: Observed = { option: probe, observation, scouted: true, habit: this.habits[slot.id]! };
      this.scout[slot.id] = seen;
      this.history[slot.id] = [seen];
    }
    this.spacing = new Spacing(config.seed ^ (this.round * 0x1000193));
    this.phaseStartedAt = now;
  }

  drainEvents(): MatchEvent[] {
    return this.events.splice(0);
  }

  lastDecision(): Decision | undefined {
    return this.decisions[this.decisions.length - 1];
  }

  /** The opponent's current spacing, 0 (close) to 100 (far). Combines opponent walk and player walk. */
  get distance(): number {
    return Math.max(0, Math.min(100, this.spacing.distanceAt(this.neutralElapsedMs) + this.playerDistanceOffset));
  }

  /** Player-driven walk offset (0 when the player hasn't walked this round). */
  get playerOffset(): number {
    return this.playerDistanceOffset;
  }

  /** Gauge cost of the currently open offense window (`0` for free task counters, `1` for self-initiated pokes). */
  get offenseCost(): 0 | 1 {
    return this.offenseWindowCost;
  }

  /** Which cut-in transition animation is currently playing (`antiairDash`, `sweepCombo`, or `guardString`). */
  get cutInKind(): CutInKind | null {
    return this.activeCutInKind;
  }

  /** Leaves the opening scout briefing. Later rounds start by themselves. */
  begin(now: number): void {
    if (this.phase === 'roundStart' && this.round === 1) this.startRound(now);
  }

  private startRound(now: number): void {
    this.roundEndsAt = now + this.roundLengthMs;
    // Fresh distance curve each round; only this reset carries no memory of the last round.
    this.spacing = new Spacing(this.config.seed ^ (this.round * 0x1000193));
    this.playerDistanceOffset = 0;
    this.neutralElapsedMs = 0;
    this.offenseGauge = maxOffenseGauge;
    this.offenseWindowCost = 0;
    this.whiffLockUntil = -Infinity;
    this.whiffLockDurationMs = 0;
    this.pendingHeavyPoke = null;
    this.lastPlayerAction = null;
    this.shimmyPrompt = null;
    this.pendingShimmy = null;
    this.enterNeutral(now);
  }

  /** How long each round lasts, in ms. */
  get roundLengthMs(): number {
    const bonus = this.level.id === 'intro' ? timing.introBonusTime : 0;
    return (this.config.custom?.roundMs ?? timing.round) + bonus;
  }

  /** Duration (ms) to hold the `result` phase so beginners have extra reading time. */
  resultDuration(): number {
    return this.level.id === 'intro' ? timing.introResult : timing.result;
  }

  /** Reaction window for a neutral task scaled by the current level's `taskLimitScale`. */
  taskLimitFor(kind: TaskKind): number {
    return Math.round(taskLimits[kind] * (this.level.taskLimitScale ?? 1));
  }

  slotHistory(slotId: string): readonly Observed[] {
    return this.history[slotId] ?? [];
  }

  slotAdvice(slotId: string): OptionId[] {
    return advise(this.pack, this.level, this.slotHistory(slotId));
  }

  slotStatus(slotId: string): 'unknown' | 'seen' | 'read' {
    if (this.decisions.some((d) => d.slotId === slotId && d.verdict === 'read')) return 'read';
    return this.slotHistory(slotId).length > 0 ? 'seen' : 'unknown';
  }

  get score(): number {
    return (
      this.neutralHits * 100 +
      this.keiseiHits * 50 +
      this.decisions.reduce(
        (sum, d) => sum + (d.verdict === 'read' ? 400 : d.verdict === 'safe' ? 150 : d.verdict === 'probe' ? 80 : 0),
        0,
      )
    );
  }

  /** Whether the player is currently holding down (including down+back / down+forward). */
  get isCrouching(): boolean {
    return this.gate.held('down');
  }

  /** Player walk direction during neutral: -1 forward (closing), 1 back (retreating), 0 still. */
  get moveDir(): -1 | 0 | 1 {
    // Planted while the chase window is open: walking off would chase from out of reach.
    if (this.phase !== 'neutral' || this.isCrouching || this.offenseWindowUntil !== null) return 0;
    const forward = this.gate.held('forward');
    const back = this.gate.held('back');
    if (forward && !back) return -1;
    if (back && !forward) return 1;
    return 0;
  }

  /** Whether all neutral inputs are locked due to a whiffed light poke. */
  whiffLockedAt(now: number): boolean {
    return now < this.whiffLockUntil;
  }

  /** Timestamp when the current whiff recovery lock ends (`-Infinity` if none). */
  get whiffLockEndsAt(): number {
    return this.whiffLockUntil;
  }

  /** Total duration (ms) of the active recovery lock, for normalized animation progress. */
  get whiffLockDuration(): number {
    return this.whiffLockDurationMs;
  }

  /** Active heavy poke startup window, if committed to a heavy poke that hasn't checked reach yet. */
  get heavyPokeStartup(): Readonly<{ startedAt: number; landsAt: number }> | null {
    return this.pendingHeavyPoke ? { ...this.pendingHeavyPoke } : null;
  }

  /** Opponent walk direction during neutral: -1 closing, 1 retreating, 0 still. */
  get foeMoveDir(): -1 | 0 | 1 {
    if (this.phase !== 'neutral') return 0;
    if (this.foeHeldAt(this.neutralTickAt)) return 0;
    const nowDist = this.spacing.distanceAt(this.neutralElapsedMs);
    const prevDist = this.spacing.distanceAt(Math.max(0, this.neutralElapsedMs - 50));
    const delta = nowDist - prevDist;
    if (delta < -0.15) return -1;
    if (delta > 0.15) return 1;
    return 0;
  }

  /** Most recent player neutral action, for responsive attack animation. */
  get playerAction(): Readonly<{
    kind: 'poke' | 'pokeWhiff' | 'heavyStartup' | 'heavyHit' | 'heavyWhiff' | 'counter';
    at: number;
    taskKind?: TaskKind;
  }> | null {
    return this.lastPlayerAction ? { ...this.lastPlayerAction } : null;
  }

  /** The next task's kind and timing, known before it's shown, so its wind-up can be read as a tell. */
  get upcomingTask(): Readonly<{ kind: TaskKind; at: number; windupMs: number }> | null {
    return this.upcomingTaskInfo ? { ...this.upcomingTaskInfo } : null;
  }

  /** The slot a won neutral exchange is about to cut in to, while the offense button is lit. */
  get offenseSlot(): string | null {
    return this.offenseSlotId;
  }

  tick(now: number): void {
    const elapsed = now - this.phaseStartedAt;
    switch (this.phase) {
      case 'roundStart':
        // The first round carries the scout briefing, so it waits for the player.
        if (this.round > 1 && elapsed >= timing.roundStart) this.startRound(now);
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
      case 'shimmyConfirm':
        if (this.shimmyPrompt && now >= this.shimmyPrompt.deadlineAt) this.resolveShimmy(null, now);
        break;
      case 'result':
        if (elapsed >= this.resultDuration()) this.enter('resume', now);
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
    if (this.phase === 'roundStart') {
      // A short hold-off, so a press carried over from the menu does not skip the briefing.
      const attack = control === 'light' || control === 'heavy' || control === 'throw';
      if (attack && now - this.phaseStartedAt >= briefingHoldMs) this.begin(now);
      return;
    }
    // Check `offense` before the recovery lock so a hit/guarded heavy poke can cancel straight into offense.
    if (this.phase === 'neutral' && control === 'offense') {
      this.tryOffense(now);
      return;
    }
    if (this.phase === 'neutral' && (now < this.whiffLockUntil || this.pendingHeavyPoke !== null)) return;
    if (this.phase === 'neutral' && this.task) {
      const result = answerTask(this.task, control, this.gate.held('down'), this.gate.held('back'));
      if (result) this.finishTask(result, now, result === 'miss' ? 'wrongButton' : undefined);
    } else if (
      this.phase === 'neutral' &&
      !this.task &&
      this.inWindup(now) &&
      (control === 'light' || control === 'heavy' || control === 'throw')
    ) {
      // Reading the tell and pressing before the task is actually live doesn't skip ahead:
      // it's a miss, so "mash the instant you see the wind-up" isn't a shortcut around reacting.
      // Covers every button answerTask would score once the task goes live (light/heavy/throw),
      // so a wind-up press is never silently free when the same press would count once live.
      this.earlyPress(now);
    } else if (this.phase === 'neutral' && control === 'light' && this.canPokeNow(now)) {
      this.keisei(now);
    } else if (this.phase === 'neutral' && control === 'heavy' && this.canHeavyPokeNow(now)) {
      this.startHeavyPoke(now);
    } else if (this.phase === 'decide') {
      const option = optionFor[control];
      if (!option || !this.level.optionIds.includes(option)) return;
      this.decide(option, now);
    } else if (this.phase === 'shimmyConfirm') {
      if (control === 'light' || control === 'heavy' || control === 'throw') {
        this.resolveShimmy(control, now);
      }
    }
  }

  release(control: Control): void {
    this.gate.release(control);
  }

  /**
   * Drops an interrupt cut short by a pause, so it never counts as seen.
   * Pausing by hand would buy thinking time: while a choice is pending it voids the match,
   * and once the foe's neutral motion shows (the task or its wind-up) it counts as a miss.
   * What the player cannot see yet, or is still committed to, carries on after the pause.
   */
  interrupt(now: number, byHand = false): void {
    this.gate.reset();
    if (this.phase === 'cutIn' || this.phase === 'decide' || this.phase === 'shimmyConfirm') {
      if (byHand) this.voided = true;
      this.offenseGauge = Math.min(maxOffenseGauge, this.offenseGauge + this.chaseCost);
      this.shimmyPrompt = null;
      this.pendingShimmy = null;
      this.shown.pop();
      this.slot = null;
      this.activeCutInKind = null;
      this.enter('resume', now);
    } else if (this.phase === 'neutral') {
      // Pausing on a motion already seen would otherwise be a free way out of it.
      const seen = this.task?.kind ?? this.woundUpKind(now);
      if (byHand && seen) {
        this.neutralMisses += 1;
        this.lastTask = { result: 'miss', at: now, kind: seen, reason: 'paused' };
        this.events.push({ type: 'task', result: 'miss' });
      }
      this.task = null;
      this.droppedWindowUntil = this.offenseWindowUntil ?? this.droppedWindowUntil;
      this.offenseWindowUntil = null;
      this.offenseSlotId = null;
      this.offenseCutInKind = null;
      this.offenseWindowCost = 0;
      // Re-anchors the distance clock at this instant: GameScreen doesn't call tick() while
      // paused, so there is no real-world gap to skip, just a baseline to restart counting from.
      this.neutralTickAt = now;
      if (seen) this.scheduleUpcoming(now);
      else this.easeUpcoming(now);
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
    // Re-anchors at this instant, so the elapsed time added on the next tickNeutral call is only
    // what passes from here on, not the cut-in/decide/result stretch that just finished too.
    this.neutralTickAt = now;
    this.offenseWindowUntil = null;
    this.offenseSlotId = null;
    this.offenseCutInKind = null;
    this.activeCutInKind = null;
    this.offenseWindowCost = 0;
    this.shimmyPrompt = null;
    this.pendingShimmy = null;
    this.whiffLockUntil = -Infinity;
    this.whiffLockDurationMs = 0;
    this.pendingHeavyPoke = null;
    this.scheduleUpcoming(now);
  }

  /**
   * Puts off a motion that would show right after a pause. Once per task, or pausing again and
   * again would keep it away; a recovery running into it moves along, so the pause does not
   * shorten it. A heavy poke in progress needs no margin: the task waits for it to land anyway.
   */
  private easeUpcoming(now: number): void {
    const u = this.upcomingTaskInfo;
    if (!u || u.eased || this.pendingHeavyPoke) return;
    const wait = now + timing.resumeMargin - (u.at - u.windupMs);
    if (wait <= 0) return;
    this.upcomingTaskInfo = { ...u, at: u.at + wait, eased: true };
    if (now < this.whiffLockUntil) this.whiffLockUntil += wait;
    if (now < this.droppedWindowUntil) this.droppedWindowUntil += wait;
  }

  /** Draws the next task's kind and wind-up length now, before it's shown, and schedules it. */
  private scheduleUpcoming(now: number): void {
    const kind = pickTaskKind(this.rng, this.distance, this.config.custom?.taskKinds);
    const windupMs = drawWindupMs(kind, this.rng);
    const gap = nextTaskGap(this.rng, this.config.tempo);
    this.upcomingTaskInfo = { kind, at: now + gap, windupMs };
  }

  /** Whether `now` falls in the upcoming task's wind-up, after it's shown but before it's live. */
  private inWindup(now: number): boolean {
    const u = this.upcomingTaskInfo;
    return u !== null && now >= u.at - u.windupMs && now < u.at;
  }

  /** The upcoming task's kind once its wind-up has shown, even if a heavy poke now holds it back past its time. */
  private woundUpKind(now: number): TaskKind | null {
    const u = this.upcomingTaskInfo;
    return u !== null && u.windupMs > 0 && now >= u.at - u.windupMs ? u.kind : null;
  }

  /** Whether the opponent stands its ground at `now`, so its own spacing does not advance. */
  private foeHeldAt(now: number): boolean {
    return (
      this.task !== null ||
      this.pendingHeavyPoke !== null ||
      this.inWindup(now) ||
      (this.offenseWindowUntil !== null && now <= this.offenseWindowUntil)
    );
  }

  private tickNeutral(now: number): void {
    // neutralTickAt is always re-anchored to `now` by enterNeutral/interrupt, so this adds
    // exactly the real time elapsed since neutral was (re-)entered, with no cadence-dependent
    // rounding: the delta here is never skipped, unlike an earlier version that used -Infinity
    // as a "first tick, add nothing" sentinel and dropped up to one tick's worth each re-entry.
    const dt = now - this.neutralTickAt;
    if (!this.foeHeldAt(now)) this.neutralElapsedMs += dt;
    this.neutralTickAt = now;

    if (dt > 0 && !this.isCrouching && now >= this.whiffLockUntil && this.pendingHeavyPoke === null) {
      const dir = this.moveDir;
      if (dir === -1) this.playerDistanceOffset -= (forwardSpeed * dt) / 1000;
      else if (dir === 1) this.playerDistanceOffset += (backSpeed * dt) / 1000;
      const base = this.spacing.distanceAt(this.neutralElapsedMs);
      this.playerDistanceOffset = Math.max(-base, Math.min(100 - base, this.playerDistanceOffset));
    }

    if (this.offenseWindowUntil !== null && now > this.offenseWindowUntil) {
      this.offenseWindowUntil = null;
      this.offenseSlotId = null;
      this.offenseCutInKind = null;
      this.offenseWindowCost = 0;
    }
    if (now >= this.roundEndsAt) {
      this.endRound(now);
    } else {
      if (this.task) {
        if (now - this.task.shownAt >= this.taskLimitFor(this.task.kind)) this.finishTask('miss', now, 'late');
      } else if (this.upcomingTaskInfo && now >= this.upcomingTaskInfo.at && this.pendingHeavyPoke === null) {
        // Held until a heavy poke has landed, so the two bodies never cross mid-step.
        this.task = { kind: this.upcomingTaskInfo.kind, shownAt: now, backed: false };
        this.taskShownAt = now;
        this.upcomingTaskInfo = null;
        if (this.task.kind === 'rush') this.events.push({ type: 'rushTell' });
      }
      if (this.pendingHeavyPoke && now >= this.pendingHeavyPoke.landsAt) {
        this.resolveHeavyPoke(now);
      }
    }
  }

  /** Whether a fresh light press right now would land as a keisei poke. The UI hints off this too. */
  canPokeNow(now: number): boolean {
    return (
      this.phase === 'neutral' &&
      this.task === null &&
      this.pendingHeavyPoke === null &&
      now >= this.whiffLockUntil &&
      (this.offenseWindowUntil === null || now > this.offenseWindowUntil) &&
      now > this.droppedWindowUntil &&
      !this.inWindup(now) &&
      canKeisei(now, false, this.lastTask?.at ?? -Infinity, this.lastKeiseiAt)
    );
  }

  /** Whether a fresh heavy press right now can start a heavy poke. */
  canHeavyPokeNow(now: number): boolean {
    return (
      this.phase === 'neutral' &&
      this.task === null &&
      this.pendingHeavyPoke === null &&
      now >= this.whiffLockUntil &&
      (this.offenseWindowUntil === null || now > this.offenseWindowUntil) &&
      now > this.droppedWindowUntil &&
      !this.inWindup(now) &&
      now - (this.lastTask?.at ?? -Infinity) >= keiseiCooldownAfterTask &&
      now - this.lastHeavyPokeAt >= heavyPokeCooldown &&
      now - this.lastKeiseiAt >= keiseiCooldownAfterTask
    );
  }

  /**
   * An attack button pressed during the wind-up, before the task is live: a miss, not a shortcut.
   * Forfeits this exchange (a fresh upcoming task is drawn) so it can't also be answered once
   * live: at most one outcome per task, the same as finishTask gives a task that's actually shown.
   */
  private earlyPress(now: number): void {
    const kind = this.upcomingTaskInfo!.kind;
    this.neutralMisses += 1;
    this.lastTask = { result: 'miss', at: now, kind, reason: 'early' };
    this.scheduleUpcoming(now);
    this.events.push({ type: 'task', result: 'miss' });
  }

  private finishTask(result: 'hit' | 'miss', now: number, reason?: 'late' | 'wrongButton'): void {
    const kind = this.task!.kind;
    if (result === 'hit') {
      this.neutralHits += 1;
      this.lastPlayerAction = { kind: 'counter', at: now, taskKind: kind };
    } else {
      this.neutralMisses += 1;
    }
    this.task = null;
    this.lastTask = reason ? { result, at: now, kind, reason } : { result, at: now, kind };
    this.scheduleUpcoming(now);
    // Pushes the next wind-up out past the window too, so it opens after finishTask sets it.
    if (result === 'hit') {
      this.offenseGauge = Math.min(maxOffenseGauge, this.offenseGauge + 1);
      this.openOffenseWindow(now, routeSlot[kind], 0, routeCutIn[kind]);
    }
    this.events.push({ type: 'task', result });
  }

  /**
   * A poke thrown into empty neutral: whiffs with a long recovery lock if thrown beyond
   * `keiseiReach`, or opens an offense window on whichever of B/C hasn't been visited lately.
   */
  private keisei(now: number): void {
    this.lastKeiseiAt = now;
    if (this.distance > keiseiReach) {
      this.whiffLockUntil = now + keiseiWhiffLockMs;
      this.whiffLockDurationMs = keiseiWhiffLockMs;
      this.lastKeisei = { result: 'whiff', at: now, strength: 'light' };
      this.lastPlayerAction = { kind: 'pokeWhiff', at: now };
      this.events.push({ type: 'keisei', result: 'whiff', strength: 'light' });
      return;
    }
    const slot = this.slots.length > 1 ? pickSlot(this.slots, this.shown, this.rng) : this.slots[0]!;
    const result = slot.id === 'A' ? 'hit' : 'guard';
    const cutInKind: CutInKind = result === 'hit' ? 'sweepCombo' : 'guardString';
    if (result === 'hit') this.keiseiHits += 1;
    this.lastKeisei = { result, at: now, strength: 'light' };
    this.lastPlayerAction = { kind: 'poke', at: now };
    this.openOffenseWindow(now, slot.id, 1, cutInKind);
    this.events.push({ type: 'keisei', result, strength: 'light' });
  }

  private startHeavyPoke(now: number): void {
    this.lastHeavyPokeAt = now;
    this.pendingHeavyPoke = { startedAt: now, landsAt: now + heavyPokeStartupMs };
    this.lastPlayerAction = { kind: 'heavyStartup', at: now };
    this.events.push({ type: 'heavyWindup' });
  }

  private resolveHeavyPoke(now: number): void {
    this.pendingHeavyPoke = null;
    if (this.task !== null || this.distance > heavyPokeReach) {
      this.whiffLockUntil = now + heavyPokeWhiffLockMs;
      this.whiffLockDurationMs = heavyPokeWhiffLockMs;
      this.lastKeisei = { result: 'whiff', at: now, strength: 'heavy' };
      this.lastPlayerAction = { kind: 'heavyWhiff', at: now };
      this.events.push({ type: 'keisei', result: 'whiff', strength: 'heavy' });
      return;
    }
    const slot = this.slots.length > 1 ? pickSlot(this.slots, this.shown, this.rng) : this.slots[0]!;
    const result = slot.id === 'A' ? 'hit' : 'guard';
    const cutInKind: CutInKind = result === 'hit' ? 'sweepCombo' : 'guardString';
    if (result === 'hit') this.keiseiHits += 1;
    this.lastKeisei = { result, at: now, strength: 'heavy' };
    this.lastPlayerAction = { kind: 'heavyHit', at: now };
    this.whiffLockUntil = now + heavyPokeHitRecoveryMs;
    this.whiffLockDurationMs = heavyPokeHitRecoveryMs;
    this.openOffenseWindow(now, slot.id, 1, cutInKind);
    this.events.push({ type: 'keisei', result, strength: 'heavy' });
  }

  /**
   * Lights the offense button up until `timing.offenseWindow` passes, holding off the next
   * task's wind-up until after the window closes too, not just the task itself: otherwise the
   * tell would play, and an early press would be scored, while the offense button is still lit.
   */
  private openOffenseWindow(now: number, slotId: string, cost: 0 | 1, cutInKind: CutInKind): void {
    this.offenseWindowUntil = now + timing.offenseWindow;
    this.offenseSlotId = slotId;
    this.offenseCutInKind = cutInKind;
    this.offenseWindowCost = cost;
    if (this.upcomingTaskInfo) {
      const minAt = this.offenseWindowUntil + this.upcomingTaskInfo.windupMs;
      if (this.upcomingTaskInfo.at < minAt) {
        this.upcomingTaskInfo = { ...this.upcomingTaskInfo, at: minAt };
      }
    }
  }

  private tryOffense(now: number): void {
    if (this.offenseWindowUntil === null || now > this.offenseWindowUntil) return;
    if (this.offenseWindowCost === 1 && this.offenseGauge <= 0) {
      // Poking again before the window would have closed would keep pushing the next task back.
      this.droppedWindowUntil = this.offenseWindowUntil;
      this.offenseWindowUntil = null;
      this.offenseSlotId = null;
      this.offenseCutInKind = null;
      this.offenseWindowCost = 0;
      this.whiffLockUntil = now + offenseEmptyLockMs;
      this.whiffLockDurationMs = offenseEmptyLockMs;
      this.lastOffenseEmptyAt = now;
      this.events.push({ type: 'offenseEmpty' });
      return;
    }
    this.offenseGauge = Math.max(0, this.offenseGauge - this.offenseWindowCost);
    this.chaseCost = this.offenseWindowCost;
    const slotId = this.offenseSlotId!;
    const cutInKind = this.offenseCutInKind ?? (slotId === 'B' ? 'guardString' : 'sweepCombo');
    this.offenseWindowUntil = null;
    this.offenseSlotId = null;
    this.offenseCutInKind = null;
    this.offenseWindowCost = 0;
    this.cutIn(now, slotId, cutInKind);
  }

  private cutIn(now: number, slotId: string, kind: CutInKind): void {
    this.slot = this.slots.find((s) => s.id === slotId)!;
    this.activeCutInKind = kind;
    this.shown.push(this.slot.id);
    this.task = null;
    this.whiffLockUntil = -Infinity;
    this.whiffLockDurationMs = 0;
    this.pendingHeavyPoke = null;
    this.decideFrom = Math.max(now + cutInMs(kind), this.taskShownAt + timing.afterTask);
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
    const pressedAtMs = option ? now - this.phaseStartedAt : null;
    const sinceLastMs = lastSeen === undefined ? null : now - lastSeen;
    const appearance = this.shown.filter((id) => id === slot.id).length;

    if (
      option === 'shimmy' &&
      cell &&
      (cell.observation === 'techWhiff' || cell.observation === 'parryWhiff' || cell.observation === 'reversalWhiff')
    ) {
      const requiredControl: 'heavy' | 'throw' = cell.observation === 'parryWhiff' ? 'throw' : 'heavy';
      const dur = this.level.id === 'intro' ? timing.introShimmyConfirm : timing.shimmyConfirm;
      this.shimmyPrompt = {
        observation: cell.observation,
        requiredControl,
        startedAt: now,
        deadlineAt: now + dur,
      };
      this.pendingShimmy = {
        slot,
        habitId,
        cell,
        pressedAtMs: pressedAtMs ?? 0,
        sinceLastMs,
        poolLen: pool.length,
        appearance,
      };
      this.enter('shimmyConfirm', now);
      this.events.push({ type: 'shimmyBait', prompt: this.shimmyPrompt });
      return;
    }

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
      appearance,
      sinceLastMs,
      pressedAtMs,
      neutralHits: this.neutralHits,
      neutralMisses: this.neutralMisses,
    };
    this.finalizeDecision(slot, habitId, history, option, cell, decision, now);
  }

  private resolveShimmy(control: Control | null, now: number): void {
    const prompt = this.shimmyPrompt!;
    const pending = this.pendingShimmy!;
    this.shimmyPrompt = null;
    this.pendingShimmy = null;

    const history = (this.history[pending.slot.id] ??= []);
    const { confirmed, mark } = judgeShimmyConfirm(prompt.requiredControl, control);
    const baseVerdict = judge(this.pack, this.level, history, pending.habitId, 'shimmy');
    const decision: Decision = {
      round: this.round,
      slotId: pending.slot.id,
      habitId: pending.habitId,
      option: 'shimmy',
      grade: confirmed ? pending.cell.grade : 'none',
      observation: pending.cell.observation,
      verdict: confirmed ? baseVerdict : 'miss',
      informed: history.length > 0,
      candidates: pending.poolLen,
      appearance: pending.appearance,
      sinceLastMs: pending.sinceLastMs,
      pressedAtMs: pending.pressedAtMs,
      neutralHits: this.neutralHits,
      neutralMisses: this.neutralMisses,
      ...mark,
    };
    this.finalizeDecision(pending.slot, pending.habitId, history, 'shimmy', pending.cell, decision, now, confirmed);
  }

  private finalizeDecision(
    slot: Slot,
    habitId: string,
    history: Observed[],
    option: OptionId | null,
    cell: Cell | null,
    decision: Decision,
    now: number,
    allowAdapt = true,
  ): void {
    if (option && cell) {
      const next = remember(this.pack, this.level, history, { option, observation: cell.observation });
      this.history[slot.id] = next;
      if (allowAdapt) {
        this.habits[slot.id] = adaptedHabit(this.pack, this.level, habitId, next, option, this.rng);
      }
    }
    if (decision.verdict === 'read') {
      this.offenseGauge = Math.min(maxOffenseGauge, this.offenseGauge + 1);
    }
    this.lastSeenAt[slot.id] = now;
    this.decisions.push(decision);
    this.enter('result', now);
    this.events.push({ type: 'decided', decision });
  }

  private endRound(now: number): void {
    this.task = null;
    this.slot = null;
    this.activeCutInKind = null;
    this.upcomingTaskInfo = null;
    this.offenseWindowUntil = null;
    this.offenseSlotId = null;
    this.offenseWindowCost = 0;
    this.shimmyPrompt = null;
    this.pendingShimmy = null;
    const last = this.round >= this.config.rounds;
    this.enter(last ? 'matchResult' : 'roundBreak', now);
    this.events.push({ type: last ? 'matchResult' : 'roundBreak' });
  }
}
