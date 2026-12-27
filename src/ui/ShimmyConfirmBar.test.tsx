import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ShimmyConfirmBar } from './ShimmyConfirmBar';

const prompt = { observation: 'parryWhiff', requiredControl: 'throw', startedAt: 1000, deadlineAt: 2000 } as const;
const render = (now: number) => renderToStaticMarkup(createElement(ShimmyConfirmBar, { prompt, now }));

describe('ShimmyConfirmBar', () => {
  it('draws the time left with the styled limit bar', () => {
    const html = render(1250);
    expect(html).toContain('class="limit-track"');
    expect(html).toContain('class="limit-fill" style="width:75%"');
    expect(html).toContain('パリィ空振り！');
  });

  it('keeps the fill within the track', () => {
    expect(render(900)).toContain('width:100%');
    expect(render(2400)).toContain('width:0%');
  });
});
