import { expect, test } from 'vitest';
import charset from '../public/fonts/charset.txt?raw';
import html from '../index.html?raw';

const sources = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

test('every non-ASCII character in the UI sources is in the subset fonts', () => {
  const covered = new Set(charset);
  const used = `${html}${Object.values(sources).join('')}`.match(/[^\x00-\x7f]/gu) ?? [];
  const missing = [...new Set(used)].filter((char) => !covered.has(char));

  expect(used.length).toBeGreaterThan(100);
  // Fix with: node scripts/subset-fonts.mjs <dir with the source TTFs>
  expect(missing).toEqual([]);
});
