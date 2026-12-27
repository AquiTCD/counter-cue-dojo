import { expect, test } from 'vitest';
import { tutorialSteps } from '../core/tutorial';
import { hintFor, padMarks } from './tutorialText';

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
