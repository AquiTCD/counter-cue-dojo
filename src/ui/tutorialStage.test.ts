import { expect, test } from 'vitest';
import type { Control } from '../input/gate';
import { sf6 } from '../packs/sf6';
import { Tutorial } from '../core/tutorial';
import { stageView } from './pixi/stageView';
import { tutorialStageInput, tutorialView } from './tutorialStage';

function toAntiAir(t: Tutorial): void {
  t.start(0);
  for (const controls of [['light'], ['back', 'heavy']] as const) {
    for (const control of controls) {
      t.press(control, 0);
      t.release(control);
    }
    t.next(0);
  }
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

test('the stage follows the exchange to the punish', () => {
  const t = new Tutorial(sf6);
  let now = 0;
  const tap = (control: Control) => {
    t.press(control, now);
    t.release(control);
  };
  t.start(now);
  expect(view(t, now).foe.pose).toBe('rush');
  tap('light');
  expect(view(t, now + 100).me.pose).toBe('light');
  t.next(now);
  expect(view(t, now).foe.pose).toBe('windup');
  tap('back');
  tap('heavy');
  expect(view(t, now + 100).me.pose).toBe('heavy');
  t.next(now);
  t.press('down', now);
  tap('heavy');
  t.release('down');
  expect(view(t, now + 1000).me.pose).toBe('antiair');
  tap('offense');
  expect(tutorialStageInput(t, now).phase).toBe('cutIn');
  now = 5000;
  expect(view(t, now).foe.pose).toBe('down');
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
