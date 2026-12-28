import { describe, expect, test } from 'vitest';
import { sf6 } from '../packs/sf6';
import { candidates } from './judge';
import { Match, timing, type MatchConfig } from './match';
import {
  answerTask,
  heavyPokeReach,
  heavyPokeStartupMs,
  heavyPokeWhiffLockMs,
  keiseiCooldownAfterTask,
  keiseiReach,
  keiseiWhiffLockMs,
  taskLimits,
} from './neutral';
import { summarize } from './summary';
import {
  advanceUntil,
  autoplayUntil,
  clearTask,
  startMatch,
  tickUntil,
  untilDecide,
  untilOffenseWindow,
  untilTask,
  untilWindup,
  walkUntilReady,
} from './testSupport';

const config: MatchConfig = { levelId: 'intro', rounds: 2, tempo: 'slow', seed: 42 };
const middle: MatchConfig = { ...config, levelId: 'middle' };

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
    now = untilDecide(match, now);
    match.press('throw', now);
    expect(match.phase).toBe('decide');
    match.release('throw');
    match.press('throw', now);
    expect(match.lastDecision()?.option).toBe('throw');
  });

  test('choices open no sooner than 700ms after the last neutral task', () => {
    for (let seed = 0; seed < 100; seed++) {
      const match = startMatch({ ...middle, seed });
      let now = untilTask(match, 0);
      const taskAt = match.task!.shownAt;
      clearTask(match, now);
      match.press('offense', now);
      match.release('offense');
      expect(match.phase).toBe('cutIn');
      now = untilDecide(match, now);
      expect(now - taskAt).toBeGreaterThanOrEqual(700);
    }
  });

  test('light is always meaty regardless of timing; heavy is delayed only where the level has it', () => {
    for (const levelId of ['intro', 'middle'] as const) {
      const match = new Match(sf6, { ...config, levelId }, 0);
      const now = untilDecide(match, 0);
      match.press('light', now + 900);
      expect(match.lastDecision()?.option).toBe('meaty');
    }

    const intro = new Match(sf6, { ...config, levelId: 'intro' }, 0);
    const introNow = untilDecide(intro, 0);
    intro.press('heavy', introNow + 200);
    expect(intro.phase).toBe('decide');
    expect(intro.decisions).toHaveLength(0);

    const delaying = new Match(sf6, middle, 0);
    const delayingNow = untilDecide(delaying, 0);
    delaying.press('heavy', delayingNow + 200);
    expect(delaying.lastDecision()?.option).toBe('delayed');
  });

  test('a paused interrupt is dropped without being recorded', () => {
    const match = new Match(sf6, config, 0);
    let now = untilDecide(match, 0);
    match.interrupt(now);
    expect(match.decisions).toHaveLength(0);
    now = untilDecide(match, now);
    match.press('light', now);
    expect(match.lastDecision()?.appearance).toBe(1);
  });

  test('the offense window closes after timing.offenseWindow and nothing happens late', () => {
    const match = startMatch(config);
    let now = untilOffenseWindow(match, 0);
    now = match.offenseWindowUntil! + 1;
    match.press('offense', now);
    expect(match.phase).toBe('neutral');
    // A lapsed window must clear itself on the next tick, or light would never be a keisei again.
    match.tick(now);
    expect(match.offenseWindowUntil).toBeNull();
  });
});

describe('offense window', () => {
  test('a keisei poke lands on A as a hit, which raises keiseiHits, or on B as a guard', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 20; seed++) {
      // A fresh match's 'shown' history is empty, so the first poke is an even A/B pick.
      const match = startMatch({ ...middle, seed });
      const now = walkUntilReady(match, 0, 'forward', () => match.distance <= keiseiReach);
      match.press('light', now);
      match.press('offense', now);
      seen.add(match.slot!.id);
      if (match.slot!.id === 'A') {
        expect(match.cutInKind).toBe('sweepCombo');
        expect(match.keiseiHits).toBe(1);
      } else {
        expect(match.cutInKind).toBe('guardString');
        expect(match.keiseiHits).toBe(0);
      }
    }
    expect([...seen].sort()).toEqual(['A', 'B']);
  });

  test('all neutral task counters route to slot A with distinct cut-in kinds', () => {
    const expectedCutIn: Record<'jump' | 'rush' | 'whiff', string> = {
      jump: 'antiairDash',
      rush: 'sweepCombo',
      whiff: 'sweepCombo',
    };
    for (const kind of ['jump', 'rush', 'whiff'] as const) {
      const match = startMatch(middle);
      const now = untilTask(match, 0);
      match.task!.kind = kind;
      if (kind === 'jump') {
        match.press('down', now);
        match.press('heavy', now);
        match.release('heavy');
        match.release('down');
      } else if (kind === 'rush') {
        match.press('light', now);
        match.release('light');
      } else {
        match.press('back', now);
        match.press('heavy', now);
        match.release('heavy');
        match.release('back');
      }
      expect(match.offenseSlot).toBe('A');
      match.press('offense', now);
      match.release('offense');
      expect(match.slot?.id).toBe('A');
      expect(match.cutInKind).toBe(expectedCutIn[kind]);
    }
  });

  test('a next task never spawns inside an open offense window (H2)', () => {
    const match = startMatch(config);
    let now = untilOffenseWindow(match, 0);
    const windowEnd = match.offenseWindowUntil!;
    // Strictly before the window's last instant: right at it, a task may fairly start.
    while (now + 10 < windowEnd) {
      now += 10;
      match.tick(now);
      expect(match.task).toBeNull();
    }
  });

  test('a keisei resolves to A or B in a 1-round match, even right after a missed task (C1)', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 50; seed++) {
      const match = startMatch({ ...middle, rounds: 1, seed });
      // Let the task time out (a miss), walk into reach, then poke once cooldowns clear.
      let now = untilTask(match, 0);
      now = tickUntil(match, now, () => match.task === null);
      expect(match.lastTask?.result).toBe('miss');
      now = walkUntilReady(match, now, 'forward', () => match.distance <= keiseiReach);
      match.press('light', now);
      match.release('light');
      expect(match.offenseWindowUntil).not.toBeNull();
      match.press('offense', now);
      seen.add(match.slot!.id);
    }
    expect([...seen].sort()).toEqual(['A', 'B']);
  });

  test('a light press while a task is live answers the task, not a keisei', () => {
    const match = startMatch(middle);
    let now = untilTask(match, 0);
    match.task!.kind = 'rush';
    match.press('light', now);
    expect(match.lastTask?.result).toBe('hit');
    expect(match.offenseWindowUntil).not.toBeNull();
  });

  test('a light press right after a task ends is too soon to be a keisei, but fine once cooled down (H3)', () => {
    const match = startMatch(middle);
    let now = untilTask(match, 0);
    match.task!.kind = 'whiff';
    now = match.task!.shownAt + taskLimits.whiff + 10;
    match.tick(now);
    expect(match.task).toBeNull();

    // Immediately walk in so we are within keiseiReach when testing cooldown timing.
    match.press('forward', now);
    match.press('light', now);
    match.release('light');
    expect(match.offenseWindowUntil).toBeNull();
    expect(match.lastKeisei).toBeNull();

    now += keiseiCooldownAfterTask;
    now = tickUntil(match, now, () => match.distance <= keiseiReach, { limitMs: 2000 });
    match.release('forward');
    match.press('light', now);
    match.release('light');
    expect(match.offenseWindowUntil).not.toBeNull();
  });
});

describe('player movement, crouch and whiff recovery', () => {
  test('holding forward closes distance, back opens it, and crouch (including diagonals) stops walking', () => {
    const match = startMatch(middle);
    let now = 0;

    const d0 = match.distance;
    match.press('forward', now);
    for (let i = 0; i < 20; i++) match.tick((now += 10));
    const dForward = match.distance;
    expect(dForward).toBeLessThan(d0);
    match.release('forward');

    match.press('back', now);
    for (let i = 0; i < 20; i++) match.tick((now += 10));
    const dBack = match.distance;
    expect(dBack).toBeGreaterThan(dForward);
    match.release('back');

    // Diagonal crouch (down+back) holds crouch and stops walk movement.
    match.press('down', now);
    match.press('back', now);
    expect(match.isCrouching).toBe(true);
    expect(match.moveDir).toBe(0);
    match.release('back');
    match.release('down');
    expect(match.isCrouching).toBe(false);
  });

  test('a light poke from beyond keiseiReach whiffs and locks neutral inputs for keiseiWhiffLockMs', () => {
    const match = startMatch(middle);
    const now = walkUntilReady(match, 0, 'back', () => match.distance > keiseiReach + 5);

    match.press('light', now);
    match.release('light');
    expect(match.lastKeisei?.result).toBe('whiff');
    expect(match.lastKeisei?.strength).toBe('light');
    expect(match.offenseWindowUntil).toBeNull();
    expect(match.whiffLockedAt(now)).toBe(true);
    expect(match.canPokeNow(now)).toBe(false);

    // Locked just before the lock ends.
    expect(match.whiffLockedAt(now + keiseiWhiffLockMs - 1)).toBe(true);
    // Unlocked right at the end.
    expect(match.whiffLockedAt(now + keiseiWhiffLockMs)).toBe(false);
  });

  test('heavy poke has slow startup, hits mid-to-far range, and cancels hit recovery into offense', () => {
    const match = startMatch(middle);
    let now = walkUntilReady(match, 0, 'forward', () => match.distance <= heavyPokeReach - 8);
    // Out of reach for a light poke.
    expect(match.distance).toBeGreaterThan(keiseiReach);

    match.press('heavy', now);
    match.release('heavy');
    expect(match.heavyPokeStartup).not.toBeNull();
    expect(match.offenseWindowUntil).toBeNull();
    expect(match.canPokeNow(now)).toBe(false);
    expect(match.canHeavyPokeNow(now)).toBe(false);

    // Still locked before landsAt.
    now += heavyPokeStartupMs - 20;
    match.tick(now);
    expect(match.heavyPokeStartup).not.toBeNull();
    expect(match.offenseWindowUntil).toBeNull();

    // Lands at startup completion.
    now += 20;
    match.tick(now);
    expect(match.heavyPokeStartup).toBeNull();
    expect(match.lastKeisei?.strength).toBe('heavy');
    expect(['hit', 'guard']).toContain(match.lastKeisei?.result);
    expect(match.offenseWindowUntil).not.toBeNull();
    // Can cancel heavy hit follow-through straight into offense!
    expect(match.whiffLockedAt(now)).toBe(true);
    match.press('offense', now);
    expect(match.phase).toBe('cutIn');
  });

  test('heavy poke whiffs beyond heavyPokeReach with heavyPokeWhiffLockMs recovery', () => {
    const match = startMatch(middle);
    let now = walkUntilReady(match, 0, 'back', () => match.distance > heavyPokeReach);

    match.press('heavy', now);
    match.release('heavy');
    now += heavyPokeStartupMs;
    match.tick(now);
    expect(match.lastKeisei?.result).toBe('whiff');
    expect(match.lastKeisei?.strength).toBe('heavy');
    expect(match.offenseWindowUntil).toBeNull();
    expect(match.whiffLockedAt(now + heavyPokeWhiffLockMs - 1)).toBe(true);
    expect(match.whiffLockedAt(now + heavyPokeWhiffLockMs)).toBe(false);
  });

  test('a task due during heavy poke startup stays off until the poke has landed', () => {
    let held = 0;
    for (let seed = 0; seed < 40; seed++) {
      const match = new Match(sf6, { ...middle, seed }, 0);
      let now = 0;
      match.begin(now);
      const { at, windupMs } = match.upcomingTask!;
      if (windupMs > 0) continue; // the poke would be an early answer to the wind-up instead
      while (now + 100 < at) match.tick((now += 10));
      match.press('heavy', now);
      match.release('heavy');
      const { landsAt } = match.heavyPokeStartup!;
      expect(landsAt).toBeGreaterThan(at);
      while (now + 10 < landsAt) {
        match.tick((now += 10));
        expect(match.task).toBeNull();
      }
      held += 1;
    }
    expect(held).toBeGreaterThan(0);
  });

  test('jump and rush have windupMs 0, while whiff has a positive windupMs', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 80 && seen.size < 3; seed++) {
      const match = startMatch({ ...middle, seed });
      const u = match.upcomingTask!;
      seen.add(u.kind);
      if (u.kind === 'whiff') expect(u.windupMs).toBeGreaterThan(0);
      else expect(u.windupMs).toBe(0);
    }
    expect(seen.size).toBe(3);
  });
});

describe('the opening briefing', () => {
  test('waits on the first round until the player starts it', () => {
    const match = new Match(sf6, config, 0);
    match.tick(600_000);
    expect(match.phase).toBe('roundStart');
    match.begin(600_000);
    expect([match.phase, match.roundEndsAt]).toEqual(['neutral', 600_000 + timing.round]);
  });

  test('can be started with an attack button once it has been up for a moment', () => {
    const match = new Match(sf6, config, 0);
    match.press('light', 100);
    match.release('light');
    expect(match.phase).toBe('roundStart');
    match.press('light', 500);
    expect(match.phase).toBe('neutral');
  });
});

describe('intro level adjustments', () => {
  test('intro runs the same 90-second rounds as middle, but holds its results longer', () => {
    const intro = new Match(sf6, config, 0);
    let now1 = 0;
    intro.begin((now1 += 2000));

    const other = new Match(sf6, middle, 0);
    let now2 = 0;
    other.begin((now2 += 2000));

    expect(intro.roundEndsAt - now1).toBe(timing.round);
    expect(other.roundEndsAt - now2).toBe(timing.round);
    expect(intro.resultDuration()).toBe(timing.introResult);
    expect(intro.resultDuration()).toBeGreaterThan(other.resultDuration());
    expect(other.resultDuration()).toBe(timing.result);
  });

  test('seeds a fair opening scout for every slot and informs even Turn 1 decisions', () => {
    const match = new Match(sf6, config, 0);
    for (const slot of match.slots) {
      expect(match.scout[slot.id]?.option).toBe('meaty');
      // The briefing states the habit outright, so nothing else stays possible.
      expect(candidates(sf6, match.level, match.slotHistory(slot.id))).toEqual([match.scout[slot.id]!.habit]);
      expect(match.slotHistory(slot.id)).toEqual([match.scout[slot.id]]);
      expect(match.slotStatus(slot.id)).toBe('seen');
    }

    const now = untilDecide(match, 0);
    match.press('throw', now);
    match.release('throw');
    expect(match.lastDecision()?.informed).toBe(true);
  });

  test('opponent spacing and walk dir freeze while a task, wind-up, or offense window is active', () => {
    const match = startMatch({ ...middle, seed: 11 });

    // Freeze during an active non-jump task (rush & whiff).
    let now = untilTask(match, 0);
    for (const kind of ['rush', 'whiff'] as const) {
      match.task = { kind, shownAt: now, backed: false };
      const distBefore = match.distance;
      for (let i = 0; i < 8; i++) {
        now += 40;
        match.tick(now);
        expect(match.foeMoveDir).toBe(0);
      }
      expect(match.distance).toBe(distBefore);
    }

    // Freeze during an open offense window after winning a neutral exchange.
    match.task = { kind: 'rush', shownAt: now, backed: false };
    match.press('light', now);
    match.release('light');
    expect(match.offenseWindowUntil).not.toBeNull();
    const distAtOffense = match.distance;
    for (let i = 0; i < 10; i++) {
      now += 60;
      match.tick(now);
      expect(match.foeMoveDir).toBe(0);
    }
    expect(match.distance).toBe(distAtOffense);

    // Freeze during whiff wind-up.
    now = untilWindup(match, now);
    const distAtWindup = match.distance;
    now += 40;
    match.tick(now);
    expect(match.task).toBeNull();
    expect(match.upcomingTask?.kind).toBe('whiff');
    expect(match.foeMoveDir).toBe(0);
    expect(match.distance).toBe(distAtWindup);
  });

  test('the very first counter on the intro level already opens the offense window', () => {
    const match = startMatch(config);
    let now = untilTask(match, 0);
    match.task!.kind = 'rush';
    match.press('light', now);
    expect(match.lastTask?.result).toBe('hit');
    expect(match.offenseWindowUntil).not.toBeNull();
  });

  test('a poke is available at the very start of an intro round', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    match.begin((now += 2000));
    expect(match.canPokeNow(now)).toBe(true);
  });

  test('a timed-out task reports reason "late"', () => {
    const match = startMatch(config);
    let now = untilTask(match, 0);
    const kind = match.task!.kind;
    now = match.task!.shownAt + taskLimits[kind] + 10;
    match.tick(now);
    expect(match.lastTask).toEqual({ result: 'miss', at: now, kind, reason: 'late' });
  });

  test('a wrong button on a live task reports reason "wrongButton"', () => {
    const match = startMatch(config);
    let now = untilTask(match, 0);
    match.task!.kind = 'jump';
    match.press('throw', now);
    expect(match.lastTask?.result).toBe('miss');
    expect(match.lastTask?.reason).toBe('wrongButton');
  });
});

describe('neutral tasks', () => {
  const task = (kind: 'jump' | 'rush' | 'whiff') => ({ kind, shownAt: 0, backed: false });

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

describe('the upcoming task lookahead', () => {
  test('upcomingTask.kind matches the kind that actually goes live', () => {
    for (let seed = 0; seed < 20; seed++) {
      const match = startMatch({ ...config, seed });
      let now = 0;
      for (let i = 0; i < 5; i++) {
        const upcoming = match.upcomingTask;
        expect(upcoming).not.toBeNull();
        now = untilTask(match, now);
        expect(match.task!.kind).toBe(upcoming!.kind);
        clearTask(match, now);
        expect(match.phase).toBe('neutral');
      }
    }
  });

  test("the wind-up never starts before the offense window's end (not just the task itself)", () => {
    for (let seed = 0; seed < 20; seed++) {
      const match = startMatch({ ...middle, seed });
      untilOffenseWindow(match, 0);
      expect(match.upcomingTask).not.toBeNull();
      const u = match.upcomingTask!;
      expect(u.at - u.windupMs).toBeGreaterThanOrEqual(match.offenseWindowUntil!);
    }
  });

  test('pressing light or heavy during the whiff wind-up is an early miss, not a keisei or a hit', () => {
    const match = startMatch(middle);
    let now = untilWindup(match, 0);
    expect(match.task).toBeNull();
    const kind = match.upcomingTask!.kind;
    expect(kind).toBe('whiff');
    match.press('light', now);
    match.release('light');
    expect(match.lastTask).toEqual({ result: 'miss', at: now, kind, reason: 'early' });
    expect(match.offenseWindowUntil).toBeNull();
    expect(match.task).toBeNull();
  });

  test('an early press forfeits the exchange: the old task kind never goes live, and it counts once', () => {
    for (const earlyControl of ['light', 'heavy', 'throw'] as const) {
      const match = startMatch(middle);
      let now = untilWindup(match, 0);
      const forfeitedAt = match.upcomingTask!.at;
      const before = match.neutralHits + match.neutralMisses;
      match.press(earlyControl, now);
      match.release(earlyControl);
      // The forfeited task's original 'at' must never go live: a fresh one was drawn instead.
      expect(match.upcomingTask).not.toBeNull();
      expect(match.upcomingTask!.at).not.toBe(forfeitedAt);
      while (now < forfeitedAt + 50) {
        now += 5;
        match.tick(now);
        expect(match.task).toBeNull(); // never arms at the old time, since it was forfeited
      }
      // Exactly one outcome was recorded for this exchange, not one for the early press and
      // another once the (forfeited) task would otherwise have gone live.
      now = untilTask(match, now);
      clearTask(match, now);
      expect(match.neutralHits + match.neutralMisses).toBe(before + 2); // the early miss, then this one task
    }
  });

  test('canPokeNow is false during the whiff wind-up', () => {
    const match = startMatch(middle);
    let now = untilWindup(match, 0);
    expect(match.canPokeNow(now)).toBe(false);
  });
});

describe('distance-driven task selection', () => {
  test('over many autoplayed matches, every task kind still appears at least 15% of the time, and every counter opens on slot A', () => {
    const kindCounts = { jump: 0, rush: 0, whiff: 0 };
    const slotCounts: Record<string, number> = {};
    let slotTotal = 0;
    for (let seed = 0; seed < 100; seed++) {
      const match = new Match(sf6, { levelId: 'middle', rounds: 3, tempo: 'fast', seed }, 0);
      let prevTaskKind: string | null = null;
      match.begin(0);
      const step = (now: number) => {
        match.tick(now);
        if (match.phase === 'neutral' && match.task && match.task.kind !== prevTaskKind) {
          kindCounts[match.task.kind] += 1;
          prevTaskKind = match.task.kind;
        }
        if (!match.task) prevTaskKind = null;
        if (match.phase === 'neutral' && match.task) clearTask(match, now);
        if (match.phase === 'neutral' && match.offenseWindowUntil !== null && now <= match.offenseWindowUntil) {
          const slotId = match.offenseSlot!;
          slotCounts[slotId] = (slotCounts[slotId] ?? 0) + 1;
          slotTotal += 1;
          match.press('offense', now);
          match.release('offense');
        }
      };
      advanceUntil(0, step, () => match.phase === 'matchResult');
    }
    const kindTotal = kindCounts.jump + kindCounts.rush + kindCounts.whiff;
    for (const kind of ['jump', 'rush', 'whiff'] as const) {
      expect(kindCounts[kind] / kindTotal).toBeGreaterThanOrEqual(0.15);
    }
    expect(slotTotal).toBeGreaterThan(0);
    expect(slotCounts).toEqual({ A: slotTotal });
  });
});

describe('chase gauge, active shimmy confirm, and playerOffset', () => {
  test('playerOffset stays 0 when idle and shifts only on forward/back input', () => {
    const match = startMatch({ levelId: 'middle', rounds: 2, tempo: 'fast', seed: 11 });
    let now = 0;
    expect(match.playerOffset).toBe(0);
    now += 400;
    match.tick(now);
    expect(match.playerOffset).toBe(0);
    match.press('forward', now);
    now += 200;
    match.tick(now);
    expect(match.playerOffset).toBeLessThan(0);
    match.release('forward');
  });

  test('an empty chase keeps the poke blocked until its window would have closed', () => {
    const match = startMatch({ levelId: 'middle', rounds: 2, tempo: 'fast', seed: 13 });
    const now = walkUntilReady(match, 0, 'forward', () => match.distance <= keiseiReach);
    match.offenseGauge = 0;
    match.press('light', now);
    match.release('light');
    const closesAt = match.offenseWindowUntil!;
    match.press('offense', now);
    match.release('offense');
    expect(match.phase).toBe('neutral');
    expect(match.offenseWindowUntil).toBeNull();
    // Poking again before then would put the next task off forever.
    expect(match.canPokeNow(closesAt)).toBe(false);
    expect(match.canHeavyPokeNow(closesAt)).toBe(false);
  });

  test('2-bar chase gauge charges 0 for task counters (+1 refill), spends 1 for pokes, and locks on empty chase', () => {
    const match = startMatch({ levelId: 'middle', rounds: 2, tempo: 'fast', seed: 13 });
    expect(match.offenseGauge).toBe(2);

    // Spend down to 0 by chasing a light poke, which opens a paid offense window.
    let now = walkUntilReady(match, 0,'forward', () => match.distance <= keiseiReach);
    match.offenseGauge = 1;
    match.press('light', now);
    match.release('light');
    expect(match.offenseCost).toBe(1);
    match.press('offense', now);
    match.release('offense');
    expect(match.offenseGauge).toBe(0);
    expect(match.phase).toBe('cutIn');

    // Return to neutral, force paid offense window at 0 gauge -> offenseEmpty lock, no cutIn.
    now = tickUntil(match, now, () => match.phase === 'neutral');
    expect(match.offenseGauge).toBe(0);
    now = walkUntilReady(match, now, 'forward', () => match.distance <= keiseiReach);
    // Any task beaten on the way in gave a bar back.
    match.offenseGauge = 0;
    match.press('light', now);
    match.release('light');
    expect(match.offenseCost).toBe(1);
    match.drainEvents();
    match.press('offense', now);
    match.release('offense');
    expect(match.phase).toBe('neutral');
    expect(match.whiffLockedAt(now + 10)).toBe(true);
    expect(match.drainEvents().some((e) => e.type === 'offenseEmpty')).toBe(true);

    // Task counter restores +1 and opens free (cost 0) window.
    now += 700;
    match.tick(now);
    match.task = { kind: 'rush', shownAt: now, backed: false };
    match.press('light', now);
    match.release('light');
    expect(match.offenseGauge).toBe(1);
    expect(match.offenseCost).toBe(0);
    match.press('offense', now);
    match.release('offense');
    expect(match.offenseGauge).toBe(1);
    expect(match.phase).toBe('cutIn');
  });

  test('shimmy enters shimmyConfirm on techWhiff, requires heavy, and records observation even on failure', () => {
    const match = new Match(sf6, { levelId: 'middle', rounds: 2, tempo: 'fast', seed: 17 }, 0);
    const now = untilDecide(match, 0);
    const slotId = match.slot!.id;
    match.habits[slotId] = 'delayTech';
    match.press('back', now);
    match.release('back');
    expect(match.phase).toBe('shimmyConfirm');
    expect(match.shimmyPrompt?.requiredControl).toBe('heavy');

    // Wrong confirm button yields miss + shimmyFailed while still logging the canonical observation.
    match.press('throw', now + 50);
    match.release('throw');
    expect(match.phase).toBe('result');
    const dec = match.lastDecision()!;
    expect(dec.verdict).toBe('miss');
    expect(dec.shimmyFailed).toBe('wrongButton');
    expect(dec.observation).toBe('techWhiff');
    expect(match.slotHistory(slotId).some((o) => o.observation === 'techWhiff')).toBe(true);
  });

  test('shimmy confirms cleanly with heavy on techWhiff and throw on parryWhiff', () => {
    const match = new Match(sf6, { levelId: 'middle', rounds: 2, tempo: 'fast', seed: 19 }, 0);
    const now = untilDecide(match, 0);
    const slotId = match.slot!.id;
    match.habits[slotId] = 'parry';
    match.press('back', now);
    match.release('back');
    expect(match.phase).toBe('shimmyConfirm');
    expect(match.shimmyPrompt?.requiredControl).toBe('throw');
    match.press('throw', now + 60);
    match.release('throw');
    expect(match.phase).toBe('result');
    const dec = match.lastDecision()!;
    expect(dec.shimmyConfirmed).toBe(true);
    expect(dec.observation).toBe('parryWhiff');
    expect(dec.grade).toBe('big');
  });

  test('a shimmy on parry without the punish does not score ◎', () => {
    const match = new Match(sf6, { levelId: 'middle', rounds: 2, tempo: 'fast', seed: 19 }, 0);
    const now = untilDecide(match, 0);
    match.habits[match.slot!.id] = 'parry';
    match.press('back', now);
    match.release('back');
    match.press('heavy', now + 60);
    match.release('heavy');
    expect(match.lastDecision()).toMatchObject({ verdict: 'miss', grade: 'none', shimmyFailed: 'wrongButton' });
  });
});

test('the player stays planted while the chase window is open', () => {
  const match = startMatch({ levelId: 'middle', rounds: 2, tempo: 'fast', seed: 13 });
  let now = 0;
  now = walkUntilReady(match, now, 'forward', () => match.distance <= keiseiReach);
  match.press('light', now);
  match.release('light');
  expect(match.offenseWindowUntil).not.toBeNull();
  const from = match.distance;
  match.press('back', now);
  for (let i = 0; i < 100; i += 1) match.tick((now += 10));
  expect(match.moveDir).toBe(0);
  expect(match.distance).toBe(from);
});

describe('interrupting', () => {
  const start = () => {
    const match = startMatch(middle);
    let now = 0;
    const until = (done: () => boolean) => {
      const step = (at: number) => {
        now = at;
        match.tick(now);
      };
      advanceUntil(now, step, done);
    };
    const toWindup = () => {
      now = untilWindup(match, now);
    };
    /** Walks to the given distance or closer (or farther, going back), with a poke ready. */
    const readyToPoke = (reach: number, control: 'back' | 'forward') => {
      const placed = () => (control === 'forward' ? match.distance <= reach - 4 : match.distance >= reach + 4);
      now = walkUntilReady(match, now, control, placed);
    };
    return { match, until, toWindup, readyToPoke, now: () => now };
  };

  /** Walks in, lands a light poke and takes the chase, which spends one bar. */
  const paidCutIn = () => {
    const run = start();
    const { match, now } = run;
    run.readyToPoke(keiseiReach, 'forward');
    match.press('light', now());
    match.press('offense', now());
    expect(match.phase).toBe('cutIn');
    expect(match.offenseGauge).toBe(1);
    return run;
  };

  test.each(['cutIn', 'decide'] as const)('a paid chase cut short in %s gives the gauge back', (phase) => {
    for (const byHand of [false, true]) {
      const { match, until, now } = paidCutIn();
      until(() => match.phase === phase);
      match.interrupt(now(), byHand);
      expect(match.offenseGauge).toBe(2);
    }
  });

  test('a paid chase cut short on the shimmy follow-up gives the gauge back, once', () => {
    const { match, until, now } = paidCutIn();
    until(() => match.phase === 'decide');
    match.habits[match.slot!.id] = 'delayTech';
    match.press('back', now());
    expect(match.phase).toBe('shimmyConfirm');
    match.offenseGauge = 0;
    match.interrupt(now());
    match.interrupt(now());
    until(() => match.phase === 'neutral');
    match.interrupt(now(), true);
    expect(match.offenseGauge).toBe(1);
  });

  /** Wins a neutral task, takes the free chase and stops in the given phase. */
  const freeExchange = ({ match, until, now }: ReturnType<typeof start>, phase: 'cutIn' | 'decide' | 'shimmyConfirm') => {
    until(() => match.task !== null);
    clearTask(match, now());
    match.press('offense', now());
    if (phase !== 'cutIn') until(() => match.phase === 'decide');
    if (phase === 'shimmyConfirm') {
      match.habits[match.slot!.id] = 'delayTech';
      match.press('back', now());
      match.release('back');
    }
    expect(match.phase).toBe(phase);
  };

  test('the third exchange discarded automatically makes the match a reference record', () => {
    const run = start();
    const { match, now } = run;
    for (const [i, phase] of (['cutIn', 'decide', 'shimmyConfirm'] as const).entries()) {
      freeExchange(run, phase);
      match.interrupt(now());
      match.interrupt(now()); // the blur and the hidden page are one interruption
      expect(match.interruptedTooOften).toBe(i === 2);
    }
    expect(match.voided).toBe(false);
    expect(summarize(match)).toMatchObject({ neutralRate: 1, voided: false, interruptedTooOften: true, official: false });
  });

  test('automatic interruptions in neutral and pauses by hand are not counted as discarded exchanges', () => {
    const run = start();
    const { match, until, now } = run;
    for (let i = 0; i < 3; i += 1) {
      until(() => match.task !== null);
      match.interrupt(now());
      freeExchange(run, 'decide');
      match.interrupt(now(), true);
    }
    expect(match.interruptedTooOften).toBe(false);
    expect(match.voided).toBe(true);
  });

  test('a free chase cut short refunds nothing', () => {
    const { match, until, now } = start();
    until(() => match.task !== null);
    clearTask(match, now());
    match.press('offense', now());
    expect(match.phase).toBe('cutIn');
    match.offenseGauge = 1;
    match.interrupt(now());
    expect(match.offenseGauge).toBe(1);
  });

  test('pausing by hand on a shown task counts as a neutral miss, once', () => {
    const { match, until, now } = start();
    until(() => match.task !== null);
    const kind = match.task!.kind;
    match.drainEvents();
    match.interrupt(now(), true);
    match.interrupt(now(), true);
    expect(match.task).toBeNull();
    expect(match.neutralMisses).toBe(1);
    expect(match.lastTask).toEqual({ result: 'miss', at: now(), kind, reason: 'paused' });
    expect(match.drainEvents()).toEqual([{ type: 'task', result: 'miss' }]);
    expect(match.voided).toBe(false);
  });

  test('pausing by hand on a visible wind-up counts as a neutral miss, once', () => {
    const run = start();
    const { match, now } = run;
    run.toWindup();
    expect(match.task).toBeNull();
    const { kind, at } = match.upcomingTask!;
    const before = match.neutralMisses;
    match.drainEvents();
    match.interrupt(now(), true);
    match.interrupt(now(), true);
    expect(match.neutralMisses).toBe(before + 1);
    expect(match.lastTask).toEqual({ result: 'miss', at: now(), kind, reason: 'paused' });
    expect(match.drainEvents()).toEqual([{ type: 'task', result: 'miss' }]);
    expect(match.upcomingTask!.at).toBeGreaterThan(at);
    expect(match.voided).toBe(false);
  });

  test('a wound-up task held back by a heavy poke is still a miss to pause on', () => {
    // The poke has to start just before the wind-up to outlast it, so look for a seed where it does.
    for (let seed = 0; seed < 50; seed += 1) {
      const match = startMatch({ ...middle, seed });
      let now = 0;
      while (now < 60_000) {
        match.tick((now += 5));
        if (match.task) clearTask(match, now);
        const u = match.upcomingTask;
        if (!u || u.windupMs === 0 || u.windupMs >= heavyPokeStartupMs - 10) continue;
        if (now + 5 < u.at - u.windupMs || !match.canHeavyPokeNow(now)) continue;
        match.press('heavy', now);
        while (now < u.at) match.tick((now += 5));
        expect(match.task).toBeNull();
        expect(match.heavyPokeStartup).not.toBeNull();
        const before = match.neutralMisses;
        match.interrupt(now, true);
        expect(match.neutralMisses).toBe(before + 1);
        return;
      }
    }
    throw new Error('no seed held a wound-up task back');
  });

  test('pausing before anything shows, or automatically on a wind-up, costs nothing', () => {
    const early = start();
    early.match.interrupt(early.now(), true);
    expect(early.match.neutralMisses).toBe(0);
    expect(early.match.lastTask).toBeNull();

    const run = start();
    run.toWindup();
    const before = run.match.neutralMisses;
    const last = run.match.lastTask;
    run.match.drainEvents();
    run.match.interrupt(run.now());
    expect(run.match.neutralMisses).toBe(before);
    expect(run.match.lastTask).toBe(last);
    expect(run.match.drainEvents()).toEqual([]);
  });

  test('an automatic interruption on a shown task costs nothing', () => {
    const { match, until, now } = start();
    until(() => match.task !== null);
    match.drainEvents();
    match.interrupt(now());
    expect(match.task).toBeNull();
    expect(match.neutralMisses).toBe(0);
    expect(match.lastTask).toBeNull();
    expect(match.drainEvents()).toEqual([]);
  });

  /** Whether the foe's next motion is already on screen. */
  const showing = (match: Match, now: number) => {
    const u = match.upcomingTask;
    return match.task !== null || (u !== null && u.windupMs > 0 && now >= u.at - u.windupMs);
  };

  test.each([false, true])('a pause before anything shows keeps the scheduled task (by hand: %s)', (byHand) => {
    const { match, until, now } = start();
    const before = match.upcomingTask!;
    until(() => now() >= 1000);
    match.interrupt(now(), byHand);
    expect(match.upcomingTask).toMatchObject(before);
  });

  test.each([false, true])('a task about to show is put off once, by no more than the margin (by hand: %s)', (byHand) => {
    const { match, until, now } = start();
    const { kind, at, windupMs } = match.upcomingTask!;
    const showsAt = at - windupMs;
    until(() => now() >= showsAt - 50);
    const pausedAt = now();
    match.interrupt(pausedAt, byHand);
    expect(match.upcomingTask).toMatchObject({ kind, windupMs });
    expect(match.upcomingTask!.at - windupMs).toBeCloseTo(pausedAt + timing.resumeMargin);
    const eased = match.upcomingTask!.at;
    until(() => now() >= pausedAt + timing.resumeMargin - 100);
    match.interrupt(now(), byHand);
    expect(match.upcomingTask!.at).toBe(eased);
    until(() => match.task !== null);
    expect(match.task!.kind).toBe(kind);
  });

  test.each([50, 300, 2000])('pausing by hand every %ims cannot keep the tasks away', (every) => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const shown = (pausing: boolean) => {
        const match = new Match(sf6, { ...middle, seed }, 0);
        match.begin(0);
        let count = 0;
        let task: unknown = null;
        for (let now = 10; match.phase === 'neutral'; now += 10) {
          match.tick(now);
          if (match.task && match.task !== task) count += 1;
          task = match.task;
          if (pausing && now % every === 0 && !showing(match, now)) match.interrupt(now, true);
        }
        return count;
      };
      expect(shown(false)).toBeGreaterThan(8);
      expect(shown(true)).toBeGreaterThanOrEqual(shown(false) * 0.7);
    }
  });

  test.each([false, true])('a pause does not cut the recovery from a whiff short (by hand: %s)', (byHand) => {
    const run = start();
    const { match, now } = run;
    run.readyToPoke(keiseiReach, 'back');
    match.press('light', now());
    const endsAt = match.whiffLockEndsAt;
    expect(endsAt).toBeGreaterThan(now());
    match.interrupt(now(), byHand);
    expect(match.whiffLockEndsAt).toBe(endsAt);
    expect(match.whiffLockDuration).toBeGreaterThan(0);
  });

  test('a recovery is put off along with the task that was about to punish it', () => {
    const run = start();
    const { match, until, now } = run;
    match.press('back', now());
    until(() => {
      if (match.task) clearTask(match, now());
      match.offenseWindowUntil = null;
      const u = match.upcomingTask;
      return match.distance > keiseiReach && match.canPokeNow(now()) && u !== null && u.at - u.windupMs - now() < 200;
    });
    match.press('light', now());
    const gap = match.upcomingTask!.at - match.whiffLockEndsAt;
    match.interrupt(now(), true);
    expect(match.upcomingTask!.at - match.whiffLockEndsAt).toBeCloseTo(gap);
  });

  test.each([false, true])('a heavy poke in progress still lands after a pause (by hand: %s)', (byHand) => {
    const run = start();
    const { match, until, now } = run;
    run.readyToPoke(heavyPokeReach, 'back');
    match.press('heavy', now());
    const startup = match.heavyPokeStartup!;
    until(() => now() >= startup.startedAt + 100);
    match.interrupt(now(), byHand);
    expect(match.heavyPokeStartup).toEqual(startup);
    until(() => match.heavyPokeStartup === null);
    expect(match.lastKeisei).toMatchObject({ result: 'whiff', strength: 'heavy' });
    expect(match.whiffLockedAt(now())).toBe(true);
  });

  test('a chase window dropped by a pause does not free the next poke early', () => {
    const run = start();
    const { match, until, now } = run;
    run.readyToPoke(keiseiReach, 'forward');
    match.press('light', now());
    match.release('light');
    const closesAt = match.offenseWindowUntil!;
    match.interrupt(now(), true);
    expect(match.offenseWindowUntil).toBeNull();
    until(() => {
      expect(match.canPokeNow(now()) || match.canHeavyPokeNow(now())).toBe(false);
      return now() >= closesAt - 10;
    });
  });

  test('poking and pausing in turn cannot keep the tasks away', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const match = new Match(sf6, { ...middle, seed }, 0);
      match.begin(0);
      match.press('forward', 0);
      let count = 0;
      let task: unknown = null;
      for (let now = 10; match.phase === 'neutral'; now += 10) {
        match.tick(now);
        if (match.task && match.task !== task) count += 1;
        task = match.task;
        const button = match.canPokeNow(now) ? 'light' : match.canHeavyPokeNow(now) ? 'heavy' : null;
        if (button && match.distance <= keiseiReach) {
          match.press(button, now);
          match.release(button);
        }
        if (match.offenseWindowUntil !== null) {
          match.interrupt(now, true);
          match.press('forward', now);
        }
      }
      expect(count).toBeGreaterThan(6);
    }
  });
});

describe('a heavy poke starting up', () => {
  test.each([1, 2, 3, 11, 42])('holds the distance until it lands (seed %i)', (seed) => {
    const match = startMatch({ ...middle, seed });
    let now = tickUntil(match, 0, (at) => match.canHeavyPokeNow(at));
    const before = match.distance;
    match.press('heavy', now);
    const { landsAt } = match.heavyPokeStartup!;
    while (now + 10 <= landsAt) {
      match.tick((now += 10));
      expect(match.distance).toBe(before);
      expect(match.foeMoveDir).toBe(0);
    }
    expect(match.heavyPokeStartup).toBeNull();
  });
});
