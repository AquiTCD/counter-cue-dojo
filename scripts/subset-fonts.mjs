#!/usr/bin/env node
// Builds the self-hosted Japanese fonts, cut down to the characters the app actually shows.
// Re-run after adding UI text; src/fonts.test.ts fails until you do.
//
// Usage: node scripts/subset-fonts.mjs <dir with the original TTFs from google/fonts/ofl>
//   YujiSyuku-Regular.ttf, NotoSansJP-var.ttf (NotoSansJP[wght].ttf renamed)
// Righteous has a Reserved Font Name, so it is committed untouched instead of being subset here.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { create } from 'fontkit';
import subsetFont from 'subset-font';

const sourceDir = process.argv[2];
if (!sourceDir) throw new Error('usage: node scripts/subset-fonts.mjs <ttf dir>');

const root = new URL('..', import.meta.url).pathname;
const out = join(root, 'public/fonts');

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => String.fromCodePoint(from + i));
const sources = readdirSync(join(root, 'src'), { recursive: true })
  .filter((path) => /\.(tsx?|css)$/.test(path) && !/\.test\.tsx?$/.test(path))
  .map((path) => readFileSync(join(root, 'src', path), 'utf8'));
sources.push(readFileSync(join(root, 'index.html'), 'utf8'));

// ASCII, CJK punctuation, all kana and full-width forms are always kept, so small copy edits are safe.
const always = [...range(0x20, 0x7e), ...range(0x3000, 0x30ff), ...range(0xff01, 0xff5e)];
const used = sources.join('').match(/[^\x00-\x7f]/gu) ?? [];
const charset = [...new Set([...always, ...used])].sort().join('');

// The body face must really hold every character the UI uses: subsetting silently drops unknown ones.
const body = create(readFileSync(join(sourceDir, 'NotoSansJP-var.ttf')));
const absent = [...new Set(used)].filter((char) => !body.hasGlyphForCodePoint(char.codePointAt(0)));
if (absent.length > 0) throw new Error(`Noto Sans JP has no glyph for: ${absent.join(' ')}`);

const faces = [
  ['YujiSyuku-Regular.ttf', 'yuji-syuku.woff2'],
  ['NotoSansJP-var.ttf', 'noto-sans-jp-700.woff2', { wght: 700 }],
  ['NotoSansJP-var.ttf', 'noto-sans-jp-900.woff2', { wght: 900 }],
];
for (const [source, target, variationAxes] of faces) {
  const font = await subsetFont(readFileSync(join(sourceDir, source)), charset, {
    targetFormat: 'woff2',
    variationAxes,
  });
  writeFileSync(join(out, target), font);
  console.log(`${target}: ${(font.length / 1024).toFixed(0)} KiB`);
}
writeFileSync(join(out, 'charset.txt'), charset);
console.log(`${[...charset].length} characters`);
