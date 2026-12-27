import { describe, expect, it } from 'vitest';
import { judgeShimmyConfirm } from './shimmy';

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
