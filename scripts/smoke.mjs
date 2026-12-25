#!/usr/bin/env node
// Runtime smoke test: drives a real (headless) browser through Title -> HowTo -> Setup -> a few
// seconds of play, and fails if the Pixi stage never renders or the page logs any error. This is
// the check mise run check can't do on its own (tsc/vitest/vite build never execute in a browser).
//
// Needs a Chromium build cached locally: `pnpm exec playwright install chromium` once.
// Usage: node scripts/smoke.mjs <preview-url>

import { chromium } from 'playwright-core';

const url = process.argv[2] ?? 'http://localhost:4321/';

const consoleErrors = [];
const pageErrors = [];

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.getByText('稽古を始める').click();
  await page.waitForTimeout(300);
  const howTo = page.getByText('わかった');
  if (await howTo.isVisible().catch(() => false)) {
    await howTo.click(); // first-time HowTo screen, before Setup
    await page.waitForTimeout(300);
  }
  await page.getByText('始め', { exact: true }).click();
  await page.waitForTimeout(3000); // well into neutral, several task cycles

  const canvasCount = await page.locator('.pixi-stage canvas').count();
  const svgFallbackCount = await page.locator('svg.fighter').count();

  const result = { url, canvasCount, svgFallbackCount, consoleErrors, pageErrors };
  console.log(JSON.stringify(result, null, 2));

  const ok = canvasCount > 0 && svgFallbackCount === 0 && consoleErrors.length === 0 && pageErrors.length === 0;
  if (!ok) {
    console.error('SMOKE TEST FAILED: Pixi did not render cleanly (see fields above).');
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
