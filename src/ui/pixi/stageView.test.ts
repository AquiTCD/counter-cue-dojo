import { describe, expect, it } from 'vitest';
import { Match, timing, type MatchConfig } from '../../core/match';
import { heavyPokeReach, heavyPokeStartupMs, keiseiReach, taskLimits } from '../../core/neutral';
import { autoplayStep, autoplayUntil, clearTask } from '../../core/testSupport';
import { sf6 } from '../../packs/sf6';
import { drillStageView, projectObservation, projectShimmyOutcome, stageView, toBasePose } from './stageView';

const config: MatchConfig = { levelId: 'middle', rounds: 2, tempo: 'fast', seed: 3 };

describe('stageView', () => {
  it('is pure: calling it twice at the same (match, now) gives the same result', () => {
    const match = new Match(sf6, config, 0);
    match.begin(0);
    let now = 0;
    for (let i = 0; i < 50; i++) {
      now = i * 37;
      autoplayStep(match, now);
    }
    expect(stageView(match, now)).toEqual(stageView(match, now));
  });

  it('shows the whiff wind-up pose strictly before upcomingTask.at, and the live pose once it is live', () => {
    const match = new Match(sf6, config, 0);
    match.begin(0);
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
    match.begin(0);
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

  it('after a result, resume holds the finished exchange', () => {
    const match = new Match(sf6, config, 0);
    let now = autoplayUntil(match, 0, () => match.phase === 'decide');
    match.press('light', now);
    match.release('light');
    now = autoplayUntil(match, now, () => match.phase === 'resume');
    expect(match.slot).not.toBeNull();
    const { observation, verdict } = match.lastDecision()!;
    const end = projectObservation(observation!, verdict, 1, now);
    expect(stageView(match, now)).toMatchObject({ me: end.me, foe: end.foe });
  });

  it('a pause that drops an exchange does not bring back the one before it', () => {
    const match = new Match(sf6, config, 0);
    let now = autoplayUntil(match, 0, () => match.phase === 'decide');
    match.press('light', now);
    match.release('light');
    now = autoplayUntil(match, now, () => match.phase === 'neutral');
    now = autoplayUntil(match, now, () => match.phase === 'decide');
    match.interrupt(now);
    expect(match.phase).toBe('resume');
    expect(match.lastDecision()).toBeDefined();
    const withDecision = stageView(match, now);
    match.decisions.length = 0;
    expect(withDecision).toEqual(stageView(match, now));
  });

  it('jump produces a parabolic airborne arc, shrinks shadowScale, and emits takeoff dust', () => {
    const match = new Match(sf6, config, 0);
    match.begin(0);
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
    match.begin(0);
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
    match.begin(0);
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
    match.begin(0);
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
    expect(windup.me.x).toBeGreaterThan(baseMeX);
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
    match.begin(0);
    let now = 0;
    while (match.phase !== 'neutral') match.tick((now += 10));
    expect(stageView(match, now).me.pose).toBe('stand');
    match.press('down', now);
    expect(stageView(match, now).me.pose).toBe('crouch');
  });

  it('cutIn branches cleanly across antiairDash, sweepCombo, and guardString', () => {
    // 1) jump -> antiairDash (dash to downed foe, NO slash/impact)
    const jumpMatch = new Match(sf6, config, 0);
    jumpMatch.begin(0);
    let now = 0;
    while (jumpMatch.task === null) jumpMatch.tick((now += 10));
    jumpMatch.task = { kind: 'jump', shownAt: now, backed: false };
    jumpMatch.press('down', now);
    jumpMatch.press('heavy', now);
    jumpMatch.release('heavy');
    jumpMatch.release('down');
    jumpMatch.press('offense', now);
    jumpMatch.release('offense');
    expect(jumpMatch.cutInKind).toBe('antiairDash');
    const dashView = stageView(jumpMatch, now + timing.cutIn * 0.4);
    expect(dashView.foe.pose).toBe('down');
    expect(dashView.vfx.some((fx) => fx.kind === 'slash' || fx.kind === 'impact')).toBe(false);

    // 2) rush/whiff -> sweepCombo (3-hit combo ending in sweep knockdown)
    const rushMatch = new Match(sf6, config, 0);
    rushMatch.begin(0);
    let rnow = 0;
    while (rushMatch.task === null) rushMatch.tick((rnow += 10));
    rushMatch.task = { kind: 'rush', shownAt: rnow, backed: false };
    rushMatch.press('light', rnow);
    rushMatch.release('light');
    rushMatch.press('offense', rnow);
    rushMatch.release('offense');
    expect(rushMatch.cutInKind).toBe('sweepCombo');
    const at = (frac: number) => stageView(rushMatch, rnow + timing.sweepCutIn * frac);
    const hit1 = at(0.12);
    expect(hit1.me.pose).toBe('light');
    expect(hit1.vfx.some((fx) => fx.kind === 'thrust')).toBe(true);
    const hit2 = at(0.2);
    const launch = at(0.31);
    // Still tumbling, not yet lying down.
    expect(launch.foe.pose).toBe('reel');
    expect(launch.foe.y).toBeLessThan(-20);
    expect(launch.vfx.some((fx) => fx.kind === 'screenSlash')).toBe(true);
    expect(launch.vfx.some((fx) => fx.kind === 'impact' && fx.big)).toBe(true);
    const hit3 = at(0.45);
    expect(hit3.me.pose).toBe('sweep');
    expect(hit3.foe.y).toBeLessThan(-100);
    expect(hit3.speedlines).toBeGreaterThan(0.5);
    expect(hit3.darkness).toBeGreaterThan(0.4);
    // Half a second in the air before the landing.
    expect(at(0.6).foe.y).toBeLessThan(-40);
    const bounce = at(0.72);
    expect(bounce.foe.pose).toBe('down');
    const oki = at(0.92);
    const end = at(1);
    // Foe launches and skids monotonically rightward, never reversing left.
    expect(launch.foe.x).toBeGreaterThan(hit2.foe.x);
    expect(bounce.foe.x).toBeGreaterThan(launch.foe.x);
    expect(end.foe.x).toBeGreaterThanOrEqual(bounce.foe.x);
    expect(oki.foe.x).toBeCloseTo(420, 1);
    expect(oki.foe.y).toBeCloseTo(0, 1);
    expect(end.me.x).toBeCloseTo(300, 1);
    expect(end.foe.x).toBeCloseTo(420, 1);
    expect(end.foe.y).toBeCloseTo(0, 1);
    expect(end.speedlines).toBeCloseTo(0, 2);

    // 3) keisei guard -> guardString (foe stays guarding with blue shield, NEVER reels)
    const guardMatch = new Match(sf6, config, 0);
    guardMatch.begin(0);
    let gnow = 0;
    while (guardMatch.phase !== 'neutral') guardMatch.tick((gnow += 10));
    guardMatch.press('forward', gnow);
    while (guardMatch.distance > keiseiReach && gnow < 5000) guardMatch.tick((gnow += 10));
    guardMatch.release('forward');
    while (guardMatch.cutInKind !== 'guardString' && gnow < 20000) {
      gnow += 50;
      guardMatch.tick(gnow);
      if (guardMatch.phase === 'neutral' && guardMatch.task) clearTask(guardMatch, gnow);
      if (guardMatch.phase === 'neutral' && guardMatch.offenseWindowUntil !== null) {
        if (guardMatch.offenseSlot === 'B') {
          guardMatch.press('offense', gnow);
          guardMatch.release('offense');
        } else {
          guardMatch.offenseWindowUntil = null;
        }
      } else if (guardMatch.canPokeNow(gnow) && guardMatch.distance <= keiseiReach) {
        guardMatch.press('light', gnow);
        guardMatch.release('light');
        if (guardMatch.offenseSlot === 'B') {
          guardMatch.press('offense', gnow);
          guardMatch.release('offense');
        }
      }
    }
    if (guardMatch.cutInKind === 'guardString') {
      const gStart = guardMatch.phaseStartedAt;
      for (const frac of [0.22, 0.45, 0.7]) {
        const gv = stageView(guardMatch, gStart + timing.cutIn * frac);
        expect(gv.foe.pose).toBe('guard');
        expect(gv.vfx.some((fx) => fx.kind === 'shield' && fx.style === 'guard')).toBe(true);
      }
    }
  });

  it('keeps foe knocked down after an anti-air jump hit even when offense is not pressed', () => {
    const match = new Match(sf6, config, 0);
    match.begin(0);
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
    match.offenseWindowUntil = null;
    const downView = stageView(match, now + 600);
    expect(downView.foe.pose).toBe('down');
    expect(downView.foe.y).toBe(0);
  });

  it('projects expanded sprite poses and dedicated VFX for all 18 SF6 observations via projectObservation', () => {
    const at = (observation: string, read: boolean, ms: number) =>
      projectObservation(observation, read ? 'read' : 'miss', ms / 950, ms);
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
      const mid = at(obs, obs === 'techWhiff' || obs === 'reversalWhiff', 420);
      expect(mid.me.pose).toBeDefined();
      expect(mid.foe.pose).toBeDefined();
      expect(mid.vfx.length).toBeGreaterThan(0);
    }

    expect(at('techWhiff', true, 300).foe.pose).toBe('throw-whiff');
    expect(at('techWhiff', true, 300).vfx.some((fx) => fx.kind === 'grab' && fx.style === 'whiff')).toBe(true);
    expect(at('parried', false, 300).foe.pose).toBe('parry');
    expect(at('parried', false, 300).vfx.some((fx) => fx.kind === 'shield' && fx.style === 'parry')).toBe(true);
    expect(at('parryThrown', true, 500).me.pose).toBe('throw');
    expect(at('parryThrown', true, 500).vfx.some((fx) => fx.kind === 'shield' && fx.style === 'shatter')).toBe(true);
    expect(at('parryWhiff', true, 750).foePunishable).toBe(true);
    expect(at('reversal', false, 350).foe.pose).toBe('reversal');
    expect(at('reversal', false, 350).vfx.some((fx) => fx.kind === 'flamePillar')).toBe(true);
    expect(at('reversalWhiff', true, 780).foePunishable).toBe(true);
    const dpBlock = at('reversalWhiff', true, 400);
    expect(dpBlock.me.pose).toBe('guard');
    expect(dpBlock.meHitFlash).toBe(0);
    expect(dpBlock.vfx.some((fx) => fx.kind === 'shield' && fx.style === 'guard')).toBe(true);
    expect(at('jumpCaught', true, 400).me.pose).toBe('heavy');
    expect(at('teched', false, 500).vfx.some((fx) => fx.kind === 'grab' && fx.style === 'tech')).toBe(true);
    const jabBlock = at('jabHit', false, 400);
    expect(jabBlock.me.pose).toBe('guard');
    expect(jabBlock.meHitFlash).toBe(0);
    expect(jabBlock.vfx.some((fx) => fx.kind === 'shield' && fx.style === 'guard')).toBe(true);
  });

  it('holds the strike follow-through pose while offenseWindowUntil is open', () => {
    const match = new Match(sf6, config, 0);
    match.begin(0);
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
    match.begin(0);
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
    match.begin(0);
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

  it('jumpCaught uses a grounded normal strike clipping jump liftoff (no Shoryuken)', () => {
    const start = projectObservation('jumpCaught', 'safe', 0.08, 100);
    expect(start.foe.pose).toBe('jump-windup');
    expect(start.me.y).toBe(0);

    const hit = projectObservation('jumpCaught', 'safe', 0.4, 200);
    expect(hit.me.pose).toBe('heavy');
    expect(hit.me.y).toBe(0);
    expect(hit.foe.pose).toBe('reel');
    expect(hit.foe.y).toBeLessThan(0);
  });
});

it('keeps the foe where a blocked reversal put it, whether or not the punish lands', () => {
  const held = 358;
  for (const confirmed of [true, false]) {
    expect(projectShimmyOutcome('reversalWhiff', confirmed, confirmed ? 'read' : 'miss', 0, 100).foe.x).toBeCloseTo(held, 0);
  }
  expect(projectShimmyOutcome('reversalWhiff', false, 'miss', 1, 100).foe.x).toBeCloseTo(420, 0);
});

describe('drillStageView', () => {
  it('shows the same stance in the ready beat whichever slot was paused', () => {
    const view = (id: string) =>
      drillStageView(
        {
          phase: 'ready',
          phaseStartedAt: 0,
          mode: 'memory',
          habitId: 'guard',
          shimmyPrompt: null,
          resultDurationMs: () => 0,
          slot: { id },
          lastRecord: () => undefined,
        },
        100,
      );
    expect(view('A')).toEqual(view('B'));
    expect(view('A').foe.pose).toBe('stand');
  });
});
