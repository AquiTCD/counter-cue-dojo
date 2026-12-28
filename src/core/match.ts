import { InputGate, type Control } from '../input/gate';
import { adaptedHabit, advise, cellOf, isRead, judge, remember, soundAttempt, type Observed, type Verdict } from './judge';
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
import { introShimmyConfirmMs, judgeShimmyConfirm, shimmyConfirmMs, shimmyPromptFor, type ShimmyPrompt } from './shimmy';
import { Spacing } from './spacing';
import type { Cell, Grade, Level, OptionId, Pack, Slot } from './types';
import { briefingHoldMs, optionFor, scoutSlots } from './wakeup';

export const maxOffenseGauge = 2;
export const offenseEmptyLockMs = 520;
/** Reading what was seen scores steadily; foreseeing the switch again and again scores most. */
export const verdictPoints: Partial<Record<Verdict, number>> = { foresee: 400, read: 300, safe: 150, probe: 80 };
/** Exchanges a match may lose to automatic interruptions and still count as a record. */
export const toleratedInterruptions = 2;

export const timing = {
  roundStart: 1500,
  round: 90_000,
  /** Long enough for a reaction aimed at the neutral task to land before choices are accepted. */
  cutIn: 760,
  /** The knockdown combo runs longer, so the foe is seen floating before it lands. */
  sweepCutIn: 1200,
  decide: 1800,
  shimmyConfirm: shimmyConfirmMs,
  introShimmyConfirm: introShimmyConfirmMs,
  result: 1400,
  introResult: 2400,
  resume: 300,
  /** The least time after a pause before the foe's next motion can show, so resuming is no ambush. */
  resumeMargin: 600,
  roundBreak: 4000,
  /** How long the offense button stays lit after winning a neutral exchange. */
  offenseWindow: 1400,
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

export type { ShimmyPrompt };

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
  /** 1 for the first time this slot appears. */
  appearance: number;
  sinceLastMs: number | null;
  /** A sound attempt at foresight that did not come; left out of the read rate. */
  unmetForesight?: boolean;
  shimmyFailed?: 'wrongButton' | 'late';
  shimmyConfirmed?: boolean;
}

export type MatchEvent =
  | { type: 'roundStart' | 'cutIn' | 'roundBreak' | 'matchResult' | 'heavyWindup' | 'rushTell' | 'offenseEmpty' }
  | { type: 'shimmyBait'; prompt: ShimmyPrompt }
  | { type: 'task'; result: 'hit' | 'miss' }
  | { type: 'keisei'; result: 'guard' | 'hit' | 'whiff'; strength: 'light' | 'heavy' }
  | { type: 'decided'; decision: Decision };

type PokeStrength = 'light' | 'heavy';

type PlayerActionKind = 'poke' | 'pokeWhiff' | 'heavyStartup' | 'heavyHit' | 'heavyWhiff' | 'counter';

interface PokeRules {
  reach: number;
  whiffLockMs: number;
  /** Recovery after a hit or a block; null leaves none. */
  landLockMs: number | null;
  landAction: PlayerActionKind;
  whiffAction: PlayerActionKind;
}

const pokes: Record<PokeStrength, PokeRules> = {
  light: {
    reach: keiseiReach,
    whiffLockMs: keiseiWhiffLockMs,
    landLockMs: null,
    landAction: 'poke',
    whiffAction: 'pokeWhiff',
  },
  heavy: {
    reach: heavyPokeReach,
    whiffLockMs: heavyPokeWhiffLockMs,
    landLockMs: heavyPokeHitRecoveryMs,
    landAction: 'heavyHit',
    whiffAction: 'heavyWhiff',
  },
};

/** A whole match, driven by an externally supplied game clock in milliseconds. */
export class Match {
  readonly level: Level;
  readonly slots: Slot[];
  readonly habits: Record<string, string>;
  /** Fair opening scouting observation given for every slot before Round 1 starts. */
  readonly scout: Record<string, Observed>;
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
  /** Exchanges discarded by automatic interruptions (focus lost, page hidden, device upright). */
  private autoDiscards = 0;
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
  private lastPlayerAction: { kind: PlayerActionKind; at: number; taskKind?: TaskKind } | null = null;
  /** The next task's kind and timing, drawn before the task exists, so its wind-up can be a real tell. */
  private upcomingTaskInfo: { kind: TaskKind; at: number; windupMs: number; eased?: boolean } | null = null;
  /** When a chase window dropped by a pause would have closed: no new poke before then, as if it were still open. */
  private droppedWindowUntil = -Infinity;
  private decideFrom = 0;
  /** Open once a neutral exchange is won; press 'offense' before it lapses to cut in. */
  private offenseWindow: { until: number; slotId: string; cutInKind: CutInKind; cost: 0 | 1 } | null = null;
  private activeCutInKind: CutInKind | null = null;
  /** What the running chase paid, to give back if an interrupt discards the exchange. */
  private chaseCost: 0 | 1 = 0;
  private pendingShimmy: {
    slot: Slot;
    habitId: string;
    cell: Cell;
    sinceLastMs: number | null;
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
    this.scout = scoutSlots(pack, level, this.slots, this.habits);
    for (const slot of this.slots) this.history[slot.id] = [this.scout[slot.id]!];
    this.spacing = new Spacing(config.seed ^ (this.round * 0x1000193));
    this.phaseStartedAt = now;
  }

  /** Such a match keeps playing as a reference record: looking away over and over would buy thinking time too. */
  get interruptedTooOften(): boolean {
    return this.autoDiscards > toleratedInterruptions;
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

  /** When the open offense window lapses, or null while none is open. */
  get offenseWindowUntil(): number | null {
    return this.offenseWindow?.until ?? null;
  }

  /** Only closes the window, so that a caller can let one go without waiting for it to lapse. */
  set offenseWindowUntil(_closed: null) {
    this.offenseWindow = null;
  }

  /** Gauge cost of the currently open offense window (`0` for free task counters, `1` for self-initiated pokes). */
  get offenseCost(): 0 | 1 {
    return this.offenseWindow?.cost ?? 0;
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
    this.lastPlayerAction = null;
    this.enterNeutral(now);
  }

  /** How long each round lasts, in ms. */
  get roundLengthMs(): number {
    return this.config.custom?.roundMs ?? timing.round;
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
    if (this.decisions.some((d) => d.slotId === slotId && isRead(d.verdict))) return 'read';
    return this.slotHistory(slotId).length > 0 ? 'seen' : 'unknown';
  }

  get score(): number {
    return (
      this.neutralHits * 100 +
      this.keiseiHits * 50 +
      this.decisions.reduce((sum, d) => sum + (verdictPoints[d.verdict] ?? 0), 0)
    );
  }

  /** Whether the player is currently holding down (including down+back / down+forward). */
  get isCrouching(): boolean {
    return this.gate.held('down');
  }

  /** Player walk direction during neutral: -1 forward (closing), 1 back (retreating), 0 still. */
  get moveDir(): -1 | 0 | 1 {
    // Planted while the chase window is open: walking off would chase from out of reach.
    if (this.phase !== 'neutral' || this.isCrouching || this.offenseWindow) return 0;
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
  get playerAction(): Readonly<{ kind: PlayerActionKind; at: number; taskKind?: TaskKind }> | null {
    return this.lastPlayerAction ? { ...this.lastPlayerAction } : null;
  }

  /** The next task's kind and timing, known before it's shown, so its wind-up can be read as a tell. */
  get upcomingTask(): Readonly<{ kind: TaskKind; at: number; windupMs: number }> | null {
    return this.upcomingTaskInfo ? { ...this.upcomingTaskInfo } : null;
  }

  /** The slot a won neutral exchange is about to cut in to, while the offense button is lit. */
  get offenseSlot(): string | null {
    return this.offenseWindow?.slotId ?? null;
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
      const attack = control === 'light' || control === 'heavy' || control === 'throw';
      if (attack && now - this.phaseStartedAt >= briefingHoldMs) this.begin(now);
      return;
    }
    // Check `offense` before the recovery lock so a hit/guarded heavy poke can cancel straight into offense.
    if (this.phase === 'neutral' && control === 'offense') {
      this.tryOffense(now);
      return;
    }
    if (this.phase === 'neutral' && (this.whiffLockedAt(now) || this.pendingHeavyPoke !== null)) return;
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
   * An automatic interruption is only counted, and only when it discards an exchange.
   * What the player cannot see yet, or is still committed to, carries on after the pause.
   */
  interrupt(now: number, byHand = false): void {
    this.gate.reset();
    if (this.phase === 'cutIn' || this.phase === 'decide' || this.phase === 'shimmyConfirm') {
      if (byHand) this.voided = true;
      else this.autoDiscards += 1;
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
      this.dropOffenseWindow();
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
    this.offenseWindow = null;
    this.activeCutInKind = null;
    this.shimmyPrompt = null;
    this.pendingShimmy = null;
    this.clearLock();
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
    if (this.whiffLockedAt(now)) this.whiffLockUntil += wait;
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
      this.offenseOpenAt(now)
    );
  }

  private offenseOpenAt(now: number): boolean {
    return this.offenseWindow !== null && now <= this.offenseWindow.until;
  }

  private tickNeutral(now: number): void {
    // neutralTickAt is always re-anchored to `now` by enterNeutral/interrupt, so this adds
    // exactly the real time elapsed since neutral was (re-)entered, with no cadence-dependent
    // rounding: the delta here is never skipped, unlike an earlier version that used -Infinity
    // as a "first tick, add nothing" sentinel and dropped up to one tick's worth each re-entry.
    const dt = now - this.neutralTickAt;
    if (!this.foeHeldAt(now)) this.neutralElapsedMs += dt;
    this.neutralTickAt = now;

    if (dt > 0 && !this.isCrouching && !this.whiffLockedAt(now) && this.pendingHeavyPoke === null) {
      const dir = this.moveDir;
      if (dir === -1) this.playerDistanceOffset -= (forwardSpeed * dt) / 1000;
      else if (dir === 1) this.playerDistanceOffset += (backSpeed * dt) / 1000;
      const base = this.spacing.distanceAt(this.neutralElapsedMs);
      this.playerDistanceOffset = Math.max(-base, Math.min(100 - base, this.playerDistanceOffset));
    }

    if (!this.offenseOpenAt(now)) this.offenseWindow = null;
    if (now >= this.roundEndsAt) {
      this.endRound(now);
    } else {
      if (this.task) {
        if (now - this.task.shownAt >= this.taskLimitFor(this.task.kind)) this.finishTask('miss', now, 'late');
      } else if (this.upcomingTaskInfo && now >= this.upcomingTaskInfo.at && this.pendingHeavyPoke === null) {
        // Held until a heavy poke has landed, so the two bodies never cross mid-step.
        this.task = { kind: this.upcomingTaskInfo.kind, shownAt: now, backed: false };
        this.upcomingTaskInfo = null;
        if (this.task.kind === 'rush') this.events.push({ type: 'rushTell' });
      }
      if (this.pendingHeavyPoke && now >= this.pendingHeavyPoke.landsAt) {
        this.resolveHeavyPoke(now);
      }
    }
  }

  /** Whether nothing is going on in neutral that a new poke would have to wait for. */
  private neutralFreeAt(now: number): boolean {
    return (
      this.phase === 'neutral' &&
      this.task === null &&
      this.pendingHeavyPoke === null &&
      !this.whiffLockedAt(now) &&
      !this.offenseOpenAt(now) &&
      now > this.droppedWindowUntil &&
      !this.inWindup(now)
    );
  }

  /** Whether a fresh light press right now would land as a keisei poke. The UI hints off this too. */
  canPokeNow(now: number): boolean {
    return this.neutralFreeAt(now) && canKeisei(now, false, this.lastTask?.at ?? -Infinity, this.lastKeiseiAt);
  }

  /** Whether a fresh heavy press right now can start a heavy poke. */
  canHeavyPokeNow(now: number): boolean {
    return (
      this.neutralFreeAt(now) &&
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

  private keisei(now: number): void {
    this.lastKeiseiAt = now;
    this.landPoke('light', now);
  }

  private startHeavyPoke(now: number): void {
    this.lastHeavyPokeAt = now;
    this.pendingHeavyPoke = { startedAt: now, landsAt: now + heavyPokeStartupMs };
    this.lastPlayerAction = { kind: 'heavyStartup', at: now };
    this.events.push({ type: 'heavyWindup' });
  }

  private resolveHeavyPoke(now: number): void {
    this.pendingHeavyPoke = null;
    this.landPoke('heavy', now);
  }

  /**
   * A poke thrown into empty neutral reaches its end: it whiffs with a long recovery lock from beyond
   * its reach, or opens an offense window on the slot `pickSlot` draws (A reads as a hit, B as blocked).
   */
  private landPoke(strength: PokeStrength, now: number): void {
    const poke = pokes[strength];
    if (this.distance > poke.reach) {
      this.lock(now, poke.whiffLockMs);
      this.lastKeisei = { result: 'whiff', at: now, strength };
      this.lastPlayerAction = { kind: poke.whiffAction, at: now };
      this.events.push({ type: 'keisei', result: 'whiff', strength });
      return;
    }
    const slot = this.slots.length > 1 ? pickSlot(this.slots, this.shown, this.rng) : this.slots[0]!;
    const result = slot.id === 'A' ? 'hit' : 'guard';
    if (result === 'hit') this.keiseiHits += 1;
    this.lastKeisei = { result, at: now, strength };
    this.lastPlayerAction = { kind: poke.landAction, at: now };
    if (poke.landLockMs !== null) this.lock(now, poke.landLockMs);
    this.openOffenseWindow(now, slot.id, 1, result === 'hit' ? 'sweepCombo' : 'guardString');
    this.events.push({ type: 'keisei', result, strength });
  }

  /**
   * Lights the offense button up until `timing.offenseWindow` passes, holding off the next
   * task's wind-up until after the window closes too, not just the task itself: otherwise the
   * tell would play, and an early press would be scored, while the offense button is still lit.
   */
  private openOffenseWindow(now: number, slotId: string, cost: 0 | 1, cutInKind: CutInKind): void {
    const until = now + timing.offenseWindow;
    this.offenseWindow = { until, slotId, cutInKind, cost };
    if (this.upcomingTaskInfo) {
      const minAt = until + this.upcomingTaskInfo.windupMs;
      if (this.upcomingTaskInfo.at < minAt) {
        this.upcomingTaskInfo = { ...this.upcomingTaskInfo, at: minAt };
      }
    }
  }

  /** Closes the window early, still holding new pokes off until it would have lapsed by itself. */
  private dropOffenseWindow(): void {
    if (!this.offenseWindow) return;
    this.droppedWindowUntil = this.offenseWindow.until;
    this.offenseWindow = null;
  }

  private lock(now: number, durationMs: number): void {
    this.whiffLockUntil = now + durationMs;
    this.whiffLockDurationMs = durationMs;
  }

  private clearLock(): void {
    this.whiffLockUntil = -Infinity;
    this.whiffLockDurationMs = 0;
  }

  private tryOffense(now: number): void {
    const open = this.offenseWindow;
    if (!open || !this.offenseOpenAt(now)) return;
    if (open.cost === 1 && this.offenseGauge <= 0) {
      // Poking again before the window would have closed would keep pushing the next task back.
      this.dropOffenseWindow();
      this.lock(now, offenseEmptyLockMs);
      this.lastOffenseEmptyAt = now;
      this.events.push({ type: 'offenseEmpty' });
      return;
    }
    this.offenseGauge = Math.max(0, this.offenseGauge - open.cost);
    this.chaseCost = open.cost;
    this.offenseWindow = null;
    this.cutIn(now, open.slotId, open.cutInKind);
  }

  private cutIn(now: number, slotId: string, kind: CutInKind): void {
    this.slot = this.slots.find((s) => s.id === slotId)!;
    this.activeCutInKind = kind;
    this.shown.push(this.slot.id);
    this.task = null;
    this.clearLock();
    this.pendingHeavyPoke = null;
    this.decideFrom = now + cutInMs(kind);
    this.enter('cutIn', now);
    this.events.push({ type: 'cutIn' });
  }

  private decide(option: OptionId | null, now: number): void {
    const slot = this.slot!;
    const habitId = this.habits[slot.id]!;
    const history = (this.history[slot.id] ??= []);
    const cell = option ? cellOf(this.pack, habitId, option) : null;
    const lastSeen = this.lastSeenAt[slot.id];
    const sinceLastMs = lastSeen === undefined ? null : now - lastSeen;
    const appearance = this.shown.filter((id) => id === slot.id).length;

    const prompt = option === 'shimmy' && cell ? shimmyPromptFor(cell, this.level.id, now) : null;
    if (cell && prompt) {
      this.shimmyPrompt = prompt;
      this.pendingShimmy = {
        slot,
        habitId,
        cell,
        sinceLastMs,
        appearance,
      };
      this.enter('shimmyConfirm', now);
      this.events.push({ type: 'shimmyBait', prompt });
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
      appearance,
      sinceLastMs,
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
      appearance: pending.appearance,
      sinceLastMs: pending.sinceLastMs,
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
    punished = true,
  ): void {
    if (option && cell) {
      if (soundAttempt(this.pack, this.level, history, option, decision.verdict)) decision.unmetForesight = true;
      const next = remember(this.pack, this.level, history, {
        option,
        observation: cell.observation,
        ...(punished ? {} : { unpunished: true }),
      });
      this.history[slot.id] = next;
      if (punished) {
        this.habits[slot.id] = adaptedHabit(this.pack, this.level, habitId, next, this.rng);
      }
    }
    if (isRead(decision.verdict)) {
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
    this.offenseWindow = null;
    this.shimmyPrompt = null;
    this.pendingShimmy = null;
    const last = this.round >= this.config.rounds;
    this.enter(last ? 'matchResult' : 'roundBreak', now);
    this.events.push({ type: last ? 'matchResult' : 'roundBreak' });
  }
}
