#!/usr/bin/env node
// Runtime smoke test: drives a real (headless) browser through both first-run paths (skipping the
// tutorial: Title -> HowTo -> Setup -> a few seconds of play; completing it: every step, then HowTo -> Setup),
// plus a custom match through to its result,
// and fails if the Pixi stage never renders, a path stalls, or the page logs any error. This is
// the check mise run check can't do on its own (tsc/vitest/vite build never execute in a browser).
//
// Needs a Chromium build cached locally: `pnpm exec playwright install chromium` once.
// Usage: node scripts/smoke.mjs [preview-url]

import { chromium } from 'playwright-core';

const url = process.argv[2] ?? 'http://127.0.0.1:4173/';

const consoleErrors = [];
const pageErrors = [];

const browser = await chromium.launch();

// Each path gets its own context, so both start as a first-time visitor.
async function firstVisit() {
  const context = await browser.newContext({ viewport: { width: 1000, height: 600 } });
  const page = await context.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  page.setDefaultTimeout(10_000);
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.getByText('稽古を始める').click();
  return page;
}

const click = (page, name) => page.getByRole('button', { name, exact: true }).click();

async function skipPath() {
  const page = await firstVisit();
  await click(page, 'スキップ');
  await click(page, 'わかった');
  await click(page, '戻る');
  await click(page, '成績'); // nothing recorded yet
  await page.getByText('まだ記録がありません。').waitFor();
  await click(page, 'もどる');
  await page.getByText('稽古を始める').click();
  await click(page, '始め');
  await click(page, '開始');
  await page.waitForTimeout(3000); // well into neutral, several task cycles
  const canvasCount = await page.locator('.pixi-stage canvas').count();
  const svgFallbackCount = await page.locator('svg.fighter').count();
  return { canvasCount, svgFallbackCount };
}

async function completePath() {
  const page = await firstVisit();
  await click(page, 'はじめる');
  await page.locator('.controls:not(.locked)').waitFor(); // the opening cut-in
  await page.keyboard.press('j'); // a wrong input stays on the step and explains
  await page.locator('.tutorial-hint').waitFor();
  await page.keyboard.press('u');
  await click(page, '次へ');
  await page.keyboard.press('j');
  await click(page, '次へ');
  await page.keyboard.press('j'); // the same throw again gets teched
  await click(page, '次へ');
  await page.keyboard.press('a');
  await page.keyboard.press('i');
  await click(page, '次へ');
  await click(page, '次へ'); // on to the second half
  await page.keyboard.down('s');
  await page.keyboard.press('i');
  await page.keyboard.up('s');
  await page.keyboard.press('k');
  await click(page, '次へ');
  await page.keyboard.press('u'); // rush stop
  await click(page, '次へ');
  await page.keyboard.press('k');
  await click(page, '次へ');
  await page.keyboard.press('a'); // step back, then punish
  await page.keyboard.press('i');
  await click(page, '次へ');
  await page.keyboard.press('k');
  await click(page, '次へ');
  await click(page, '次へ'); // on to the pokes
  await page.keyboard.press('u');
  await click(page, '次へ');
  await page.keyboard.press('k');
  await click(page, '次へ');
  await page.keyboard.press('i');
  await click(page, '次へ');
  await page.keyboard.press('k');
  await click(page, '次へ');
  await click(page, '稽古へ進む');
  await click(page, 'わかった'); // completing the tutorial does not stand in for the how-to
  await page.getByText('稽古の設定').waitFor();
  // Offered once: the next start goes straight to setup.
  await click(page, '戻る');
  await page.getByText('稽古を始める').click();
  await page.getByText('稽古の設定').waitFor();
  return true;
}

// A custom match runs to its result, which says it is not recorded and offers no share.
async function customPath() {
  const page = await firstVisit();
  await click(page, 'スキップ');
  await click(page, 'わかった');
  await click(page, 'カスタム');
  await click(page, '1本');
  await click(page, '30秒');
  await click(page, '始め');
  await click(page, '開始');
  await page.getByText('カスタム：記録に残りません').waitFor({ timeout: 90_000 });
  return (await page.getByRole('link', { name: 'Xでシェア' }).count()) === 0;
}

try {
  const skip = await skipPath();
  const completed = await completePath();
  const customUnrecorded = await customPath();

  const result = { url, ...skip, completed, customUnrecorded, consoleErrors, pageErrors };
  console.log(JSON.stringify(result, null, 2));

  const ok = customUnrecorded && skip.canvasCount > 0 && skip.svgFallbackCount === 0 && consoleErrors.length === 0 && pageErrors.length === 0;
  if (!ok) {
    console.error('SMOKE TEST FAILED: Pixi did not render cleanly (see fields above).');
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
