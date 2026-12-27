#!/usr/bin/env node
// Renders public/ogp.png (1200x630, the link card) from the title screen's art and the bundled fonts.
// Re-run `node scripts/subset-fonts.mjs` first if the Japanese copy here gains new characters.
//
// Usage: node scripts/make-ogp.mjs

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const publicDir = new URL('../public/', import.meta.url);
const asset = (path, type) => `data:${type};base64,${readFileSync(new URL(path, publicDir)).toString('base64')}`;
const face = (family, path, weight, type) =>
  `@font-face { font-family: '${family}'; font-weight: ${weight}; src: url(${asset(path, type)}); }`;

const html = `<!doctype html><meta charset="utf-8"><style>
${face('Yuji Syuku', 'fonts/yuji-syuku.woff2', 400, 'font/woff2')}
${face('Righteous', 'fonts/Righteous-Regular.ttf', 400, 'font/ttf')}
${face('Noto Sans JP', 'fonts/noto-sans-jp-900.woff2', 900, 'font/woff2')}
* { margin: 0; box-sizing: border-box; }
body { width: 1200px; height: 630px; overflow: hidden; position: relative; font-synthesis-weight: none;
  background: url(${asset('bg/dojo.webp', 'image/webp')}) center / cover; }
.scrim { position: absolute; inset: 0; background:
  radial-gradient(ellipse at 50% 46%, rgb(16 11 7 / 52%) 0%, rgb(10 7 4 / 84%) 100%); }
img { position: absolute; bottom: -34px; height: 450px; }
.me { left: -20px; opacity: .75; filter: drop-shadow(0 0 24px rgb(255 228 165 / 50%)); }
.foe { right: -20px; opacity: .75; filter: drop-shadow(0 0 24px rgb(212 42 30 / 65%)); }
.core { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 26px; }
.head { display: flex; align-items: center; gap: 18px; }
.badge { font: 400 30px 'Yuji Syuku'; padding: 2px 18px; border: 2px solid #ffe8c8; border-radius: 5px; background: #d42a1e; color: #fff6e8; transform: rotate(-3deg); }
.badge.alt { background: #163656; border-color: #ffd97a; transform: rotate(3deg); }
.ja { font: 400 54px 'Yuji Syuku'; letter-spacing: 8px; color: #ffd97a; text-shadow: 0 3px 8px #000; }
h1 { display: flex; flex-direction: column; align-items: center; font: 400 110px/1 'Righteous'; letter-spacing: 6px; white-space: nowrap; }
h1 span { background: linear-gradient(180deg, #fffdf5 0%, #ffe6a3 48%, #d4942b 82%, #8f1a0f 100%); background-clip: text; color: transparent;
  filter: drop-shadow(0 4px 0 #0c0906) drop-shadow(0 -2px 0 #0c0906) drop-shadow(4px 0 0 #0c0906) drop-shadow(-4px 0 0 #0c0906) drop-shadow(0 16px 30px rgb(0 0 0 / 85%)); }
h1 .sub { font-size: 62px; letter-spacing: 28px; padding-left: 28px; }
p { font: 900 40px 'Noto Sans JP'; color: #fff6e8; letter-spacing: 3px; text-shadow: 0 3px 10px #000; }
</style>
<div class="scrim"></div>
<img class="me" src="${asset('sprites/ink/stand.png', 'image/png')}" alt="">
<img class="foe" src="${asset('sprites/foe/stand.png', 'image/png')}" alt="">
<div class="core">
  <div class="head"><span class="badge">看・究</span><span class="ja">カンキュー道場</span><span class="badge alt">緩急</span></div>
  <h1><span>COUNTER-CUE</span><span class="sub">DOJO</span></h1>
  <p>格ゲーの読み合いを鍛える</p>
</div>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: fileURLToPath(new URL('ogp.png', publicDir)) });
} finally {
  await browser.close();
}
