import { describe, expect, test } from 'vitest';
import { buildShare, shareLines } from './share';

const run = { levelLabel: '中級', readRate: 0.78, voided: false, official: true };
const first = () => 0;

describe('buildShare', () => {
  test('builds the post text', () => {
    expect(buildShare(run, first)!.text).toBe(
      [
        '格ゲーの読み合いを鍛える カンキュー道場',
        '中級稽古の結果',
        '読み率78%',
        '伸びしろ、まだ半分。',
        '',
        'https://counter-cue.solunita.net',
        '#カンキュー道場 #COUNTER_CUE_DOJO',
      ].join('\n'),
    );
  });

  test('puts the whole text in an X intent URL', () => {
    const share = buildShare(run, first)!;
    const url = new URL(share.url);
    expect(url.origin + url.pathname).toBe('https://x.com/intent/tweet');
    expect(url.searchParams.get('text')).toBe(share.text);
  });

  test('marks an unofficial run on the second line', () => {
    expect(buildShare({ ...run, official: false }, first)!.text.split('\n')[1]).toBe('中級稽古の結果（参考記録）');
  });

  test('offers nothing for a voided run or without a read rate', () => {
    expect(buildShare({ ...run, voided: true }, first)).toBeNull();
    expect(buildShare({ ...run, readRate: null }, first)).toBeNull();
  });

  test.each([
    [1, 'high'],
    [0.8, 'high'],
    [0.796, 'high'], // shown as 80%
    [0.79, 'middle'],
    [0.5, 'middle'],
    [0.49, 'low'],
    [0, 'low'],
  ] as const)('read rate %s picks a %s line', (readRate, tier) => {
    for (const [i, expected] of shareLines[tier].entries()) {
      const rng = () => (i + 0.5) / shareLines[tier].length;
      expect(buildShare({ ...run, readRate }, rng)!.text.split('\n')[3]).toBe(expected);
    }
  });
});
