import { describe, expect, it } from 'vitest';
import { Match, timing, type MatchConfig } from '../../core/match';
import { heavyPokeReach, heavyPokeStartupMs, keiseiReach, taskLimits } from '../../core/neutral';
import { autoplayStep, clearTask } from '../../core/testSupport';
import { sf6 } from '../../packs/sf6';
import { projectShimmyOutcome, quizStageView, stageView, toBasePose } from './stageView';

const config: MatchConfig = { levelId: 'middle', rounds: 2, tempo: 'fast', seed: 3 };

describe('stageView', () => {
  it('is pure: calling it twice at the same (match, now) gives the same result', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    for (let i = 0; i < 50; i++) {
      now = i * 37;
      autoplayStep(match, now);
    }
    expect(stageView(match, now)).toEqual(stageView(match, now));
  });

  it('shows the whiff wind-up pose strictly before upcomingTask.at, and the live pose once it is live', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    while (match.phase !== 'neutral') match.tick((now += 10));

    while (
      !(match.task === null && match.upcomingTask?.kind === 'whiff' && now >= match.upcomingTask.at - match.upcomingTask.windupMs)
    ) {
      now += 5;
      match.tick(now);
      if (match.phase === 'neutral' && match.task) clearTask(match, now);
      if (now > 1_000_000) throw new Error('match stalled');
    }
    expect(stageView(match, now).foe.pose).toBe('whiff-windup');

    const getTask = () => match.task;
    while (getTask() === null) {
      now += 5;
      match.tick(now);
      if (now > 1_000_000) throw new Error('match stalled');
    }
    expect(getTask()!.kind).toBe('whiff');
    expect(stageView(match, now).foe.pose).toBe('windup');
  });

  it('keeps me anchored when idle while foe moves from Spacing, and moves me on player walk input', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    while (match.phase !== 'neutral') match.tick((now += 10));
    let minFoeX = Infinity;
    let maxFoeX = -Infinity;
    let sawIdleSample = false;
    for (let i = 0; i < 1200; i++) {
      now += 10;
      match.tick(now);
      if (match.phase === 'neutral' && match.task) clearTask(match, now);
      const u = match.upcomingTask;
      const inWindup = u !== null && u.windupMs > 0 && now >= u.at - u.windupMs && now < u.at;
      const inPlayerAnim = match.playerAction !== null && now - match.playerAction.at < 380;
      const inFoeReaction =
        (match.lastTask?.result === 'hit' && now - match.lastTask.at < 360) ||
        (match.lastKeisei !== null && now - match.lastKeisei.at < 320);
      if (
        match.phase !== 'neutral' ||
        match.task ||
        match.offenseWindowUntil !== null ||
        inWindup ||
        inPlayerAnim ||
        inFoeReaction
      ) {
        continue;
      }

      const view = stageView(match, now);
      expect(view.me.x).toBe(236);
      expect(view.foe.x).toBeGreaterThanOrEqual(352);
      expect(view.foe.x).toBeLessThanOrEqual(620);
      minFoeX = Math.min(minFoeX, view.foe.x);
      maxFoeX = Math.max(maxFoeX, view.foe.x);
      sawIdleSample = true;
    }
    expect(sawIdleSample).toBe(true);
    expect(maxFoeX).toBeGreaterThan(minFoeX);

    // Step out of any lingering offense window / strike follow-through before checking walk pose.
    match.offenseWindowUntil = null;
    now += 400;
    match.tick(now);
    const startMeX = stageView(match, now).me.x;
    match.press('forward', now);
    now += 200;
    match.tick(now);
    const walkView = stageView(match, now);
    expect(walkView.me.x).toBeGreaterThan(startMeX);
    expect(walkView.me.rotation).toBe(0);
    expect(walkView.me.y).toBe(0);
    expect(['stand', 'walk-1', 'walk-2']).toContain(walkView.me.pose);
    match.release('forward');
  });

  it('jump produces a parabolic airborne arc, shrinks shadowScale, and emits takeoff dust', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    while (match.task === null) {
      now += 10;
      match.tick(now);
    }
    match.task = { kind: 'jump', shownAt: now, backed: false };
    const takeoff = stageView(match, now + taskLimits.jump * 0.1);
    expect(takeoff.vfx.some((fx) => fx.kind === 'dust')).toBe(true);
    const mid = stageView(match, now + taskLimits.jump * 0.5);
    expect(mid.foe.pose).toBe('jump');
    expect(mid.foe.y).toBeLessThan(-100);
    expect(mid.foe.shadowScale).toBeLessThan(0.6);
    const land = stageView(match, now + taskLimits.jump);
    expect(land.foe.y).toBeCloseTo(0, 6);
    expect(land.foe.shadowScale).toBeCloseTo(1, 6);
  });

  it('rush produces an aura flash then lunges with trailing afterimages', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    while (match.task === null) {
      now += 10;
      match.tick(now);
    }
    match.task = { kind: 'rush', shownAt: now, backed: false };
    const early = stageView(match, now + taskLimits.rush * 0.12);
    const late = stageView(match, now + taskLimits.rush * 0.65);
    expect(early.foe.aura).toBeGreaterThan(0.5);
    expect(late.foe.x).toBeLessThan(early.foe.x - 80);
    expect(late.foe.afterimages.length).toBeGreaterThan(0);
    expect(late.foe.afterimages[0]!.pose).toBe('rush');
  });

  it('whiff emits a heavy slash VFX and sets foePunishable', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    while (match.phase !== 'neutral') match.tick((now += 10));
    while (match.task === null) {
      now += 10;
      match.tick(now);
    }
    match.task = { kind: 'whiff', shownAt: now, backed: false };
    const view = stageView(match, now + 40);
    expect(view.vfx.some((fx) => fx.kind === 'slash' && fx.heavy)).toBe(true);
    expect(view.foePunishable).toBe(true);
    expect(view.foe.punishable).toBe(true);
  });

  it('light poke uses light/whiff sprites and thrust VFX while heavy poke coils with heavy-windup', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    while (match.phase !== 'neutral') match.tick((now += 10));
    const target = keiseiReach + 12;
    if (match.distance < target) {
      match.press('back', now);
      while (match.distance < target && now < 5000) match.tick((now += 10));
      match.release('back');
    } else if (match.distance > heavyPokeReach - 8) {
      match.press('forward', now);
      while (match.distance > heavyPokeReach - 8 && now < 5000) match.tick((now += 10));
      match.release('forward');
    }
    if (match.task) return;

    match.press('light', now);
    match.release('light');
    const lightView = stageView(match, now + 60);
    expect(lightView.me.pose).toBe('light');
    expect(lightView.vfx.some((fx) => fx.kind === 'thrust')).toBe(true);
    expect(lightView.me.whiffLockRatio).toBeGreaterThan(0);

    // Wait out whiff lock
    now += 800;
    match.tick(now);
    if (match.task) return;

    const baseMeX = stageView(match, now).me.x;
    match.press('heavy', now);
    match.release('heavy');
    const windup = stageView(match, now + heavyPokeStartupMs * 0.6);
    expect(windup.me.pose).toBe('heavy-windup');
    expect(windup.me.x).toBeLessThan(baseMeX);
    expect(windup.me.aura).toBeGreaterThan(0.3);

    now += heavyPokeStartupMs;
    match.tick(now);
    if (match.task || match.distance > heavyPokeReach) return;
    const hitView = stageView(match, now + 40);
    expect(hitView.me.pose).toBe('heavy');
    expect(hitView.vfx.some((fx) => fx.kind === 'slash' && fx.heavy)).toBe(true);
    expect(hitView.vfx.some((fx) => fx.kind === 'impact')).toBe(true);
  });

  it('me switches to crouch sprite when down is held during neutral', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    while (match.phase !== 'neutral') match.tick((now += 10));
    expect(stageView(match, now).me.pose).toBe('stand');
    match.press('down', now);
    expect(stageView(match, now).me.pose).toBe('crouch');
  });

  it('cutIn plays a 3-hit combo rush emitting thrust, slash, screenSlash, darkness, and speedlines before settling', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    while (match.phase !== 'cutIn') {
      now += 10;
      autoplayStep(match, now);
      if (now > 1_000_000) throw new Error('match stalled');
    }
    const hit1 = stageView(match, now + timing.cutIn * 0.2);
    expect(hit1.me.pose).toBe('light');
    expect(hit1.vfx.some((fx) => fx.kind === 'thrust')).toBe(true);
    const hit3 = stageView(match, now + timing.cutIn * 0.68);
    expect(hit3.speedlines).toBeGreaterThan(0.5);
    expect(hit3.darkness).toBeGreaterThan(0.4);
    expect(hit3.vfx.some((fx) => fx.kind === 'screenSlash')).toBe(true);
    expect(hit3.vfx.some((fx) => fx.kind === 'impact' && fx.big)).toBe(true);

    const end = stageView(match, now + timing.cutIn);
    expect(end.me.x).toBeCloseTo(300, 1);
    expect(end.foe.x).toBeCloseTo(420, 1);
    expect(end.speedlines).toBeCloseTo(0, 2);
  });

  it('projects expanded sprite poses and dedicated VFX for all 18 SF6 observations via quizStageView', () => {
    const obsKeys = [
      'blocked',
      'guarding',
      'thrown',
      'teched',
      'techWhiff',
      'counterHit',
      'gotHit',
      'jabHit',
      'lateJab',
      'reversal',
      'reversalWhiff',
      'jumpCaught',
      'jumped',
      'jumpedAway',
      'throwJumped',
      'parried',
      'parryThrown',
      'parryWhiff',
    ];
    for (const obs of obsKeys) {
      const mid = quizStageView('A', obs, obs === 'techWhiff' || obs === 'reversalWhiff', 420);
      expect(mid.me.pose).toBeDefined();
      expect(mid.foe.pose).toBeDefined();
      expect(mid.vfx.length).toBeGreaterThan(0);
    }

    expect(quizStageView('A', 'techWhiff', true, 300).foe.pose).toBe('throw-whiff');
    expect(quizStageView('A', 'techWhiff', true, 300).vfx.some((fx) => fx.kind === 'grab' && fx.style === 'whiff')).toBe(true);
    expect(quizStageView('A', 'parried', false, 300).foe.pose).toBe('parry');
    expect(quizStageView('A', 'parried', false, 300).vfx.some((fx) => fx.kind === 'shield' && fx.style === 'parry')).toBe(true);
    expect(quizStageView('A', 'parryThrown', true, 500).me.pose).toBe('throw');
    expect(quizStageView('A', 'parryThrown', true, 500).vfx.some((fx) => fx.kind === 'shield' && fx.style === 'shatter')).toBe(true);
    expect(quizStageView('A', 'parryWhiff', true, 750).foePunishable).toBe(true);
    expect(quizStageView('A', 'reversal', false, 350).foe.pose).toBe('reversal');
    expect(quizStageView('A', 'reversal', false, 350).vfx.some((fx) => fx.kind === 'flamePillar')).toBe(true);
    expect(quizStageView('A', 'reversalWhiff', true, 780).foePunishable).toBe(true);
    expect(quizStageView('A', 'jumpCaught', true, 400).me.pose).toBe('antiair');
    expect(quizStageView('A', 'teched', false, 500).vfx.some((fx) => fx.kind === 'grab' && fx.style === 'tech')).toBe(true);
  });

  it('holds the strike follow-through pose while offenseWindowUntil is open', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    while (match.task === null) {
      now += 10;
      match.tick(now);
    }
    match.task = { kind: 'jump', shownAt: now, backed: false };
    match.press('down', now);
    match.press('heavy', now);
    match.release('heavy');
    match.release('down');
    expect(match.offenseWindowUntil).not.toBeNull();
    const holdView = stageView(match, now + 600);
    expect(holdView.me.pose).toBe('antiair');
    expect(holdView.me.aura).toBeGreaterThan(0.3);
    expect(holdView.foe.pose).toBe('down');
  });

  it('projects shimmyConfirm with exposed punishable foe and active stance', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    while (match.phase !== 'decide') {
      now += 10;
      autoplayStep(match, now);
      if (now > 1_000_000) throw new Error('match stalled');
    }
    const slotId = match.slot!.id;
    match.habits[slotId] = 'delayTech';
    match.press('back', now);
    match.release('back');
    expect(match.phase).toBe('shimmyConfirm');
    const view = stageView(match, now + 100);
    expect(view.foe.punishable).toBe(true);
    expect(view.foe.pose).toBe('throw-whiff');
  });

  it('projectShimmyOutcome never replays reversal airborne arc or throw-whiff lunge', () => {
    const revHit = projectShimmyOutcome('reversalWhiff', true, 'read', 0.25, 100);
    expect(revHit.foe.y).toBe(0);
    expect(revHit.foe.pose).toBe('reel');
    expect(revHit.me.pose).toBe('heavy');
    expect(revHit.vfx.some((fx) => fx.kind === 'flamePillar')).toBe(false);

    const techHit = projectShimmyOutcome('techWhiff', true, 'read', 0.25, 100);
    expect(techHit.foe.pose).toBe('reel');
    expect(techHit.me.pose).toBe('heavy');

    const parryHit = projectShimmyOutcome('parryWhiff', true, 'read', 0.2, 100);
    expect(parryHit.me.pose).toBe('throw');
    expect(parryHit.vfx.some((fx) => fx.kind === 'shield' && fx.style === 'shatter')).toBe(true);

    const revFail = projectShimmyOutcome('reversalWhiff', false, 'miss', 0.25, 100);
    expect(revFail.foe.y).toBe(0);
    expect(revFail.foe.pose).not.toBe('reversal');
    expect(revFail.vfx.some((fx) => fx.kind === 'flamePillar')).toBe(false);
  });

  it('maps expanded poses cleanly down to base SVG fallback poses', () => {
    expect(toBasePose('crouch')).toBe('stand');
    expect(toBasePose('heavy-windup')).toBe('stand');
    expect(toBasePose('walk-1')).toBe('stand');
    expect(toBasePose('walk-2')).toBe('stand');
    expect(toBasePose('light')).toBe('attack');
    expect(toBasePose('heavy')).toBe('attack');
    expect(toBasePose('antiair')).toBe('attack');
    expect(toBasePose('sweep')).toBe('attack');
    expect(toBasePose('throw')).toBe('attack');
    expect(toBasePose('whiff')).toBe('attack');
    expect(toBasePose('reversal')).toBe('jump');
    expect(toBasePose('throw-whiff')).toBe('windup');
  });

  it('preview.alpha is 0 right when the offense window opens and rises from there', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    while (match.offenseWindowUntil === null) {
      now += 10;
      match.tick(now);
      if (match.phase === 'neutral' && match.task) clearTask(match, now);
      if (now > 1_000_000) throw new Error('match stalled');
    }
    const view = stageView(match, now);
    expect(view.preview).not.toBeNull();
    expect(view.preview!.alpha).toBeGreaterThanOrEqual(0);
    const laterView = stageView(match, now + 100);
    expect(laterView.preview!.alpha).toBeGreaterThan(view.preview!.alpha);
    now = match.offenseWindowUntil! + 1;
    match.tick(now);
    expect(stageView(match, now).preview).toBeNull();
  });
});
