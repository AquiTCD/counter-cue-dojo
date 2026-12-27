import type { Control } from '../input/gate';
import type { ShimmyPrompt } from './match';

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
