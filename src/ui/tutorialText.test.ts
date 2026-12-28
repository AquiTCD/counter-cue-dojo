import { expect, test } from 'vitest';
import { tutorialSteps } from '../core/tutorial';
import { hintFor, padMarks, reviewLines, stepLines } from './tutorialText';

test('no button is lit or marked while the player is choosing a read', () => {
  for (const step of ['probe', 'exploit', 'again', 'shimmy'] as const) {
    expect(Object.values(padMarks(step)).join(' ')).not.toMatch(/glow|hint/);
  }
});

test('every wrong input on every step has a hint', () => {
  for (const step of tutorialSteps) {
    for (const control of ['light', 'heavy', 'throw', 'offense', 'back'] as const) {
      expect(hintFor(step, control).length).toBeGreaterThan(5);
    }
  }
});

test('the lines promise no switch after a win, and call foresight what the match does', () => {
  // The opponent switches only by chance, and skilled ones jump out of throws rather than tech them.
  expect(stepLines.shimmy.why).toMatch(/抜けに変えることがある.*上級からは主にジャンプ/);
  // Foresight beats a change that has happened but has not been seen yet.
  expect(reviewLines.confirm).toMatch(/変化を見る前に.*【先読み】/);
  expect(reviewLines.confirm).not.toContain('変わる前');
});
