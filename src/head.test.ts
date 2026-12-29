import { expect, test } from 'vitest';
import html from '../index.html?raw';

const attribute = (tag: RegExp) => html.match(tag)?.[1];
const content = (key: string) =>
  attribute(new RegExp(`<meta (?:name|property)="${key}" content="([^"]*)"`));

const TITLE = '格ゲーの読み合い練習｜カンキュー道場 COUNTER-CUE';

test('the title and link card say what the app is for', () => {
  expect(attribute(/<title>([^<]*)<\/title>/)).toBe(TITLE);
  expect(content('og:title')).toBe(TITLE);
  expect(content('description')).toContain('読み合い');
  expect(content('og:description')).toBe(content('description'));
  expect(attribute(/<link rel="canonical" href="([^"]*)"/)).toBe(content('og:url'));
});

test('the name under a home screen icon stays short', () => {
  expect(content('apple-mobile-web-app-title')).toBe('COUNTER-CUE');
});

test('the structured data describes a free web app', () => {
  const data = JSON.parse(attribute(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/) ?? '{}');
  expect(data).toMatchObject({ '@type': 'WebApplication', offers: { price: '0' } });
  expect(data.description).toBe(content('description'));
});

test('the page has readable text before the script runs', () => {
  const root = attribute(/<div id="root">([\s\S]*?)<\/body>/);
  expect(root).toContain('<h1>格ゲーの読み合い練習</h1>');
  expect(root).toContain('起き攻め');
});
