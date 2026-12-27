import { describe, expect, test } from 'vitest';
import { sf6 } from '../packs/sf6';
import { Match, timing, type MatchConfig } from './match';
import { tempoRanges } from './scheduler';
import { autoplayStep } from './testSupport';
import type { Grade, OptionId } from './types';

const config: MatchConfig = { levelId: 'intro', rounds: 2, tempo: 'fast', seed: 5 };

function start(overrides: Partial<MatchConfig> = {}) {
  const match = new Match(sf6, { ...config, ...overrides }, 0);
  let now = 0;
  const until = (done: () => boolean) => {
    while (!done()) {
      now += 10;
      autoplayStep(match, now);
      if (now > 1_000_000) throw new Error('match stalled');
    }
    return now;
  };
  const choose = (control: 'light' | 'throw' | 'back') => {
    until(() => match.phase === 'decide');
    match.press(control, now);
    match.release(control);
    if (match.phase === 'shimmyConfirm' && match.shimmyPrompt) {
      const req = match.shimmyPrompt.requiredControl;
      match.press(req, now);
      match.release(req);
    }
    return match.lastDecision()!;
  };
  const everyHabit = (habit: string) => {
    for (const slot of match.slots) match.habits[slot.id] = habit;
  };
  return { match, until, choose, everyHabit, now: () => now };
}

describe('learning across a match', () => {
  test('what was seen in a slot justifies the next choice there', () => {
    const { choose, everyHabit } = start();
    everyHabit('delayTech');
    const seenSlots = new Set<string>();
    // All task counters route to A (no keisei pokes), so the first A encounter gathers evidence
    // and the next A encounter reads it with shimmy.
    for (let i = 0; i < 30; i++) {
      const first = seenSlots.size < 1;
      const decision = choose(first ? 'throw' : 'back');
      if (!seenSlots.has(decision.slotId)) seenSlots.add(decision.slotId);
      else if (decision.option === 'shimmy') {
        expect(decision.verdict).toBe('read');
        return;
      }
    }
    throw new Error('no slot came back');
  });

  test('observations carry over into the next round', () => {
    const { match, until, choose, everyHabit } = start();
    everyHabit('delayTech');
    const first = choose('throw');
    until(() => match.round === 2);
    let decision = choose('back');
    while (decision.slotId !== first.slotId) decision = choose('back');
    expect(decision.round).toBe(2);
    expect(decision.informed).toBe(true);
  });
});

describe('round end and pause', () => {
  test('an interrupt running past the round is still resolved', () => {
    const { match, until, now } = start();
    until(() => match.phase === 'decide');
    match.roundEndsAt = now() + 100;
    until(() => match.phase === 'roundBreak');
    expect(match.decisions.at(-1)?.round).toBe(1);
    expect(match.decisions.length).toBeGreaterThan(0);
  });

  test('a paused interrupt leaves nothing seen behind', () => {
    const { match, until, choose, now } = start({ rounds: 1 });
    until(() => match.phase === 'decide');
    const interruptedSlot = match.slot!.id;
    match.interrupt(now());
    expect(match.slotHistory(interruptedSlot)).toEqual([match.scout[interruptedSlot]]);
    const decision = choose('throw');
    expect(decision.informed).toBe(true);
    expect(decision.appearance).toBe(1);
    expect(decision.sinceLastMs).toBeNull();
  });

  test('down held from before a phase change does not count', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    match.press('down', now);
    match.begin(now);
    while (match.task === null) match.tick((now += 10));
    match.task!.kind = 'jump';
    match.press('heavy', now);
    expect(match.lastTask?.result).toBe('miss');
  });

  test('holding back through the punish counts', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    match.begin(now);
    while (match.task === null) match.tick((now += 10));
    match.press('back', now);
    match.task = { ...match.task!, kind: 'whiff', backed: false };
    match.press('heavy', now);
    expect(match.lastTask?.result).toBe('hit');
  });
});

describe('agreed numbers', () => {
  test('timing matches the plan', () => {
    expect([timing.round, timing.cutIn, timing.afterTask, timing.decide, timing.delayedFrom]).toEqual([
      90_000, 760, 700, 1800, 900,
    ]);
    expect(tempoRanges).toEqual({ slow: [3000, 15000], fast: [2000, 7000] });
  });

  test('matrix and likelihoods match the plan', () => {
    const marks: Record<Grade, string> = { big: '◎', gain: '○', none: '△', loss: '×' };
    const order: OptionId[] = ['meaty', 'delayed', 'throw', 'shimmy'];
    const rows = Object.fromEntries(
      sf6.habits.map((h) => [h.id, order.map((o) => marks[sf6.matrix[h.id]![o].grade]).join('')]),
    );
    expect(rows).toEqual({
      guard: '△△○△',
      delayTech: '△◎△◎',
      mash: '◎×○×',
      fuzzyMash: '△◎○△',
      reversal: '×××◎',
      fastJump: '○△×△',
      fuzzyJump: '△○×△',
      parry: '×△◎◎',
    });
    expect(sf6.levels[0]!.habitWeights).toEqual({ guard: 28, delayTech: 28, mash: 29, reversal: 15 });
  });
});
