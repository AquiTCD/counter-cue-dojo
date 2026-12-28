import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Summary } from '../core/summary';
import { Result } from './screens';

// The links read the browser's connection state, which a static render has none of.
vi.mock('./links', () => ({ useOnline: () => true, PrLink: () => null, FeedbackLink: () => null }));

const summary: Summary = {
  readRate: 0.75,
  neutralRate: 0.9,
  voided: false,
  interruptedTooOften: false,
  official: true,
  foresights: 3,
  score: 7904,
  slots: [],
};
const nothing = () => {};
const render = (over: Partial<Summary> = {}, props: Partial<ComponentProps<typeof Result>> = {}) =>
  renderToStaticMarkup(
    createElement(Result, {
      summary: { ...summary, ...over },
      previousBest: null,
      share: null,
      custom: false,
      revisit: true,
      onAgain: nothing,
      onTitle: nothing,
      onRecords: nothing,
      ...props,
    }),
  );

describe('Result', () => {
  it('leads with the read rate and shows the foresights that landed and the score beside it', () => {
    const html = render();
    expect(html).toMatch(/result-stat primary.*読み率.*75%/);
    expect(html).toMatch(/先読み成功回数<\/dt><dd>3回/);
    expect(html).toMatch(/得点<\/dt><dd>7,904/);
    expect(html.indexOf('75%')).toBeLessThan(html.indexOf('先読み成功回数'));
  });

  it('shows the same figures for custom, reference and voided matches', () => {
    for (const html of [
      render({}, { custom: true }),
      render({ official: false }),
      render({ official: false, voided: true }),
      render({ foresights: 0, score: 0, readRate: null }),
    ]) {
      expect(html).toContain('先読み成功回数');
      expect(html).toContain('得点');
    }
    expect(render({ foresights: 0 })).toMatch(/先読み成功回数<\/dt><dd>0回/);
  });

  it('shares through a button, as content blockers hide links to the post page', () => {
    const html = render({}, { share: { text: 't', url: 'https://x.com/intent/tweet?text=t' } });
    expect(html).toMatch(/<button[^>]*aria-label="Xでシェア"/);
    expect(html).not.toContain('x.com/intent');
  });

  it('offers a rematch, or the custom screen after a custom match', () => {
    expect(render()).toContain('もう一度');
    const custom = render({}, { custom: true });
    expect(custom).toContain('カスタム設定へ');
    expect(custom).not.toContain('もう一度');
  });
});
