import { describe, expect, test } from 'vitest';
import type { Control } from '../input/gate';
import { sf6 } from '../packs/sf6';
import { Drill } from './drill';
import {
  adaptedHabit,
  advise,
  candidates,
  cellOf,
  isRead,
  isSuccess,
  judge,
  readRate,
  remember,
  soundAttempt,
  switchChance,
  switchTargets,
  switchWeights,
  type Observed,
  type Verdict,
} from './judge';
import { Match } from './match';
import { mulberry32 } from './scheduler';
import { summarize } from './summary';
import { untilDecide } from './testSupport';
import type { Level, OptionId } from './types';
import { optionFor } from './wakeup';

const level = (id: string): Level => sf6.levels.find((l) => l.id === id)!;
const thrown: Observed = { option: 'throw', observation: 'thrown' };
const wins = (habit: string, option: OptionId) => ['gain', 'big'].includes(cellOf(sf6, habit, option).grade);
const stated = (habit: string): Observed => ({
  option: 'meaty',
  observation: cellOf(sf6, habit, 'meaty').observation,
  scouted: true,
  habit,
});

/** Plays [habit held, option taken] pairs in one slot, after a briefing on the first habit. */
function play(l: Level, steps: readonly (readonly [string, OptionId])[], scout = true): Verdict[] {
  let history: Observed[] = scout ? [stated(steps[0]![0])] : [];
  return steps.map(([habit, option]) => {
    const verdict = judge(sf6, l, history, habit, option);
    history = remember(sf6, l, history, { option, observation: cellOf(sf6, habit, option).observation });
    return verdict;
  });
}

const pairs = sf6.habits.flatMap(({ id }) => sf6.options.filter((o) => wins(id, o.id)).map((o) => [id, o.id] as const));

describe('the opponent dislikes what beat it', () => {
  const ruled = sf6.levels.flatMap((l) =>
    pairs.filter(([habit, option]) => habit in l.habitWeights && l.optionIds.includes(option)).map((pair) => [l, ...pair] as const),
  );

  test.each(ruled.map(([l, habit, option]) => [l.id, habit, option] as const))(
    '%s: %s beaten by %s turns to habits that option does not simply beat again',
    (id, habit, option) => {
      const targets = Object.keys(switchWeights(sf6, level(id), habit, option, 1));
      expect(targets).not.toContain(habit);
      // At least one way out is really a way out.
      expect(targets.some((to) => !wins(to, option))).toBe(true);
      // A switch can always be told from staying, or a stay could pass for a foreseen switch.
      for (const to of Object.keys(switchWeights(sf6, level(id), habit, option))) {
        expect(cellOf(sf6, to, option).observation).not.toBe(cellOf(sf6, habit, option).observation);
      }
    },
  );

  test.each(sf6.levels)('$id: every winning pair of the level has somewhere to go, and an answer to it', (l) => {
    for (const habit of Object.keys(l.habitWeights)) {
      for (const option of l.optionIds.filter((o) => wins(habit, o))) {
        const rolls = [0, 0.999];
        const switched = rolls.map((at) => {
          const draws = [0, at];
          return adaptedHabit(sf6, l, habit, [{ option, observation: cellOf(sf6, habit, option).observation }], () => draws.shift()!);
        });
        for (const to of switched) {
          expect(to).not.toBe(habit);
          expect(l.habitWeights[to]).toBeDefined();
          expect(l.optionIds.some((o) => o !== option && wins(to, o))).toBe(true);
        }
      }
    }
  });

  test('no rule covers a choice that did not win', () => {
    for (const rule of sf6.adaptations) for (const from of rule.from) expect(wins(from, rule.option)).toBe(true);
  });

  test.each([
    ['intro', 0.2],
    ['middle', 0.35],
    ['advanced', 0.65],
    ['expert', 0.85],
  ] as const)('%s: one success, big or not, makes it switch at %s', (id, chance) => {
    const l = level(id);
    const after = (habit: string, option: OptionId, roll: number) => {
      const seen = { option, observation: cellOf(sf6, habit, option).observation };
      return adaptedHabit(sf6, l, habit, [stated(habit), seen], () => roll);
    };
    for (const [habit, option] of [['delayTech', 'shimmy'], ['reversal', 'shimmy'], ['mash', 'meaty']] as const) {
      expect(after(habit, option, chance - 0.001)).not.toBe(habit);
      expect(after(habit, option, chance)).toBe(habit);
    }
  });

  test.each(sf6.levels)('$id: repeating the success raises the chance, never to certainty', (l) => {
    const chances = [1, 2, 3, 4, 10].map((n) => switchChance(sf6, l, 'guard', Array(n).fill(thrown)));
    for (let i = 1; i < chances.length; i++) expect(chances[i]!).toBeGreaterThanOrEqual(chances[i - 1]!);
    expect(chances[1]!).toBeGreaterThan(chances[0]!);
    expect(Math.max(...chances)).toBeLessThan(1);
  });

  test('a choice that did not win changes nothing', () => {
    expect(adaptedHabit(sf6, level('expert'), 'guard', [{ option: 'meaty', observation: 'blocked' }], () => 0)).toBe('guard');
  });
});

describe('how skilled opponents take a throw', () => {
  const blocked: Observed = { option: 'meaty', observation: 'blocked' };
  const teched = (l: Level, history: Observed[]) => switchTargets(sf6, l, history).includes('delayTech');

  test.each(['intro', 'middle'])('%s: without jumps, one throw is enough to start teching', (id) => {
    const l = level(id);
    expect(switchTargets(sf6, l, [thrown])).toEqual(['delayTech']);
    expect(switchChance(sf6, l, 'guard', [thrown])).toBe(l.adaptProfile.firstChance);
    // What was shown before makes no difference there.
    expect(switchChance(sf6, l, 'guard', [blocked, thrown])).toBe(l.adaptProfile.firstChance);
    expect(switchTargets(sf6, l, [{ option: 'shimmy', observation: 'techWhiff' }])).toEqual(['guard', 'mash']);
  });

  test.each(['advanced', 'expert'])('%s: they mostly go on guarding, or jump, and tech only as a last resort', (id) => {
    const l = level(id);
    expect(switchChance(sf6, l, 'guard', [thrown])).toBeLessThan(0.5);
    expect(switchTargets(sf6, l, [thrown])).toEqual(['fastJump']);
    expect(teched(l, [thrown, thrown])).toBe(false);
    expect(teched(l, [thrown, thrown, thrown])).toBe(true);
    const turned = (roll: number) => {
      const draws = [0, roll];
      return adaptedHabit(sf6, l, 'guard', [thrown, thrown, thrown], () => draws.shift()!);
    };
    expect([turned(0.5), turned(0.79), turned(0.81)]).toEqual(['fastJump', 'fastJump', 'delayTech']);
    // Shimmied, they guard, or jump on reading a throw. They do not mash.
    expect(switchTargets(sf6, l, [{ option: 'shimmy', observation: 'techWhiff' }])).toEqual(['guard', 'fastJump']);
  });

  test.each(['advanced', 'expert'])('%s: a meaty shown lately holds the jump down, throws alone let it out', (id) => {
    const chance = (history: Observed[]) => switchChance(sf6, level(id), 'guard', history);
    expect(chance([blocked, thrown])).toBeCloseTo(chance([thrown]) / 2);
    expect(chance([blocked, thrown, thrown])).toBeLessThan(chance([thrown, thrown]));
    // Three throws on, the strike is forgotten; and one the briefing showed was not the player's.
    expect(chance([blocked, thrown, thrown, thrown])).toBe(chance([thrown, thrown, thrown]));
    expect(chance([{ ...blocked, scouted: true }, thrown])).toBe(chance([thrown]));
  });

  test('a custom level without the jump falls back to teching', () => {
    const { fastJump: _, ...habitWeights } = level('expert').habitWeights;
    expect(switchTargets(sf6, { ...level('expert'), habitWeights }, [thrown])).toEqual(['delayTech']);
  });
});

describe('foreseeing the switch', () => {
  test('middle: throw, shimmy, throw, shimmy chains', () => {
    const steps = [['guard', 'throw'], ['delayTech', 'shimmy'], ['guard', 'throw'], ['delayTech', 'shimmy']] as const;
    expect(play(level('middle'), steps)).toEqual(['read', 'foresee', 'foresee', 'foresee']);
  });

  test.each(['advanced', 'expert'])('%s: throw, back jump, meaty, guard, throw chains', (id) => {
    const steps = [['guard', 'throw'], ['fastJump', 'meaty'], ['guard', 'throw'], ['fastJump', 'meaty'], ['guard', 'throw']] as const;
    expect(play(level(id), steps)).toEqual(['read', 'foresee', 'foresee', 'foresee', 'foresee']);
    // One throw is no reason yet to expect a tech.
    expect(play(level(id), [['guard', 'throw'], ['guard', 'shimmy']])).toEqual(['read', 'miss']);
  });

  test('intro: the chain runs there too, even from an unknown habit', () => {
    const steps = [['guard', 'throw'], ['delayTech', 'shimmy'], ['mash', 'throw'], ['delayTech', 'shimmy']] as const;
    expect(play(level('intro'), steps, false)).toEqual(['probe', 'foresee', 'foresee', 'foresee']);
  });

  test.each(sf6.levels)('$id: from every success, every switch can be foreseen', (l) => {
    for (const habit of Object.keys(l.habitWeights)) {
      for (const first of l.optionIds.filter((o) => wins(habit, o))) {
        const seen = { option: first, observation: cellOf(sf6, habit, first).observation };
        const targets = switchTargets(sf6, l, [stated(habit), seen]);
        expect(targets.length).toBeGreaterThan(0);
        for (const to of targets) {
          for (const next of l.optionIds.filter((o) => o !== first && wins(to, o))) {
            expect(play(l, [[habit, first], [to, next]])[1], `${habit} ${first} ${to} ${next}`).toBe('foresee');
          }
        }
      }
    }
  });

  test('a long loop through every option', () => {
    expect(
      play(level('expert'), [
        ['mash', 'meaty'],
        ['parry', 'throw'],
        ['fastJump', 'meaty'],
        ['guard', 'throw'],
        ['fastJump', 'meaty'],
        ['parry', 'shimmy'],
        ['guard', 'throw'],
      ]),
    ).toEqual(['read', 'foresee', 'foresee', 'foresee', 'foresee', 'foresee', 'foresee']);
    expect(play(level('expert'), [['delayTech', 'delayed'], ['reversal', 'shimmy'], ['guard', 'throw']])).toEqual([
      'read',
      'foresee',
      'foresee',
    ]);
  });

  test('two successes before the switch still lead to it', () => {
    const steps = [['guard', 'throw'], ['guard', 'throw'], ['fastJump', 'meaty'], ['guard', 'throw']] as const;
    expect(play(level('expert'), steps)).toEqual(['read', 'read', 'foresee', 'foresee']);
  });

  test('a switch that did not come is a probe when the choice could not lose', () => {
    expect(play(level('expert'), [['guard', 'throw'], ['guard', 'meaty']])).toEqual(['read', 'probe']);
    expect(play(level('middle'), [['guard', 'throw'], ['guard', 'shimmy']])).toEqual(['read', 'probe']);
    expect(play(level('middle'), [['delayTech', 'shimmy'], ['delayTech', 'throw']])).toEqual(['read', 'probe']);
  });

  test('and a miss when it could', () => {
    // Shimmying a fast mash loses, and a mash was still possible.
    expect(play(level('expert'), [['mash', 'throw'], ['mash', 'shimmy']])).toEqual(['miss', 'miss']);
    // They did switch, but to the one the throw loses to.
    expect(play(level('expert'), [['mash', 'meaty'], ['reversal', 'throw']])).toEqual(['read', 'miss']);
  });

  test('a cover that also expects the switch keeps its worth when they stay', () => {
    // Blocked, then thrown: guard or a fuzzy mash, which may now tech. The delayed strike covers the last two.
    const steps = [['fuzzyMash', 'meaty'], ['fuzzyMash', 'throw'], ['fuzzyMash', 'delayed']] as const;
    expect(play(level('middle'), steps, false)[2]).toBe('safe');
    const switched = [['fuzzyMash', 'meaty'], ['fuzzyMash', 'throw'], ['delayTech', 'delayed']] as const;
    expect(play(level('middle'), switched, false)[2]).toBe('foresee');
  });

  test('a switch the reactions have since ruled out is not foreseen', () => {
    // The shimmy in between showed that they were still guarding.
    const steps = [['guard', 'throw'], ['guard', 'shimmy'], ['delayTech', 'shimmy']] as const;
    expect(play(level('expert'), steps)[2]).toBe('lucky');
    // A briefing is not the player's own success either.
    expect(judge(sf6, level('expert'), [stated('mash')], 'guard', 'throw')).toBe('miss');
  });
});

describe('a success, then a reaction that does not settle whether they switched', () => {
  const blockedAfterThrow = [['guard', 'throw'], ['delayTech', 'meaty']] as const;
  const historyOf = (l: Level, steps: readonly (readonly [string, OptionId])[]) =>
    steps.reduce<Observed[]>(
      (history, [habit, option]) =>
        remember(sf6, l, history, { option, observation: cellOf(sf6, habit, option).observation }),
      [stated(steps[0]![0])],
    );

  const teching = ['intro', 'middle'].map(level);

  test.each(teching)('$id: keeps the switch among the candidates and the advice', (l) => {
    const history = historyOf(l, blockedAfterThrow);
    expect(candidates(sf6, l, history)).toEqual(['guard', 'delayTech']);
    // The throw is still a safe cover, no longer the one answer.
    expect(advise(sf6, l, history)).toEqual(l.optionIds.filter((o) => o === 'delayed' || o === 'throw'));
  });

  test.each(teching)('$id: beating that switch is foresight, not luck or a mistake', (l) => {
    for (const option of l.optionIds.filter((o) => wins('delayTech', o))) {
      expect(play(l, [...blockedAfterThrow, ['delayTech', option]])[2], option).toBe('foresee');
      // They had stayed after all: nothing was lost by trying.
      expect(['probe', 'safe']).toContain(play(l, [['guard', 'throw'], ['guard', 'meaty'], ['guard', option]])[2]);
    }
  });

  test.each(['advanced', 'expert'])('%s: a blocked strike after one throw rules the jump out', (id) => {
    expect(candidates(sf6, level(id), historyOf(level(id), [['guard', 'throw'], ['guard', 'meaty']]))).toEqual(['guard']);
    // A shimmy tells the guard from the jump on its own.
    const shimmied = [['guard', 'throw'], ['fastJump', 'shimmy']] as const;
    expect(candidates(sf6, level(id), historyOf(level(id), shimmied))).toEqual(['fastJump']);
  });

  test('later reactions narrow the switches down, and seeing the switch makes the answer a read', () => {
    const l = level('middle');
    // Shimmied, they may guard or mash. Thrown next, it is one of the two and no longer the tech.
    const thrown = [['delayTech', 'shimmy'], ['mash', 'throw']] as const;
    expect(candidates(sf6, l, historyOf(l, thrown))).toEqual(['guard', 'mash']);
    // A mash hit by the meaty never turns to a fuzzy action, so a block can only be the guard.
    const blocked = [['mash', 'meaty'], ['guard', 'meaty']] as const;
    expect(candidates(sf6, l, historyOf(l, blocked))).toEqual(['guard']);
    expect(play(l, [...blocked, ['guard', 'throw']])).toEqual(['read', 'safe', 'read']);
  });

  test('a choice that tells nothing new is a probe once, then monotonous', () => {
    const steps = [...blockedAfterThrow, ['delayTech', 'meaty'], ['delayTech', 'meaty']] as const;
    expect(play(level('intro'), steps).slice(2)).toEqual(['probe', 'repeat']);
  });

  test.each(sf6.levels)('$id: whatever is played, what they hold is never ruled out', (l) => {
    const rng = mulberry32(5);
    const pick = <T,>(list: readonly T[]) => list[Math.floor(rng() * list.length)]!;
    for (let game = 0; game < 300; game++) {
      let habit = pick(Object.keys(l.habitWeights));
      let history: Observed[] = [stated(habit)];
      for (let i = 0; i < 12; i++) {
        const option = pick(l.optionIds);
        const next = remember(sf6, l, history, { option, observation: cellOf(sf6, habit, option).observation });
        expect(next).toHaveLength(history.length + 1);
        history = next;
        habit = adaptedHabit(sf6, l, habit, history, rng);
        expect([...candidates(sf6, l, history), ...switchTargets(sf6, l, history)]).toContain(habit);
      }
    }
  });
});

describe('repeating on old information', () => {
  test('is a read while it holds and only safe once they have moved', () => {
    expect(play(level('expert'), [['delayTech', 'shimmy'], ['delayTech', 'shimmy']])).toEqual(['read', 'read']);
    expect(play(level('expert'), [['delayTech', 'shimmy'], ['guard', 'shimmy']])).toEqual(['read', 'safe']);
    expect(play(level('expert'), [['mash', 'meaty'], ['reversal', 'meaty']])).toEqual(['read', 'safe']);
  });

  test('the same option winning against the switch is not foresight', () => {
    expect(play(level('expert'), [['parry', 'throw'], ['mash', 'throw']])).toEqual(['read', 'read']);
  });

  test('is a miss once the failure has been seen', () => {
    expect(play(level('expert'), [['guard', 'throw'], ['delayTech', 'throw'], ['delayTech', 'throw']])).toEqual([
      'read',
      'safe',
      'miss',
    ]);
  });
});

describe('foresight counts as a success', () => {
  test('in the read rate', () => {
    expect([isRead('foresee'), isRead('read'), isRead('safe')]).toEqual([true, true, false]);
    expect([isSuccess('foresee'), isSuccess('safe'), isSuccess('probe')]).toEqual([true, true, false]);
    expect(readRate([{ verdict: 'foresee', informed: true }, { verdict: 'miss', informed: true }])).toBe(0.5);
  });

  test('and one that did not come is left out of it, but only if it was likely', () => {
    const attempt = (id: string, wins: Observed[], option: OptionId, habit = 'guard') =>
      soundAttempt(sf6, level(id), [stated('guard'), ...wins], option, judge(sf6, level(id), [stated('guard'), ...wins], habit, option));
    // Middle switches at 35% after one throw and 70% after two.
    expect(attempt('middle', [thrown], 'shimmy')).toBe(false);
    expect(attempt('middle', [thrown, thrown], 'shimmy')).toBe(true);
    // Expert holds on at 47%, then jumps at 77%; a strike shown lately keeps it down.
    expect(attempt('expert', [thrown], 'meaty')).toBe(false);
    expect(attempt('expert', [thrown, thrown], 'meaty')).toBe(true);
    expect(attempt('expert', [{ option: 'meaty', observation: 'blocked' }, thrown, thrown], 'meaty')).toBe(false);
    // Neither the same option again, nor one that could lose, nor one no switch loses to.
    expect(attempt('expert', [thrown, thrown], 'throw')).toBe(false);
    expect(attempt('expert', [thrown, thrown], 'delayed')).toBe(false);
    expect(attempt('expert', [], 'meaty')).toBe(false);
    // Landing it is a success like any other.
    expect(attempt('expert', [thrown, thrown], 'meaty', 'fastJump')).toBe(false);

    const read = { verdict: 'read', informed: true } as const;
    const unmet = { verdict: 'probe', informed: true, unmetForesight: true } as const;
    expect(readRate([read, unmet])).toBe(1);
    expect(readRate([read, { ...unmet, unmetForesight: undefined }])).toBe(0.5);
    expect(readRate([unmet])).toBeNull();
  });

  const tap = (match: Match, control: Control, now: number) => {
    match.press(control, now);
    match.release(control);
  };

  test('in a match: worth 400 against 300 for a read, with the gauge, the first read and the clue', () => {
    const match = new Match(sf6, { levelId: 'expert', rounds: 2, tempo: 'fast', seed: 3 }, 0);
    let now = 0;
    const face = (habit: string, control: Control) => {
      now = untilDecide(match, now + 20);
      expect(match.slot!.id).toBe('A');
      match.habits.A = habit;
      match.offenseGauge = 0;
      const before = match.score;
      tap(match, control, now);
      if (match.shimmyPrompt) tap(match, match.shimmyPrompt.requiredControl, now);
      return { verdict: match.lastDecision()!.verdict, points: match.score - before, gauge: match.offenseGauge };
    };
    // The briefing states a habit; drop it so that the first choice is a probe.
    (match as unknown as { history: Record<string, Observed[]> }).history.A = [];
    expect(face('guard', 'throw')).toEqual({ verdict: 'probe', points: 80, gauge: 0 });
    expect(face('fastJump', 'light')).toEqual({ verdict: 'foresee', points: 400, gauge: 1 });
    expect(summarize(match).slots.find((s) => s.slotId === 'A')!.firstRead).toBe(2);
    expect(match.slotStatus('A')).toBe('read');
    expect(face('fastJump', 'light')).toEqual({ verdict: 'read', points: 300, gauge: 1 });
  });

  test('in the summary, which leaves a likely attempt that did not come out of the rate', () => {
    const match = new Match(sf6, { levelId: 'expert', rounds: 2, tempo: 'fast', seed: 3 }, 0);
    let now = 0;
    const face = (habit: string, control: Control) => {
      now = untilDecide(match, now + 20);
      expect(match.slot!.id).toBe('A');
      match.habits.A = habit;
      tap(match, control, now);
      return match.lastDecision()!;
    };
    (match as unknown as { history: Record<string, Observed[]> }).history.A = [stated('guard')];
    expect(face('guard', 'throw').verdict).toBe('read');
    expect(face('guard', 'throw').verdict).toBe('read');
    expect(face('guard', 'light')).toMatchObject({ verdict: 'probe', unmetForesight: true });
    expect(summarize(match)).toMatchObject({ readRate: 1, foresights: 0, score: match.score });
    expect(face('guard', 'throw').verdict).toBe('read');
    expect(face('fastJump', 'light')).toMatchObject({ verdict: 'foresee' });
    expect(match.lastDecision()!.unmetForesight).toBeUndefined();
    expect(summarize(match)).toMatchObject({ readRate: 1, foresights: 1, score: match.score });
  });

  test('but a whiff left unpunished is no success to foresee from', () => {
    const match = new Match(sf6, { levelId: 'expert', rounds: 1, tempo: 'fast', seed: 3 }, 0);
    let now = untilDecide(match, 0);
    match.habits.A = 'delayTech';
    tap(match, 'back', now);
    tap(match, 'throw', now);
    expect(match.lastDecision()!.shimmyFailed).toBe('wrongButton');
    expect(match.habits.A).toBe('delayTech');
    expect(switchTargets(sf6, match.level, match.slotHistory('A'))).toEqual([]);
    now = untilDecide(match, now + 20);
    match.habits.A = 'guard';
    tap(match, 'throw', now);
    expect(match.lastDecision()!.verdict).toBe('miss');
  });

  test('in the memory drill', () => {
    const drill = new Drill(sf6, 'expert', 'memory', 3, 0, 20);
    const inner = drill as unknown as { habits: Record<string, string>; history: Record<string, Observed[]> };
    drill.begin(0);
    let now = 0;
    const verdicts: [Verdict, boolean][] = [];
    const answers: Partial<Record<OptionId, Control>> = Object.fromEntries(
      Object.entries(optionFor).map(([control, option]) => [option, control]),
    );
    const held: Record<string, number> = { A: 0, B: 0 };
    const chain = [['guard', 'throw'], ['fastJump', 'meaty'], ['guard', 'throw']] as const;
    for (const id of ['A', 'B']) inner.history[id] = [stated('guard')];
    while (verdicts.length < 6) {
      const step = held[drill.slot.id]!;
      held[drill.slot.id] = step + 1;
      if (step >= chain.length) break;
      const [habit, option] = chain[step]!;
      drill.habitId = habit;
      now += 300;
      drill.press(answers[option]!, now);
      drill.release(answers[option]!);
      if (drill.shimmyPrompt) {
        const control = drill.shimmyPrompt.requiredControl;
        drill.press(control, now);
        drill.release(control);
      }
      const record = drill.lastRecord()!;
      expect(record.verdict).toBe(step === 0 ? 'read' : 'foresee');
      verdicts.push([record.verdict, record.correct]);
      now += drill.resultDurationMs() + 10;
      drill.tick(now);
    }
    expect(verdicts.filter(([v]) => v === 'foresee').length).toBeGreaterThan(1);
    expect(verdicts.every(([, correct]) => correct)).toBe(true);
    expect(drill.streak).toBe(verdicts.length);
  });
});

test('the memory drill does not count a sound choice that lost to a switch as correct', () => {
  const drill = new Drill(sf6, 'expert', 'memory', 3, 0, 20);
  drill.begin(0);
  const { history } = drill as unknown as { history: Record<string, Observed[]> };
  history[drill.slot.id] = [stated('mash'), { option: 'meaty', observation: cellOf(sf6, 'mash', 'meaty').observation }];
  drill.habitId = 'reversal';
  drill.streak = 4;
  drill.press('light', 300);
  expect(drill.lastRecord()).toMatchObject({ verdict: 'safe', grade: 'loss', correct: false });
  expect(drill.streak).toBe(0);
  expect(drill.summarize().correctCount).toBe(0);
});

test('right after a success the candidates are what it beat, and the switch targets stand apart', () => {
  for (const l of sf6.levels) {
    for (const [habit, option] of pairs) {
      if (!(habit in l.habitWeights) || !l.optionIds.includes(option)) continue;
      const history = [{ option, observation: cellOf(sf6, habit, option).observation }];
      const pool = candidates(sf6, l, history);
      for (const to of switchTargets(sf6, l, history)) expect(pool).not.toContain(to);
    }
  }
});
