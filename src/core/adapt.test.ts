import { describe, expect, test } from 'vitest';
import { sf6 } from '../packs/sf6';
import { judge, readRate, remember, type Observed, type Verdict } from './judge';
import { Match } from './match';
import { dealHabits, mulberry32, pickSlot, slotsFor } from './scheduler';
import { autoplayStep } from './testSupport';

const intro = sf6.levels[0]!;
const thrown: Observed = { option: 'throw', observation: 'thrown' };

describe('repetition', () => {
  test('a cover that narrows nothing is safe once, then monotonous', () => {
    expect(judge(sf6, intro, [thrown], 'guard', 'throw')).toBe('safe');
    expect(judge(sf6, intro, [thrown, thrown], 'guard', 'throw')).toBe('repeat');
  });

  test('shimmy against a tech baited by repeated throws is a read', () => {
    expect(judge(sf6, intro, [thrown, thrown], 'delayTech', 'shimmy')).toBe('read');
    expect(judge(sf6, intro, [thrown], 'delayTech', 'shimmy')).toBe('lucky');
  });

  test('a reaction nothing explains replaces what was known', () => {
    const teched: Observed = { option: 'throw', observation: 'teched' };
    expect(remember(sf6, intro, [thrown, thrown], teched)).toEqual([teched]);
  });

  test.each(sf6.levels)('$id: throwing every time stays at 55% or below', (level) => {
    const rng = mulberry32(11);
    const decisions: { verdict: Verdict; informed: boolean }[] = [];
    for (let game = 0; game < 1000; game++) {
      const slots = slotsFor(sf6, 3);
      const habits = dealHabits(sf6, level, slots, rng);
      const histories: Record<string, Observed[]> = {};
      const shown: string[] = [];
      for (let i = 0; i < 15; i++) {
        const slot = pickSlot(slots, shown, rng);
        shown.push(slot.id);
        const history = histories[slot.id] ?? [];
        const habit = habits[slot.id]!;
        decisions.push({ verdict: judge(sf6, level, history, habit, 'throw'), informed: history.length > 0 });
        const { observation } = sf6.matrix[habit]!.throw;
        histories[slot.id] = remember(sf6, level, history, { option: 'throw', observation });
      }
    }
    expect(readRate(decisions)).toBeLessThanOrEqual(0.55);
  });
});

/** Plays a whole match always throwing, and reports which slots changed habit. */
function throwAll(seed: number) {
  const match = new Match(sf6, { levelId: 'intro', rounds: 3, tempo: 'fast', seed }, 0);
  const initial = { ...match.habits };
  let now = 0;
  while (match.phase !== 'matchResult') {
    now += 10;
    autoplayStep(match, now);
    if (match.phase === 'decide') {
      match.press('throw', now);
      match.release('throw');
    }
    if (now > 1_000_000) throw new Error('match stalled');
  }
  return Object.keys(initial)
    .filter((slot) => initial[slot] !== match.habits[slot])
    .map((slot) => [initial[slot], match.habits[slot]]);
}

test('throwing again and again makes guarding and mashing opponents tech', () => {
  const changes = Array.from({ length: 30 }, (_, seed) => throwAll(seed)).flat();
  expect(changes.length).toBeGreaterThan(0);
  for (const [from, to] of changes) {
    expect(['guard', 'mash', 'fuzzyMash']).toContain(from);
    expect(to).toBe('delayTech');
  }
});

test('shimmying a reversal on middle/advanced causes the opponent to adapt away from reversal', () => {
  const switched = new Set<string>();
  for (let seed = 0; seed < 30; seed++) {
    const match = new Match(sf6, { levelId: 'advanced', rounds: 2, tempo: 'fast', seed }, 0);
    let now = 0;
    while (match.phase !== 'decide') {
      now += 10;
      autoplayStep(match, now);
      if (now > 1_000_000) throw new Error('match stalled');
    }
    const slotId = match.slot!.id;
    match.habits[slotId] = 'reversal';
    match.press('back', now);
    match.release('back');
    if (match.shimmyPrompt) {
      const req = match.shimmyPrompt.requiredControl;
      match.press(req, now);
      match.release(req);
    }
    if (match.habits[slotId] !== 'reversal') {
      switched.add(match.habits[slotId]!);
    }
  }
  expect(switched.size).toBeGreaterThan(0);
  for (const target of switched) {
    expect(['guard', 'mash']).toContain(target);
  }
});

test('only a pause by hand during a choice voids the match', () => {
  const match = new Match(sf6, { levelId: 'intro', rounds: 1, tempo: 'fast', seed: 1 }, 0);
  let now = 0;
  const toDecide = () => {
    while (match.phase !== 'decide') {
      autoplayStep(match, (now += 10));
      if (now > 1_000_000) throw new Error('match stalled');
    }
  };
  toDecide();
  match.interrupt(now);
  expect(match.voided).toBe(false);
  toDecide();
  match.interrupt(now, true);
  expect(match.voided).toBe(true);
});
