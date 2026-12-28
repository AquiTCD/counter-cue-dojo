#!/usr/bin/env node
// Runtime smoke test: drives a real (headless) browser through both first-run paths (skipping the
// tutorial: Title -> HowTo -> Setup -> a few seconds of play; completing it: every step, then HowTo -> Setup),
// plus a custom match through to its result, the interruptions of a match and of the drill, and the
// drill's refusal of a memory run on a set one choice beats, and the lesson's levels and forecast,
// and fails if the Pixi stage never renders, a path stalls, or the page logs any error. This is
// the check mise run check can't do on its own (tsc/vitest/vite build never execute in a browser).
//
// Needs a Chromium build cached locally: `pnpm exec playwright install chromium` once.
// Usage: node scripts/smoke.mjs [preview-url]

import { chromium } from 'playwright-core';

const url = process.argv[2] ?? 'http://127.0.0.1:4173/';

// Generous, since rendering is slow without a GPU: a healthy run never waits this long.
const waitMs = 30_000;
// A page stuck in a loop never answers `evaluate`, which has no timeout of its own.
const pathLimitMs = 240_000;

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
  page.setDefaultTimeout(waitMs);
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

// A custom match runs to its result, which says it is not recorded, offers no share and leads back to the
// custom screen. What was chosen there stays there.
async function customPath() {
  const page = await firstVisit();
  await click(page, 'スキップ');
  await click(page, 'わかった');
  await click(page, 'カスタム');
  await click(page, '達人');
  await click(page, '1本');
  await click(page, '30秒');
  await click(page, '始め');
  await click(page, '開始');
  // The match clock runs slower than real time when frames take too long.
  await page.getByText('カスタム：記録に残りません').waitFor({ timeout: 150_000 });
  const shares = await page.getByRole('button', { name: 'Xでシェア' }).count();
  const pressed = (name) => page.getByRole('button', { name, exact: true, pressed: true }).waitFor();
  await click(page, 'カスタム設定へ');
  await page.getByRole('heading', { name: 'カスタム稽古' }).waitFor();
  await pressed('達人');
  await pressed('30秒');
  await click(page, '戻る');
  await page.getByRole('heading', { name: '稽古の設定' }).waitFor();
  await pressed('初級');
  return shares === 0;
}

// Deleting the data takes the settings and the seen marks too: the next start offers the tutorial again.
async function deletePath() {
  const page = await firstVisit();
  await click(page, 'スキップ');
  await click(page, 'わかった');
  await click(page, '達人');
  await click(page, '戻る');
  await click(page, 'このアプリについて');
  await click(page, 'データをすべて削除');
  await Promise.all([page.waitForEvent('load'), click(page, '削除する')]);
  await page.getByText('稽古を始める').waitFor();
  const left = await page.evaluate(() => Object.keys(localStorage));
  if (left.length > 0) throw new Error(`left behind: ${left.join()}`);
  await page.getByText('稽古を始める').click();
  await click(page, 'スキップ');
  await click(page, 'わかった');
  await page.getByRole('button', { name: '初級', exact: true, pressed: true }).waitFor();

  // Data the app cannot use is offered for deletion instead of the app.
  await page.evaluate(() => localStorage.setItem('ccd.v1.history', '{oops'));
  await page.reload();
  await page.getByRole('heading', { name: 'データを一度削除してください' }).waitFor();
  await Promise.all([page.waitForEvent('load'), click(page, 'データをすべて削除')]);
  await page.getByText('稽古を始める').waitFor();
  return true;
}

const landscape = { width: 1000, height: 600 };
const portrait = { width: 600, height: 1000 };

const pausedTitle = (page) => page.getByRole('heading', { name: '一時停止中' });
// Headless pages never lose focus by themselves.
const blur = (page) => page.evaluate(() => void window.dispatchEvent(new Event('blur')));

/** Waits until what `selector` shows is no longer `before`: the screen's clock is running. */
const waitForChange = (page, selector, before) =>
  page.waitForFunction(([sel, old]) => document.querySelector(sel)?.outerHTML !== old, [selector, before]);
const markup = (page, selector) => page.locator(selector).evaluate((el) => el.outerHTML);

/** The pause must be up, hold the screen's clock still, and give it back on resume. */
async function resumeFromPause(page, clockSelector) {
  await pausedTitle(page).waitFor();
  const held = await markup(page, clockSelector);
  await page.waitForTimeout(1500);
  if ((await markup(page, clockSelector)) !== held) throw new Error(`${clockSelector} moved while paused`);
  await click(page, '再開する');
  await pausedTitle(page).waitFor({ state: 'detached' });
  await waitForChange(page, clockSelector, held);
}

async function matchPausePath() {
  const page = await firstVisit();
  await click(page, 'スキップ');
  await click(page, 'わかった');
  await click(page, '始め');
  await click(page, '開始');
  await waitForChange(page, '.clock-num', await markup(page, '.clock-num'));
  await blur(page);
  await resumeFromPause(page, '.clock-num');
  return true;
}

async function drillPausePath() {
  const page = await firstVisit();
  await click(page, 'スキップ');
  await click(page, 'わかった');
  await click(page, '戻る');
  await click(page, '打ち込みドリル');

  // Started upright, where the turn-your-device screen covers the button but Enter still presses it.
  await page.setViewportSize(portrait);
  await page.getByRole('button', { name: '打ち込み開始' }).press('Enter');
  await pausedTitle(page).waitFor();
  await page.setViewportSize(landscape);
  await resumeFromPause(page, '.drill-screen'); // turning back does not resume by itself
  await page.locator('.drill-result').waitFor(); // unanswered prompts time out, so the drill goes on

  await blur(page);
  await resumeFromPause(page, '.drill-screen');

  // Each tab starts a new run, which the interruptions must follow.
  const tab = (name) => page.getByRole('tab', { name, exact: true });
  const selected = (name) => page.getByRole('tab', { name, exact: true, selected: true }).waitFor();
  const freshRun = () => page.locator('.drill-stats').getByText('0/20', { exact: true }).waitFor();
  await tab('記憶連戦').click();
  await selected('記憶連戦');
  await freshRun();
  await blur(page);
  await pausedTitle(page).waitFor();
  await click(page, '再開する');
  await pausedTitle(page).waitFor({ state: 'detached' });
  await click(page, '開始');
  await page.locator('.drill-result').waitFor();
  await tab('型打ち').click();
  await selected('型打ち');
  await freshRun();
  await blur(page);
  await resumeFromPause(page, '.drill-screen');
  await page.locator('.drill-result').waitFor();
  return true;
}

// A set of habits one choice beats may be drilled as reflexes, but no way leads into a memory run on it.
async function drillSetPath() {
  const page = await firstVisit();
  await click(page, 'スキップ');
  await click(page, 'わかった');
  await click(page, '戻る');
  await click(page, '打ち込みドリル');
  await click(page, '初級（4種）');
  await click(page, 'ガード');
  await click(page, '最速暴れ');
  await click(page, '打ち込み開始');
  await page.getByRole('tab', { name: '記憶連戦', exact: true }).click();
  await page.getByText('1つの手で全部取れる組です').waitFor();
  if (await page.getByRole('button', { name: '打ち込み開始' }).isEnabled()) throw new Error('the blocked set can be started');

  await click(page, 'ガード'); // enough habits again
  await click(page, '打ち込み開始');
  await page.getByRole('tab', { name: '型打ち', exact: true }).click();
  await page.getByRole('tab', { name: '記憶連戦', exact: true }).click();
  await page.getByRole('tab', { name: '記憶連戦', exact: true, selected: true }).waitFor();
  return true;
}

// The lesson changes level on its own, explains the option tapped, and moves only when told to: nothing in it is drawn.
async function lessonPath() {
  const page = await firstVisit();
  await click(page, 'スキップ');
  await click(page, 'わかった');
  await click(page, '戻る');
  const saved = () => page.evaluate(() => localStorage.getItem('ccd.v1.settings'));
  const before = await saved();
  await page.getByRole('button', { name: '座学' }).click();
  await page.getByRole('tab', { name: '座学', exact: true }).click();
  const text = (selector) => page.locator(selector).innerText();
  for (const [name, habits, options] of [['中級', 6, 4], ['上級', 8, 4], ['達人', 8, 4], ['初級', 4, 3]]) {
    await click(page, name);
    await page.getByRole('button', { name, exact: true, pressed: true }).waitFor();
    await page.getByText('相手はこのレベルのふだんの割合で動く').waitFor();
    const rows = page.locator('button.quiz-row');
    const shown = [await page.locator('.quiz-row-head b').count(), await rows.count()];
    if (shown.join() !== [habits, options].join()) throw new Error(`${name} shows ${shown.join(' x ')}`);

    const opening = await text('.quiz-learn');
    await page.getByText('これを選んでおくと丸い').waitFor();
    await page.getByText('実戦のシミーは、相手の反応を見たあとか、行動の変化を先読み').waitFor();
    await page.locator('button.quiz-row:not(:has(.best))').first().click();
    await page.getByText('選んだ手').waitFor();
    await click(page, 'この割合に進む');
    await page.getByText('を通し続けた', { exact: false }).first().waitFor();
    const moved = await text('.quiz-table');
    await click(page, 'ふだんの割合に戻す');
    if ((await text('.quiz-learn')) !== opening) throw new Error(`${name} does not return to its opening`);
    await page.locator('button.quiz-row:not(:has(.best))').first().click();
    await click(page, 'この割合に進む');
    if ((await text('.quiz-table')) !== moved) throw new Error(`${name} gives a different forecast the second time`);
  }
  if ((await saved()) !== before) throw new Error('the lesson changed the match settings');
  return true;
}

/** Runs one path, naming it when it fails or never ends. */
async function run(path) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`still running after ${pathLimitMs / 1000}s`)), pathLimitMs);
  });
  try {
    return await Promise.race([path(), limit]);
  } catch (cause) {
    console.error(JSON.stringify({ consoleErrors, pageErrors }, null, 2));
    throw new Error(`SMOKE TEST FAILED in ${path.name}`, { cause });
  } finally {
    clearTimeout(timer);
  }
}

try {
  const skip = await run(skipPath);
  const completed = await run(completePath);
  const customUnrecorded = await run(customPath);
  const deleted = await run(deletePath);
  const matchPause = await run(matchPausePath);
  const drillPause = await run(drillPausePath);
  const drillSet = await run(drillSetPath);
  const lesson = await run(lessonPath);

  const result = { url, ...skip, completed, customUnrecorded, deleted, matchPause, drillPause, drillSet, lesson, consoleErrors, pageErrors };
  console.log(JSON.stringify(result, null, 2));

  const ok = customUnrecorded && skip.canvasCount > 0 && skip.svgFallbackCount === 0 && consoleErrors.length === 0 && pageErrors.length === 0;
  if (!ok) {
    console.error('SMOKE TEST FAILED: Pixi did not render cleanly (see fields above).');
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
