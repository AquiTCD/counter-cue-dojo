import type { Control } from '../input/gate';
import type { Cell } from './types';

export interface ShimmyPrompt {
  observation: 'techWhiff' | 'parryWhiff' | 'reversalWhiff';
  requiredControl: 'heavy' | 'throw';
  startedAt: number;
  deadlineAt: number;
}

/** How long the punish-confirm stays open, in ms. */
export const shimmyConfirmMs = 950;
export const introShimmyConfirmMs = 1200;

/** The punish-confirm a shimmy opens at `now`, or null when `cell` shows that it baited nothing. */
export function shimmyPromptFor(cell: Cell, levelId: string, now: number): ShimmyPrompt | null {
  const { observation } = cell;
  if (observation !== 'techWhiff' && observation !== 'parryWhiff' && observation !== 'reversalWhiff') return null;
  return {
    observation,
    requiredControl: observation === 'parryWhiff' ? 'throw' : 'heavy',
    startedAt: now,
    deadlineAt: now + (levelId === 'intro' ? introShimmyConfirmMs : shimmyConfirmMs),
  };
}

/** How a shimmy punish-confirm ended. `mark` is spread into the decision or drill record. */
export type ShimmyJudgement =
  | { confirmed: true; mark: { shimmyConfirmed: true } }
  | { confirmed: false; mark: { shimmyFailed: 'wrongButton' | 'late' } };

/** Judges the punish-confirm press. `control` is null when the deadline passed without one. */
export function judgeShimmyConfirm(
  requiredControl: ShimmyPrompt['requiredControl'],
  control: Control | null,
): ShimmyJudgement {
  if (control === requiredControl) return { confirmed: true, mark: { shimmyConfirmed: true } };
  return { confirmed: false, mark: { shimmyFailed: control === null ? 'late' : 'wrongButton' } };
}
