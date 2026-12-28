import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';
import { CrashGuard, DataReset } from './DataReset';

// The toast talks to the service worker, which a static render has none of.
vi.mock('./UpdateToast', () => ({ UpdateToast: () => null }));

test('unusable data asks for the deletion and names what is lost', () => {
  const html = renderToStaticMarkup(createElement(DataReset));
  expect(html).toContain('データを一度削除してください');
  expect(html).toContain('データをすべて削除');
  expect(html).toContain('成績も設定もすべて消えます');
  expect(html).not.toContain('再読み込み');
});

test('a crash offers a plain reload before the deletion', () => {
  expect(CrashGuard.getDerivedStateFromError()).toEqual({ crashed: true });
  const html = renderToStaticMarkup(createElement(DataReset, { crashed: true }));
  expect(html).toContain('データを一度削除してください');
  expect(html.indexOf('再読み込み</button>')).toBeGreaterThan(0);
  expect(html.indexOf('再読み込み</button>')).toBeLessThan(html.indexOf('データをすべて削除'));
});
