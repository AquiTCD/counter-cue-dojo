import { describe, expect, it } from 'vitest';
import { sf6 } from '../packs/sf6';
import { Drill, drillPresets, drillTiming } from './drill';
import { bestOptions } from './judge';
import type { Control } from '../input/gate';

function controlForBest(drill: Drill): Control {
  const best = bestOptions(sf6, drill.level, drill.habitId)[0]!;
  if (best === 'meaty') return 'light';
  if (best === 'delayed') return 'heavy';
  if (best === 'throw') return 'throw';
  return 'back';
}

describe('Drill (reflex mode)', () => {
  it('tracks reaction speed, streak, and finishes after targetReps non-retry successes', () => {
    const drill = new Drill(sf6, 'intro', 'reflex', 42, 0, 5);
    let now = 0;
    while (drill.phase !== 'done') {
      if (drill.phase === 'prompt') {
        now += 320;
        drill.press(controlForBest(drill), now);
        drill.release(controlForBest(drill));
      } else if (drill.phase === 'shimmyConfirm' && drill.shimmyPrompt) {
        now += 150;
        const req = drill.shimmyPrompt.requiredControl;
        drill.press(req, now);
        drill.release(req);
      } else {
        now += drill.resultDurationMs() + 10;
        drill.tick(now);
      }
    }

    const summary = drill.summarize();
    expect(summary.totalAttempts).toBe(5);
    expect(summary.correctCount).toBe(5);
    expect(summary.accuracy).toBe(1);
    expect(summary.bestStreak).toBe(5);
    expect(summary.avgMs).toBeGreaterThanOrEqual(300);
  });

  it('queues an immediate retry on miss without incrementing completed', () => {
    const drill = new Drill(sf6, 'intro', 'reflex', 7, 0, 3);
    let now = 0;
    // Force a timeout miss on the first habit.
    const missedHabit = drill.habitId;
    now += drill.promptLimitMs() + 10;
    drill.tick(now);

    expect(drill.phase).toBe('result');
    expect(drill.lastRecord()?.correct).toBe(false);
    expect(drill.lastRecord()?.verdict).toBe('timeout');
    expect(drill.completed).toBe(0);
    expect(drill.streak).toBe(0);

    // Advance into retry prompt — must repeat the exact missed habit.
    now += drill.resultDurationMs() + 10;
    drill.tick(now);
    expect(drill.phase).toBe('prompt');
    expect(drill.isRetry).toBe(true);
    expect(drill.habitId).toBe(missedHabit);

    // Passing the retry clears retry flag, does not count as a fresh rep.
    now += 280;
    const ctrl = controlForBest(drill);
    drill.press(ctrl, now);
    drill.release(ctrl);
    if (drill.phase === 'shimmyConfirm' && drill.shimmyPrompt) {
      const req = drill.shimmyPrompt.requiredControl;
      now += 120;
      drill.press(req, now);
      drill.release(req);
    }
    expect(drill.lastRecord()?.correct).toBe(true);
    expect(drill.lastRecord()?.isRetry).toBe(true);
    expect(drill.completed).toBe(0);
  });

  it('supports shimmyConfirm success and failure, and delayed strike on middle', () => {
    const drill = new Drill(sf6, 'middle', 'reflex', 11, 0, 4);
    let now = 0;

    // 1) Force reversal + shimmyConfirm success
    drill.habitId = 'reversal';
    now += 260;
    drill.press('back', now);
    drill.release('back');
    expect(drill.phase).toBe('shimmyConfirm');
    expect(drill.shimmyPrompt?.requiredControl).toBe('heavy');
    now += 140;
    drill.press('heavy', now);
    drill.release('heavy');
    expect(drill.lastRecord()?.correct).toBe(true);
    expect(drill.lastRecord()?.shimmyConfirmed).toBe(true);

    // Advance
    now += drill.resultDurationMs() + 10;
    drill.tick(now);

    // 2) Force delayTech + shimmyConfirm wrong button fail
    drill.habitId = 'delayTech';
    now += 260;
    drill.press('back', now);
    drill.release('back');
    expect(drill.phase).toBe('shimmyConfirm');
    now += 140;
    drill.press('throw', now);
    drill.release('throw');
    expect(drill.lastRecord()?.correct).toBe(false);
    expect(drill.lastRecord()?.shimmyFailed).toBe('wrongButton');

    // Advance (retry delayTech)
    now += drill.resultDurationMs() + 10;
    drill.tick(now);

    // 3) Dedicated heavy button submits delayed immediately on middle; late light stays meaty!
    expect(drill.habitId).toBe('delayTech');
    now += 250;
    drill.press('heavy', now);
    drill.release('heavy');
    expect(drill.lastRecord()?.option).toBe('delayed');
    expect(drill.lastRecord()?.correct).toBe(true);

    // Advance into next prompt and verify pressing light past 1200ms NEVER morphs into delayed.
    now += drill.resultDurationMs() + 10;
    drill.tick(now);
    now += 1200;
    drill.press('light', now);
    drill.release('light');
    expect(drill.lastRecord()?.option).toBe('meaty');

    // Verify heavy is ignored on intro.
    const introDrill = new Drill(sf6, 'intro', 'reflex', 5, 0, 3);
    introDrill.press('heavy', 250);
    expect(introDrill.phase).toBe('prompt');
    expect(introDrill.records).toHaveLength(0);
  });
});

describe('Drill (memory mode)', () => {
  it('seeds scout observations, cycles slots, and sorts habitStats weakest-first', () => {
    const drill = new Drill(sf6, 'middle', 'memory', 99, 0, 4);
    expect(drill.phase).toBe('scout');
    expect(drill.slotHistory('A')).toHaveLength(1);
    expect(drill.slotHistory('B')).toHaveLength(1);

    drill.tick(600_000);
    expect(drill.phase).toBe('scout'); // waits for the player
    let now = 600_000;
    drill.begin(now);
    expect(drill.phase).toBe('prompt');

    let step = 0;
    while (drill.phase !== 'done') {
      if (drill.phase === 'prompt') {
        now += 350;
        // Alternate options so we exercise adaptation and mixed accuracy.
        const ctrl: Control = step % 2 === 0 ? 'throw' : 'light';
        drill.press(ctrl, now);
        drill.release(ctrl);
        step += 1;
      } else if (drill.phase === 'shimmyConfirm' && drill.shimmyPrompt) {
        now += 150;
        const req = drill.shimmyPrompt.requiredControl;
        drill.press(req, now);
        drill.release(req);
      } else {
        now += drill.resultDurationMs() + 10;
        drill.tick(now);
      }
    }

    const summary = drill.summarize();
    expect(summary.totalAttempts).toBe(4);
    expect(summary.targetReps).toBe(4);
    for (let i = 1; i < summary.habitStats.length; i += 1) {
      const prev = summary.habitStats[i - 1]!;
      const cur = summary.habitStats[i]!;
      expect(prev.accuracy).toBeLessThanOrEqual(cur.accuracy);
    }
  });

  it('filters dealt habits to custom habitIds and auto-enables delayed when advanced habits are selected', () => {
    const custom = ['parry', 'fastJump'] as const;
    const drill = new Drill(sf6, 'intro', 'reflex', 77, 0, 6, custom);
    expect(drill.level.optionIds).toContain('delayed');
    expect(Object.keys(drill.level.habitWeights).sort()).toEqual(['fastJump', 'parry']);
    const seen = new Set<string>();
    for (let i = 0; i < 12; i += 1) {
      seen.add(drill.habitId);
      drill.press('light', i * 3000 + 200);
      drill.release('light');
      drill.tick(i * 3000 + 2500);
    }
    for (const h of seen) expect(custom).toContain(h);

    const basic = new Drill(sf6, 'expert', 'reflex', 12, 0, 4, drillPresets.basic.habitIds);
    expect(basic.level.optionIds).toEqual(['meaty', 'throw', 'shimmy']);
    expect(Object.keys(basic.level.habitWeights).sort()).toEqual([...drillPresets.basic.habitIds].sort());
  });
});

describe('Drill (shimmy against parry)', () => {
  const run = (confirm: Control) => {
    const drill = new Drill(sf6, 'middle', 'reflex', 1, 0, 4, ['parry']);
    drill.press('back', 300);
    drill.release('back');
    drill.press(confirm, 400);
    drill.release(confirm);
    return drill.lastRecord();
  };

  it('is a correct ◎ only when the whiffed parry is punished', () => {
    expect(run('throw')).toMatchObject({ correct: true, grade: 'big' });
    expect(run('heavy')).toMatchObject({ correct: false, grade: 'loss', shimmyFailed: 'wrongButton' });
  });
});

describe('Drill (interrupted by a pause)', () => {
  const answer = (drill: Drill, control: Control, now: number) => {
    drill.press(control, now);
    drill.release(control);
  };
  /** Resumes and waits out the ready beat; returns when the prompt was dealt. */
  const resume = (drill: Drill, now: number) => {
    drill.resume(now);
    if (drill.phase === 'ready') drill.tick((now += drillTiming.ready));
    return now;
  };

  it('deals again with the full time, and records nothing for the paused one', () => {
    for (let seed = 0; seed < 30; seed += 1) {
      const drill = new Drill(sf6, 'intro', 'reflex', seed, 0, 5);
      drill.tick(1000);
      drill.interrupt();
      resume(drill, 1000);
      expect(drill.phase).toBe('prompt');
      expect(drill.phaseStartedAt).toBe(1000 + drillTiming.ready);
      expect(drill.records).toHaveLength(0);
      expect(drill.completed).toBe(0);
    }
  });

  it('frees a control whose release never arrived', () => {
    const drill = new Drill(sf6, 'intro', 'reflex', 42, 0, 5, ['mash', 'guard']);
    drill.press('light', 300);
    const next = 300 + drill.resultDurationMs();
    drill.tick(next);
    drill.press('light', next + 400); // still held from the last answer, so it is not a new press
    expect(drill.records).toHaveLength(1);

    drill.interrupt();
    const dealtAt = resume(drill, next + 400);
    drill.press('light', dealtAt + 500);
    expect(drill.records).toHaveLength(2);
    expect(drill.lastRecord()?.reactionMs).toBe(500);
  });

  it('drops a shimmy follow-up with its exchange', () => {
    const drill = new Drill(sf6, 'middle', 'reflex', 1, 0, 4);
    drill.habitId = 'delayTech';
    answer(drill, 'back', 300);
    expect(drill.phase).toBe('shimmyConfirm');
    drill.interrupt();
    resume(drill, 400);
    expect(drill.phase).toBe('prompt');
    expect(drill.shimmyPrompt).toBeNull();
    expect(drill.records).toHaveLength(0);
  });

  it('drops a paused retry for a fresh repetition that counts', () => {
    const drill = new Drill(sf6, 'intro', 'reflex', 7, 0, 3);
    let now = drill.promptLimitMs();
    drill.tick(now);
    drill.tick((now += drill.resultDurationMs()));
    expect(drill.isRetry).toBe(true);
    drill.interrupt();
    resume(drill, now);
    expect(drill.isRetry).toBe(false);
  });

  it.each(['reflex', 'memory'] as const)('gives a ready beat before the %s prompt is dealt', (mode) => {
    const drill = new Drill(sf6, 'middle', mode, 3, 0, 5);
    drill.begin(0);
    drill.interrupt();
    drill.resume(1000);
    expect(drill.phase).toBe('ready');
    answer(drill, 'light', 1300);
    drill.press('throw', 1000 + drillTiming.ready - 10); // held into the prompt
    drill.tick(1000 + drillTiming.ready - 1);
    expect(drill.phase).toBe('ready');
    const dealtAt = 1000 + drillTiming.ready;
    drill.tick(dealtAt);
    expect(drill.phase).toBe('prompt');
    expect(drill.phaseStartedAt).toBe(dealtAt);
    drill.press('throw', dealtAt + 10);
    expect(drill.records).toHaveLength(0);
    drill.tick(dealtAt + drill.promptLimitMs() - 1);
    expect(drill.phase).toBe('prompt');
    drill.tick(dealtAt + drill.promptLimitMs());
    expect(drill.lastRecord()?.verdict).toBe('timeout');
  });

  it('starts the ready beat over when paused again in it', () => {
    const drill = new Drill(sf6, 'middle', 'memory', 3, 0, 5);
    drill.begin(0);
    for (const at of [1000, 1500, 2000]) {
      drill.interrupt();
      drill.resume(at);
      drill.tick(at + drillTiming.ready - 1);
      expect(drill.phase).toBe('ready');
      expect(drill.phaseStartedAt).toBe(at);
    }
    drill.tick(2000 + drillTiming.ready);
    expect(drill.phase).toBe('prompt');
  });

  it('may ask about any habit again, the paused one included', () => {
    for (const habits of [['mash', 'guard'], ['guard', 'delayTech', 'mash']]) {
      const seen = new Set<string>();
      let same = 0;
      for (let seed = 0; seed < 200; seed += 1) {
        const drill = new Drill(sf6, 'intro', 'reflex', seed, 0, 5, habits);
        const paused = drill.habitId;
        drill.interrupt();
        resume(drill, 500);
        seen.add(drill.habitId);
        if (drill.habitId === paused) same += 1;
      }
      expect(seen.size).toBe(habits.length);
      expect(same).toBeGreaterThan(30);
    }
  });

  it('may ask about either slot after a pause, whatever came before', () => {
    const tally = new Map<string, { same: number; total: number }>();
    for (let seed = 0; seed < 400; seed += 1) {
      const drill = new Drill(sf6, 'middle', 'memory', seed, 0, 20);
      drill.begin(0);
      let now = 0;
      const asked = [drill.slot.id];
      for (let i = 0; i < 3; i += 1) {
        answer(drill, 'light', (now += 300));
        drill.tick((now += drill.resultDurationMs()));
        asked.push(drill.slot.id);
      }
      drill.interrupt();
      resume(drill, now);
      const key = asked.slice(-3).join('');
      const t = tally.get(key) ?? { same: 0, total: 0 };
      t.total += 1;
      if (drill.slot.id === asked.at(-1)) t.same += 1;
      tally.set(key, t);
    }
    expect(tally.size).toBe(6); // every run of three but the two that repeat one slot
    for (const { same, total } of tally.values()) {
      expect(same / total).toBeGreaterThan(0.25);
      expect(same / total).toBeLessThan(0.75);
    }
  });

  it('leaves what was seen alone in memory mode', () => {
    for (let seed = 0; seed < 30; seed += 1) {
      const drill = new Drill(sf6, 'middle', 'memory', seed, 0, 20);
      drill.begin(0);
      let now = 0;
      while (drill.phase !== 'done') {
        const paused = drill.slot.id;
        const history = drill.slotHistory(paused);
        const count = drill.records.length;
        drill.interrupt();
        now = resume(drill, now);
        expect(drill.slotHistory(paused)).toBe(history);
        expect(drill.records).toHaveLength(count);
        answer(drill, 'light', (now += 300));
        drill.tick((now += drill.resultDurationMs()));
      }
      const summary = drill.summarize();
      expect(summary.totalAttempts).toBe(20);
      expect(summary.habitStats.reduce((sum, h) => sum + h.attempts, 0)).toBe(20);
    }
  });

  it('leaves the briefing, a shown result and the summary alone', () => {
    const memory = new Drill(sf6, 'middle', 'memory', 1, 0, 1);
    memory.interrupt();
    memory.resume(500);
    expect(memory.phase).toBe('scout');
    memory.begin(500);
    answer(memory, 'light', 800);
    memory.interrupt();
    memory.resume(900);
    expect(memory.phase).toBe('result');
    expect(memory.phaseStartedAt).toBe(800);
    memory.tick(800 + memory.resultDurationMs());
    memory.resume(9000);
    expect(memory.phase).toBe('done');
  });
});
