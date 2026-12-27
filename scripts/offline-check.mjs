#!/usr/bin/env node
// One online visit, then a reload with the network cut: the app must still render with all three
// fonts, and the first visit must not be announced as an update.
//
// Usage: node scripts/offline-check.mjs <url>   (needs a secure origin or localhost)

import { chromium } from 'playwright-core';

const url = process.argv[2] ?? 'http://127.0.0.1:4173/';
const faces = ["400 16px 'Yuji Syuku'", "700 16px 'Noto Sans JP'", "900 16px 'Noto Sans JP'", "400 16px 'Righteous'"];

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 844, height: 390 } });
  await context.addInitScript(() => {
    window.__sawUpdateToast = false;
    new MutationObserver(() => {
      if (document.querySelector('.update-toast')) window.__sawUpdateToast = true;
    }).observe(document, { childList: true, subtree: true });
  });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  const sawUpdateToast = await page.evaluate(() => window.__sawUpdateToast);

  await context.setOffline(true);
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.reload({ waitUntil: 'load' });
  await page.getByText('稽古を始める').waitFor();
  // load() resolves with the faces it could fetch and rejects when a file is unreachable.
  const missingFonts = await page.evaluate(async (list) => {
    const missing = [];
    for (const face of list) {
      const loaded = await document.fonts.load(face, '稽古A').catch(() => []);
      if (loaded.length === 0) missing.push(face);
    }
    return missing;
  }, faces);

  const result = { url, sawUpdateToast, missingFonts, errors };
  console.log(JSON.stringify(result, null, 2));
  if (sawUpdateToast || missingFonts.length > 0 || errors.length > 0) process.exitCode = 1;
} finally {
  await browser.close();
}
