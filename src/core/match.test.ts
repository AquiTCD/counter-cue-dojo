import { describe, expect, test } from 'vitest';
import { sf6 } from '../packs/sf6';
import { Match, timing, type MatchConfig } from './match';
import { answerTask, keiseiCooldownAfterTask, makeTask, taskLimits } from './neutral';
import { autoplayUntil, clearTask } from './testSupport';

const config: MatchConfig = { levelId: 'intro', rounds: 2, tempo: 'slow', seed: 42 };

describe('match flow', () => {
  test('runs every round and ends', () => {
    const match = new Match(sf6, config, 0);
    autoplayUntil(match, 0, () => match.phase === 'matchResult');
    expect(match.round).toBe(2);
    expect(match.decisions.length).toBeGreaterThan(4);
    // autoplayStep never answers a decide, so every one of them times out.
    expect(match.decisions.every((d) => d.verdict === 'timeout')).toBe(true);
  });

  test('same seed and inputs give the same match', () => {
    const play = () => {
      const match = new Match(sf6, config, 0);
      autoplayUntil(match, 0, () => match.phase === 'matchResult');
      return match.decisions.map((d) => `${d.slotId}:${d.habitId}:${d.sinceLastMs}`);
    };
    expect(play()).toEqual(play());
  });

  test('presses during the cut-in and held buttons choose nothing', () => {
    const match = new Match(sf6, config, 0);
    let now = autoplayUntil(match, 0, () => match.phase === 'cutIn');
    match.press('throw', now);
    now = autoplayUntil(match, now, () => match.phase === 'decide');
    match.press('throw', now);
    expect(match.phase).toBe('decide');
    match.release('throw');
    match.press('throw', now);
    expect(match.lastDecision()?.option).toBe('throw');
  });

  test('choices open no sooner than 700ms after the last neutral task', () => {
    for (let seed = 0; seed < 100; seed++) {
      // 'middle' keeps this test clear of the intro-only opening grace.
      const match = new Match(sf6, { ...config, levelId: 'middle', seed }, 0);
      let taskAt = -Infinity;
      let now = 0;
      while (match.phase !== 'cutIn') {
        now += 10;
        match.tick(now);
        // autoplayStep would clear the task in this same step, hiding it from the check below.
        if (match.phase === 'neutral' && match.task) {
          taskAt = match.task.shownAt;
          clearTask(match, now);
        }
        if (match.phase === 'neutral' && match.offenseWindowUntil !== null && now <= match.offenseWindowUntil) {
          match.press('offense', now);
          match.release('offense');
        }
        if (now > 1_000_000) throw new Error('match stalled');
      }
      expect(taskAt).toBeGreaterThan(-Infinity);
      now = autoplayUntil(match, now, () => match.phase === 'decide');
      expect(now - taskAt).toBeGreaterThanOrEqual(timing.afterTask);
    }
  });

  test('a late strike is delayed only where the level has it', () => {
    for (const [levelId, expected] of [['intro', 'meaty'], ['middle', 'delayed']] as const) {
      const match = new Match(sf6, { ...config, levelId }, 0);
      const now = autoplayUntil(match, 0, () => match.phase === 'decide');
      match.press('light', now + timing.delayedFrom);
      expect(match.lastDecision()?.option).toBe(expected);
    }
  });

  test('a paused interrupt is dropped without being recorded', () => {
    const match = new Match(sf6, config, 0);
    let now = autoplayUntil(match, 0, () => match.phase === 'decide');
    match.interrupt(now);
    expect(match.decisions).toHaveLength(0);
    now = autoplayUntil(match, now, () => match.phase === 'decide');
    match.press('light', now);
    expect(match.lastDecision()?.appearance).toBe(1);
  });

  test('the offense window closes after timing.offenseWindow and nothing happens late', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    while (match.offenseWindowUntil === null) {
      now += 10;
      match.tick(now);
      if (match.phase === 'neutral' && match.task) clearTask(match, now);
      if (now > 1_000_000) throw new Error('match stalled');
    }
    now = match.offenseWindowUntil! + 1;
    match.press('offense', now);
    expect(match.phase).toBe('neutral');
    // A lapsed window must clear itself on the next tick, or light would never be a keisei again.
    match.tick(now);
    expect(match.offenseWindowUntil).toBeNull();
  });
});

describe('offense window', () => {
  test('a keisei poke can land on C and raises keiseiHits', () => {
    let sawC = false;
    for (let seed = 0; seed < 50 && !sawC; seed++) {
      // A fresh match's 'shown' history is empty, so the first poke is an even B/C pick.
      const match = new Match(sf6, { ...config, levelId: 'middle', seed }, 0);
      let now = 0;
      while (match.task === null) match.tick((now += 10));
      now = match.task!.shownAt + taskLimits[match.task!.kind] + 10;
      match.tick(now);
      now += 200;
      match.tick(now);
      match.press('light', now);
      match.release('light');
      if (match.offenseWindowUntil === null) continue;
      match.press('offense', now);
      if (match.slot?.id === 'C') {
        sawC = true;
        expect(match.keiseiHits).toBe(1);
      } else {
        expect(match.slot?.id).toBe('B');
        expect(match.keiseiHits).toBe(0);
      }
    }
    expect(sawC).toBe(true);
  });

  test('jump and whiff route to A, rush routes to B', () => {
    const route: Record<'jump' | 'rush' | 'whiff', string> = { jump: 'A', rush: 'B', whiff: 'A' };
    for (const kind of ['jump', 'rush', 'whiff'] as const) {
      // The intro level's opening grace suppresses the window; use 'middle' to test routing alone.
      const match = new Match(sf6, { ...config, levelId: 'middle' }, 0);
      let now = 0;
      while (match.task === null) match.tick((now += 10));
      match.task!.kind = kind;
      if (kind === 'jump') {
        match.press('down', now);
        match.press('heavy', now);
      } else if (kind === 'rush') {
        match.press('light', now);
      } else {
        match.press('back', now);
        match.release('back');
        match.press('heavy', now);
      }
      expect(match.offenseWindowUntil).not.toBeNull();
      match.press('offense', now);
      expect(match.slot?.id).toBe(route[kind]);
    }
  });

  test('a next task never spawns inside an open offense window (H2)', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    while (match.offenseWindowUntil === null) {
      now += 10;
      match.tick(now);
      if (match.phase === 'neutral' && match.task) clearTask(match, now);
      if (now > 1_000_000) throw new Error('match stalled');
    }
    const windowEnd = match.offenseWindowUntil!;
    // Strictly before the window's last instant: right at it, a task may fairly start.
    while (now + 10 < windowEnd) {
      now += 10;
      match.tick(now);
      expect(match.task).toBeNull();
    }
  });

  test('keisei resolves to B in a 1-round match without crashing (C1)', () => {
    for (let seed = 0; seed < 50; seed++) {
      // 'middle', not 'intro', to isolate this from the intro-only opening grace.
      const match = new Match(sf6, { levelId: 'middle', rounds: 1, tempo: 'slow', seed }, 0);
      let now = 0;
      while (match.task === null) match.tick((now += 10));
      // Let the task time out (a miss), then poke once the cooldowns have cleared.
      now = match.task!.shownAt + taskLimits[match.task!.kind] + 10;
      match.tick(now);
      expect(match.task).toBeNull();
      now += 200;
      match.tick(now);
      match.press('light', now);
      match.release('light');
      expect(match.offenseWindowUntil).not.toBeNull();
      match.press('offense', now);
      expect(match.slot?.id).toBe('B');
    }
  });

  test('a light press while a task is live answers the task, not a keisei', () => {
    const match = new Match(sf6, { ...config, levelId: 'middle' }, 0);
    let now = 0;
    while (match.task === null) match.tick((now += 10));
    match.task!.kind = 'rush';
    match.press('light', now);
    expect(match.lastTask?.result).toBe('hit');
    expect(match.offenseWindowUntil).not.toBeNull();
  });

  test('a light press right after a task ends is too soon to be a keisei, but fine once cooled down (H3)', () => {
    // 'middle', not 'intro': isolates this from the intro-only opening grace.
    const match = new Match(sf6, { ...config, levelId: 'middle' }, 0);
    let now = 0;
    while (match.task === null) match.tick((now += 10));
    match.task!.kind = 'whiff';
    now = match.task!.shownAt + taskLimits.whiff + 10;
    match.tick(now);
    expect(match.task).toBeNull();

    match.press('light', now);
    match.release('light');
    expect(match.offenseWindowUntil).toBeNull();

    now += keiseiCooldownAfterTask;
    match.tick(now);
    match.press('light', now);
    match.release('light');
    expect(match.offenseWindowUntil).not.toBeNull();
  });
});

describe('intro level adjustments', () => {
  test("the intro level's round runs introBonusTime longer than another level's", () => {
    const intro = new Match(sf6, config, 0);
    let now1 = 0;
    while (intro.phase === 'roundStart') intro.tick((now1 += 10));

    const middle = new Match(sf6, { ...config, levelId: 'middle' }, 0);
    let now2 = 0;
    while (middle.phase === 'roundStart') middle.tick((now2 += 10));

    expect(intro.roundEndsAt - now1 - (middle.roundEndsAt - now2)).toBe(timing.introBonusTime);
  });

  test('the opening grace keeps the offense window from opening on the intro level', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    while (match.task === null) match.tick((now += 10));
    match.task!.kind = 'rush';
    match.press('light', now);
    expect(match.lastTask?.result).toBe('hit');
    expect(match.offenseWindowUntil).toBeNull();
  });

  test('the grace lifts once timing.introGrace has passed', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    while (match.phase !== 'neutral') match.tick((now += 10));
    now += timing.introGrace;
    match.tick(now);
    while (match.task === null) match.tick((now += 10));
    match.task!.kind = 'rush';
    match.press('light', now);
    expect(match.offenseWindowUntil).not.toBeNull();
  });

  test('a timed-out task reports reason "late"', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    while (match.task === null) match.tick((now += 10));
    const kind = match.task!.kind;
    now = match.task!.shownAt + taskLimits[kind] + 10;
    match.tick(now);
    expect(match.lastTask).toEqual({ result: 'miss', at: now, kind, reason: 'late' });
  });

  test('a wrong button on a live task reports reason "wrongButton"', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    while (match.task === null) match.tick((now += 10));
    match.task!.kind = 'jump';
    match.press('throw', now);
    expect(match.lastTask?.result).toBe('miss');
    expect(match.lastTask?.reason).toBe('wrongButton');
  });
});

describe('neutral tasks', () => {
  const task = (kind: 'jump' | 'rush' | 'whiff') => ({ ...makeTask(0, () => 0), kind });

  test('anti-air needs down held', () => {
    expect(answerTask(task('jump'), 'heavy', true)).toBe('hit');
    expect(answerTask(task('jump'), 'heavy', false)).toBe('miss');
  });

  test('whiff punish needs a step back first', () => {
    const whiff = task('whiff');
    expect(answerTask(whiff, 'back', false)).toBeNull();
    expect(answerTask(whiff, 'heavy', false)).toBe('hit');
    expect(answerTask(task('whiff'), 'heavy', false)).toBe('miss');
  });

  test('rush is stopped with light', () => {
    expect(answerTask(task('rush'), 'light', false)).toBe('hit');
  });
});
