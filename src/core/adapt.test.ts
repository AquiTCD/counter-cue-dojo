import { describe, expect, test } from 'vitest';
import { sf6 } from '../packs/sf6';
import { Drill } from './drill';
import { adaptedHabit, cellOf, judge, punishes, readRate, remember, streak, switchChance, type Observed, type Verdict } from './judge';
import { Match } from './match';
import { dealHabits, mulberry32, pickSlot, slotsFor } from './scheduler';
import { advanceUntil, autoplayStep, untilDecide } from './testSupport';
import type { OptionId } from './types';

const intro = sf6.levels[0]!;
const thrown: Observed = { option: 'throw', observation: 'thrown' };

describe('repetition', () => {
  test('a cover that narrows nothing is safe once, then monotonous', () => {
    expect(judge(sf6, intro, [thrown], 'guard', 'throw')).toBe('safe');
    expect(judge(sf6, intro, [thrown, thrown], 'guard', 'throw')).toBe('repeat');
  });

  test('shimmy against a tech baited by throws is foreseen, after one as after two', () => {
    expect(judge(sf6, intro, [thrown, thrown], 'delayTech', 'shimmy')).toBe('foresee');
    expect(judge(sf6, intro, [thrown], 'delayTech', 'shimmy')).toBe('foresee');
  });

  test('a reaction the switch explains adds to what was known, and one nothing explains replaces it', () => {
    const teched: Observed = { option: 'throw', observation: 'teched' };
    expect(remember(sf6, intro, [thrown, thrown], teched)).toEqual([thrown, thrown, teched]);
    // Being thrown never leads to a reversal.
    const reversal: Observed = { option: 'throw', observation: 'reversal' };
    expect(remember(sf6, intro, [thrown, thrown], reversal)).toEqual([reversal]);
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
  const step = (now: number) => {
    autoplayStep(match, now);
    if (match.phase === 'decide') {
      match.press('throw', now);
      match.release('throw');
    }
  };
  advanceUntil(0, step, () => match.phase === 'matchResult');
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

test('shimmying a reversal on advanced can make the opponent adapt away from reversal', () => {
  const switched = new Set<string>();
  for (let seed = 0; seed < 30; seed++) {
    const match = new Match(sf6, { levelId: 'advanced', rounds: 2, tempo: 'fast', seed }, 0);
    const now = untilDecide(match, 0);
    const slotId = match.slot!.id;
    match.habits[slotId] = 'reversal';
    match.press('back', now);
    match.release('back');
    expect(match.phase).toBe('shimmyConfirm');
    match.press(match.shimmyPrompt!.requiredControl, now);
    if (match.habits[slotId] !== 'reversal') {
      switched.add(match.habits[slotId]!);
    }
  }
  expect(switched.size).toBeGreaterThan(0);
  for (const target of switched) {
    expect(['guard', 'fastJump']).toContain(target);
  }
});

describe('scouting is not the player attacking', () => {
  const middle = sf6.levels.find((l) => l.id === 'middle')!;
  const scouted: Observed = { option: 'meaty', observation: 'counterHit', scouted: true };
  const own: Observed = { option: 'meaty', observation: 'counterHit' };
  /** Between the chance after one success (0.35) and after two (0.7). */
  const roll = () => 0.5;

  test("the first own choice after a scout adapts at the first-time chance", () => {
    expect(adaptedHabit(sf6, middle, 'mash', [scouted, own], roll)).toBe('mash');
    expect(adaptedHabit(sf6, middle, 'mash', [scouted, own, own], roll)).not.toBe('mash');
  });

  test('a scout does not count toward a repetition streak', () => {
    expect(streak([scouted, own], 'meaty')).toBe(1);
  });

  test('a new reaction to the same option starts the streak over, even when it won again', () => {
    const parry: Observed = { option: 'throw', observation: 'parryThrown' };
    expect(streak([parry, parry], 'throw')).toBe(2);
    expect(streak([parry, parry, thrown], 'throw')).toBe(1);
  });

  test.each(sf6.levels)('$id: match scouting is marked', (level) => {
    const match = new Match(sf6, { levelId: level.id, rounds: 1, tempo: 'fast', seed: 1 }, 0);
    expect(Object.values(match.scout).every((seen) => seen.scouted)).toBe(true);
  });
});

describe('an opponent remembers every punish of the habit it holds', () => {
  const middle = sf6.levels.find((l) => l.id === 'middle')!;
  const seen = (habit: string, option: OptionId): Observed => ({ option, observation: cellOf(sf6, habit, option).observation });
  const punish = seen('reversal', 'shimmy');
  const lost = seen('reversal', 'throw');
  const chance = (habit: string, history: Observed[]) => switchChance(sf6, middle, habit, history);

  test('a choice that lost in between does not make it forget', () => {
    expect(chance('reversal', [punish])).toBeCloseTo(0.35);
    expect(chance('reversal', [punish, punish])).toBeCloseTo(0.7);
    expect(chance('reversal', [punish, lost, punish])).toBeCloseTo(0.7);
    expect(chance('reversal', [punish, lost, seen('reversal', 'meaty'), lost, punish])).toBeCloseTo(0.7);
    expect(chance('reversal', [punish, lost, punish, lost, punish])).toBe(0.95);
  });

  test('any option that punishes the habit counts', () => {
    expect(chance('parry', [seen('parry', 'throw'), seen('parry', 'shimmy')])).toBeCloseTo(0.7);
  });

  test('failed punishes and scouting do not count', () => {
    expect(chance('reversal', [{ ...punish, unpunished: true }, lost, punish])).toBeCloseTo(0.35);
    expect(chance('mash', [{ ...seen('mash', 'meaty'), scouted: true }, seen('mash', 'meaty')])).toBeCloseTo(0.35);
  });

  test('once it has switched the count starts over, even back at the same habit', () => {
    const teched = [seen('guard', 'throw'), seen('guard', 'meaty'), seen('guard', 'throw'), seen('delayTech', 'shimmy')];
    expect(chance('delayTech', teched)).toBeCloseTo(0.35);
    expect(chance('guard', [...teched, seen('guard', 'throw')])).toBeCloseTo(0.35);
  });

  test.each(sf6.levels)('$id: the reactions alone give the exact count', (level) => {
    const rng = mulberry32(9);
    const pick = <T,>(list: readonly T[]) => list[Math.floor(rng() * list.length)]!;
    let most = 0;
    for (let game = 0; game < 500; game++) {
      let habit = pick(Object.keys(level.habitWeights));
      let history: Observed[] = [];
      let count = 0;
      for (let i = 0; i < 14; i++) {
        const option = pick(level.optionIds);
        const won = ['gain', 'big'].includes(cellOf(sf6, habit, option).grade);
        const failed = won && option === 'shimmy' && rng() < 0.3;
        history = remember(sf6, level, history, { ...seen(habit, option), ...(failed ? { unpunished: true } : {}) });
        if (won && !failed) count += 1;
        expect(punishes(sf6, habit, history)).toBe(count);
        most = Math.max(most, count);
        const next = failed ? habit : adaptedHabit(sf6, level, habit, history, rng);
        if (next !== habit) count = 0;
        habit = next;
      }
    }
    expect(most).toBeGreaterThan(1);
  });

  /** Between the chance after one punish (0.35) and after two (0.7). */
  const roll = () => 0.5;

  test('in a match, the second punish counts as the second whatever came between', () => {
    const match = new Match(sf6, { levelId: 'middle', rounds: 2, tempo: 'fast', seed: 3 }, 0);
    const inner = match as unknown as { rng: () => number; history: Record<string, Observed[]> };
    const slotId = match.slots[0]!.id;
    match.habits[slotId] = 'reversal';
    inner.history[slotId] = [];
    let now = 0;
    const face = (control: 'throw' | 'back') => {
      now = untilDecide(match, now + 20);
      expect(match.slot!.id).toBe(slotId);
      const { rng } = inner;
      inner.rng = roll;
      match.press(control, now);
      match.release(control);
      if (match.shimmyPrompt) {
        const { requiredControl } = match.shimmyPrompt;
        match.press(requiredControl, now);
        match.release(requiredControl);
      }
      inner.rng = rng;
      return match.habits[slotId];
    };
    expect([face('back'), face('throw')]).toEqual(['reversal', 'reversal']);
    expect(face('back')).not.toBe('reversal');
  });

  test('in the memory drill too', () => {
    const drill = new Drill(sf6, 'middle', 'memory', 3, 0, 20);
    const inner = drill as unknown as { rng: () => number; habits: Record<string, string>; history: Record<string, Observed[]> };
    drill.begin(0);
    const slotId = drill.slot.id;
    let now = 0;
    const plan = ['back', 'throw', 'back'] as const;
    const held: string[] = [];
    inner.habits[slotId] = 'reversal';
    drill.habitId = 'reversal';
    inner.history[slotId] = [];
    for (let step = 0; held.length < plan.length && step < 20; step++) {
      now += 300;
      const mine = drill.slot.id === slotId;
      const control = mine ? plan[held.length]! : 'throw';
      const { rng } = inner;
      inner.rng = roll;
      drill.press(control, now);
      drill.release(control);
      if (drill.shimmyPrompt) {
        const { requiredControl } = drill.shimmyPrompt;
        drill.press(requiredControl, now);
        drill.release(requiredControl);
      }
      inner.rng = rng;
      if (mine) held.push(inner.habits[slotId]!);
      now += drill.resultDurationMs() + 10;
      drill.tick(now);
    }
    expect(held.slice(0, 2)).toEqual(['reversal', 'reversal']);
    expect(held[2]).not.toBe('reversal');
  });
});

test('one automatic interruption during a choice costs nothing, a pause by hand voids the match', () => {
  const match = new Match(sf6, { levelId: 'intro', rounds: 1, tempo: 'fast', seed: 1 }, 0);
  let now = untilDecide(match, 0);
  match.interrupt(now);
  expect(match.voided).toBe(false);
  now = untilDecide(match, now);
  match.interrupt(now, true);
  expect(match.voided).toBe(true);
});
