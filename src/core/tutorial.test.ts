import { expect, test } from 'vitest';
import type { Control } from '../input/gate';
import { sf6 } from '../packs/sf6';
import { adaptedHabit, candidates, cellOf, judge, remember, type Observed } from './judge';
import { timing } from './match';
import { Tutorial, tutorialReads, type TutorialStep } from './tutorial';

const intro = sf6.levels.find((l) => l.id === 'intro')!;
const attacks: Control[] = ['light', 'heavy', 'throw', 'offense'];

function tap(t: Tutorial, control: Control, now: number): void {
  t.press(control, now);
  t.release(control);
}

const read = (control: Control, time: number) => (t: Tutorial) => {
  tap(t, control, time);
  t.next(time);
};

const script: [TutorialStep, (t: Tutorial) => void][] = [
  ['intro', (t) => t.start(0)],
  ['probe', read('light', 5_000)],
  ['exploit', read('throw', 6_000)],
  ['again', read('throw', 6_500)],
  ['shimmy', (t) => tap(t, 'back', 7_000)],
  ['confirm', read('heavy', 8_000)],
  ['bridge', (t) => t.next(8_100)],
  [
    'task',
    (t) => {
      t.press('down', 8_200);
      t.press('heavy', 8_200);
      t.release('heavy');
      t.release('down');
    },
  ],
  ['chase', read('offense', 8_300)],
  ['rush', read('light', 8_400)],
  ['rushChase', read('offense', 8_500)],
  [
    'whiff',
    (t) => {
      tap(t, 'back', 8_600);
      read('heavy', 8_610)(t);
    },
  ],
  ['whiffChase', read('offense', 8_700)],
  ['bridge2', (t) => t.next(8_750)],
  ['poke', read('light', 8_800)],
  ['pokeChase', read('offense', 8_810)],
  ['heavy', read('heavy', 8_820)],
  ['heavyChase', read('offense', 8_830)],
];

/** Drives a fresh tutorial up to the input of `step`. */
function at(step: TutorialStep): Tutorial {
  const t = new Tutorial(sf6);
  for (const [current, act] of script) {
    if (current === step) break;
    act(t);
  }
  expect(t.step).toBe(step);
  t.press('up', 9_000);
  t.release('up');
  return t;
}

const wrongInputs: Partial<Record<TutorialStep, Control[]>> = {
  probe: ['heavy', 'throw', 'back'],
  exploit: ['light', 'heavy', 'back'],
  again: ['light', 'heavy', 'back'],
  shimmy: ['light', 'heavy', 'throw'],
  confirm: ['light', 'throw'],
  task: ['light', 'heavy', 'throw', 'offense'],
  chase: ['light', 'heavy', 'throw'],
  rush: ['heavy', 'throw', 'offense'],
  rushChase: ['light', 'heavy', 'throw'],
  whiff: ['light', 'heavy', 'throw', 'offense'],
  whiffChase: ['light', 'heavy', 'throw'],
  poke: ['heavy', 'throw', 'offense'],
  pokeChase: ['light', 'heavy', 'throw'],
  heavy: ['light', 'throw', 'offense'],
  heavyChase: ['light', 'heavy', 'throw'],
};

for (const [step, controls] of Object.entries(wrongInputs) as [TutorialStep, Control[]][]) {
  test(`${step}: a wrong input keeps the step and reports the miss`, () => {
    for (const control of controls) {
      const t = at(step);
      tap(t, control, 9_100);
      expect([control, t.step, t.reviewing, t.miss]).toEqual([control, step, false, control]);
    }
  });
}

test('the same wrong input again counts as another miss', () => {
  const t = at('task');
  tap(t, 'light', 9_100);
  tap(t, 'light', 9_200);
  expect([t.miss, t.misses]).toEqual(['light', 2]);
});

test('moving is never a miss outside the read choices', () => {
  for (const step of ['task', 'chase', 'confirm'] as const) {
    const t = at(step);
    for (const control of ['back', 'forward', 'down', 'up'] as const) tap(t, control, 9_100);
    expect([t.step, t.miss]).toEqual([step, null]);
  }
});

test('nothing times out, however long the player waits', () => {
  for (const step of ['task', 'chase', 'probe', 'again', 'confirm', 'rushChase'] as const) {
    const t = at(step);
    tap(t, step === 'task' ? 'throw' : 'forward', 10_000_000);
    expect(t.step).toBe(step);
  }
});

test('the whole script can be completed, the reads first and every blow chased', () => {
  const t = at('heavyChase');
  tap(t, 'offense', 9_100);
  expect(t.reviewing).toBe(true);
  t.next(9_200);
  expect(t.step).toBe('done');
  for (const control of attacks) tap(t, control, 9_300);
  expect([t.step, t.miss]).toEqual(['done', null]);
});

test('a choice stays on screen until the player moves on', () => {
  const t = at('probe');
  tap(t, 'light', 9_100);
  expect([t.step, t.reviewing]).toEqual(['probe', true]);
  tap(t, 'throw', 9_200);
  expect([t.step, t.reviewing, t.miss]).toEqual(['probe', true, null]);
  t.next(9_300);
  expect([t.step, t.reviewing]).toEqual(['exploit', false]);
  tap(t, 'throw', 9_400);
  t.next(9_500);
  expect([t.step, t.reviewing]).toEqual(['again', false]);
});

test('input is ignored while the cut-in plays', () => {
  const t = new Tutorial(sf6);
  t.start(100);
  expect(t.cutting(100 + timing.cutIn - 1)).toBe(true);
  tap(t, 'light', 100 + timing.cutIn - 1);
  expect([t.step, t.reviewing, t.miss]).toEqual(['probe', false, null]);
  tap(t, 'light', 100 + timing.cutIn);
  expect(t.reviewing).toBe(true);
});

test('nothing but next leaves the bridge between the two halves', () => {
  const t = at('bridge');
  for (const control of attacks) tap(t, control, 9_100);
  expect([t.step, t.miss]).toEqual(['bridge', null]);
  t.next(9_200);
  expect(t.step).toBe('task');
});

test('a button held across a step change counts for nothing', () => {
  const t = at('task');
  t.press('down', 1);
  t.press('heavy', 1);
  expect(t.step).toBe('chase');
  expect(t.gate.held('down')).toBe(false);
});

test('the script agrees with the pack it teaches', () => {
  const seen = (step: TutorialStep, option: Control) => {
    const t = at(step);
    tap(t, option, 9_100);
    return t.reaction!;
  };
  const probe = seen('probe', 'light');
  expect(probe).toEqual({ option: 'meaty', grade: 'none', observation: 'blocked' });
  // After the block the opponent may be guarding or teching, but is not mashing.
  expect(candidates(sf6, intro, [probe])).toEqual(['guard', 'delayTech']);
  expect(seen('exploit', 'throw')).toEqual({ option: 'throw', grade: 'gain', observation: 'thrown' });
  expect(seen('again', 'throw')).toEqual({ option: 'throw', grade: 'none', observation: 'teched' });
  expect(seen('shimmy', 'back')).toEqual({ option: 'shimmy', grade: 'big', observation: 'techWhiff' });
});

test('a real match would call no choice of the script a mistake', () => {
  let history: Observed[] = [];
  const verdicts = (['probe', 'exploit', 'again', 'shimmy'] as const).map((step) => {
    const { option, habit } = tutorialReads[step];
    const verdict = judge(sf6, intro, history, habit, option);
    history = remember(sf6, intro, history, { option, observation: cellOf(sf6, habit, option).observation });
    return verdict;
  });
  expect(verdicts).toEqual(['probe', 'safe', 'safe', 'read']);
});

test('the opponent can turn to teching after a throw that worked, as in the script', () => {
  const blocked: Observed = { option: 'meaty', observation: 'blocked' };
  const thrown: Observed = { option: 'throw', observation: 'thrown' };
  const after = (history: Observed[]) => adaptedHabit(sf6, intro, 'guard', history, 'throw', () => 0);
  expect(after([blocked, thrown])).toBe('delayTech');
  expect(after([blocked, thrown, thrown])).toBe('delayTech');
  expect(judge(sf6, intro, [blocked, thrown, thrown], 'delayTech', 'shimmy')).toBe('foresee');
});

test('the whiff punish takes a step back and then heavy, held or one after the other', () => {
  const held = at('whiff');
  held.press('back', 10);
  held.press('heavy', 10);
  expect([held.step, held.reviewing]).toEqual(['whiff', true]);
  const inTurn = at('whiff');
  tap(inTurn, 'back', 10);
  expect([inTurn.reviewing, inTurn.miss]).toEqual([false, null]);
  tap(inTurn, 'heavy', 20);
  expect(inTurn.reviewing).toBe(true);
});

test('a back held over from the step before counts for the whiff punish', () => {
  const t = at('rushChase');
  tap(t, 'offense', 10);
  t.press('back', 20);
  t.next(30);
  tap(t, 'heavy', 40);
  expect([t.step, t.reviewing, t.miss]).toEqual(['whiff', true, null]);
});
