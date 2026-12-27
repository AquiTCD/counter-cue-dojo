import { expect, test } from 'vitest';
import type { Control } from '../input/gate';
import { sf6 } from '../packs/sf6';
import { Tutorial } from '../core/tutorial';
import { stageView } from './pixi/stageView';
import { tutorialStageInput, tutorialView } from './tutorialStage';

function toAntiAir(t: Tutorial): void {
  t.start(0);
  let now = 1_000;
  for (const control of ['light', 'throw', 'throw', 'back', 'heavy'] as const) {
    t.press(control, now);
    t.release(control);
    t.next(now);
    now += 1_000;
  }
  t.next(now);
}

const view = (t: Tutorial, now: number) => stageView(tutorialStageInput(t, now), now);

test('the jump hangs in the air for as long as the player needs', () => {
  const t = new Tutorial(sf6);
  toAntiAir(t);
  for (const now of [0, 500, 60_000]) {
    expect(view(t, now).foe.pose).toBe('jump');
    expect(view(t, now).foe.y).toBeLessThan(-50);
  }
});

test('the stage follows the reads and then each knockdown', () => {
  const t = new Tutorial(sf6);
  let now = 0;
  const tap = (control: Control) => {
    t.press(control, now);
    t.release(control);
  };
  t.start(now);
  expect(view(t, now + 3000).foe.pose).toBe('down');
  now = 5000;
  tap('light');
  expect(view(t, now + 3000).foe.pose).toBe('guard');
  t.next(now);
  tap('throw');
  expect(view(t, now + 3000).foe.pose).toBe('down');
  t.next(now);
  tap('throw');
  expect(tutorialStageInput(t, now).lastDecision()?.observation).toBe('teched');
  t.next(now);
  tap('back');
  expect(view(t, now + 3000).foe.pose).toBe('throw-whiff');
  tap('heavy');
  expect(view(t, now + 3000).foe.pose).toBe('reel');
  t.next(now);
  t.next(now);
  t.press('down', now);
  tap('heavy');
  t.release('down');
  expect(view(t, now + 1000).me.pose).toBe('antiair');
  tap('offense');
  expect(tutorialStageInput(t, now).cutInKind).toBe('antiairDash');
  expect(view(t, now + 3000).foe.pose).toBe('down');
  t.next(now);
  expect(view(t, now).foe.pose).toBe('rush');
  tap('light');
  expect(view(t, now + 100).me.pose).toBe('light');
  t.next(now);
  tap('offense');
  expect(tutorialStageInput(t, now).cutInKind).toBe('sweepCombo');
  expect(view(t, now + 3000).foe.pose).toBe('down');
  t.next(now);
  expect(view(t, now).foe.pose).toBe('windup');
  tap('back');
  tap('heavy');
  expect(view(t, now + 100).me.pose).toBe('heavy');
  t.next(now);
  tap('offense');
  expect(view(t, now + 3000).foe.pose).toBe('down');
});

test('with reduced motion the frozen frame still has the foe in the air', () => {
  const t = new Tutorial(sf6);
  toAntiAir(t);
  for (const now of [5_000, 60_000]) {
    const still = tutorialView(t, now, true);
    expect(still.foe.pose).toBe('jump');
    expect(still.foe.y).toBeLessThan(-50);
  }
});

test('moving on to a chase leaves both fighters where the blow left them', () => {
  const t = new Tutorial(sf6);
  toAntiAir(t);
  let now = 20_000;
  const tap = (control: Control) => {
    t.press(control, now);
    t.release(control);
  };
  const spots = () => {
    const { me, foe } = view(t, now);
    return [Math.round(me.x), Math.round(foe.x), me.pose, foe.pose];
  };
  t.press('down', now);
  tap('heavy');
  t.release('down');
  tap('offense');
  now += 3_000;
  t.next(now);
  for (const controls of [['light'], ['back', 'heavy'], ['light'], ['heavy']] as const) {
    if (t.step === 'bridge2') t.next(now);
    for (const control of controls) tap(control);
    now += 900;
    const before = spots();
    t.next(now);
    expect([t.step, ...spots()]).toEqual([t.step, ...before]);
    // The follow-up sets off from the same place.
    tap('offense');
    expect(spots().slice(0, 2)).toEqual(before.slice(0, 2));
    now += 3_000;
    t.next(now);
  }
  expect(t.step).toBe('done');
});

test('a poked foe stays pushed back, and the follow-up starts from there', () => {
  for (const [step, control] of [['poke', 'light'], ['heavy', 'heavy'], ['rush', 'light']] as const) {
    const t = new Tutorial(sf6);
    t.step = step;
    t.press(control, 0);
    t.release(control);
    const pushed = view(t, 319).foe.x;
    for (const now of [330, 400, 900]) expect(Math.abs(view(t, now).foe.x - pushed)).toBeLessThan(3);
    t.next(900);
    t.press('offense', 900);
    const start = view(t, 900).foe;
    expect(Math.abs(start.x - pushed)).toBeLessThan(3);
    expect(start.pose).toBe(step === 'poke' ? 'guard' : 'reel');
  }
});
