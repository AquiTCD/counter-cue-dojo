import { describe, expect, it } from 'vitest';
import { introShimmyConfirmMs, judgeShimmyConfirm, shimmyConfirmMs, shimmyPromptFor } from './shimmy';

describe('shimmyPromptFor', () => {
  it('asks for a throw against a parry and for heavy against the other baits', () => {
    const required = (observation: string) => shimmyPromptFor({ grade: 'big', observation }, 'middle', 0)?.requiredControl;
    expect(['parryWhiff', 'techWhiff', 'reversalWhiff'].map(required)).toEqual(['throw', 'heavy', 'heavy']);
  });

  it('opens nothing when the shimmy baited nothing', () => {
    expect(shimmyPromptFor({ grade: 'none', observation: 'blocked' }, 'middle', 0)).toBeNull();
  });

  it('gives the intro level longer', () => {
    const open = (levelId: string) => shimmyPromptFor({ grade: 'big', observation: 'techWhiff' }, levelId, 100);
    expect(open('intro')).toMatchObject({ startedAt: 100, deadlineAt: 100 + introShimmyConfirmMs });
    expect(open('expert')).toMatchObject({ startedAt: 100, deadlineAt: 100 + shimmyConfirmMs });
  });
});

describe('judgeShimmyConfirm', () => {
  it('confirms when the required button is pressed', () => {
    expect(judgeShimmyConfirm('heavy', 'heavy')).toEqual({ confirmed: true, mark: { shimmyConfirmed: true } });
    expect(judgeShimmyConfirm('throw', 'throw')).toEqual({ confirmed: true, mark: { shimmyConfirmed: true } });
  });

  it('fails as wrongButton when another button is pressed', () => {
    const wrong = { confirmed: false, mark: { shimmyFailed: 'wrongButton' } };
    expect(judgeShimmyConfirm('heavy', 'throw')).toEqual(wrong);
    expect(judgeShimmyConfirm('throw', 'light')).toEqual(wrong);
  });

  it('fails as late when nothing was pressed before the deadline', () => {
    expect(judgeShimmyConfirm('heavy', null)).toEqual({ confirmed: false, mark: { shimmyFailed: 'late' } });
  });
});
