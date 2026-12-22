#!/usr/bin/env node
// Capture genuine README/marketing screenshots from the production build via Playwright.
// Requires `npm run build` first (serves dist/ through scripts/serve-dist.mjs).
// Output: public/screenshots/{classes,session,stage,history,zh-hans,mobile}.jpg
// Only fictional demo classes are used; no real pupil data is involved.
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public', 'screenshots');
const port = Number(process.env.SPOTLIGHT_SCREENSHOT_PORT || 4187);
const base = `http://127.0.0.1:${port}/Spotlight/`;
// PLAYWRIGHT_CHROMIUM_PATH lets CI or a sandbox point at a preinstalled Chromium; otherwise Playwright's own build is used.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined;

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // retry
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Server did not become ready at ${url}`);
}

const contextOptions = (viewport) => ({ viewport, deviceScaleFactor: 1, reducedMotion: 'reduce' });

async function main() {
  await mkdir(outDir, { recursive: true });
  const server = spawn(process.execPath, [path.join(root, 'scripts', 'serve-dist.mjs'), '--port', String(port)], { stdio: 'ignore' });
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  try {
    await waitForServer(base);

    // --- Desktop walk-through (1440x900) -----------------------------------------------
    const desktop = await browser.newContext(contextOptions({ width: 1440, height: 900 }));
    const page = await desktop.newPage();
    const shot = async (name, target = page) => {
      await target.screenshot({ path: path.join(outDir, name), type: 'jpeg', quality: 80 });
      console.log(`Captured public/screenshots/${name}`);
    };

    // 1. Classes: the private workspace on first load, with the fictional demo classes on offer.
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    await shot('classes.jpg');

    // 2. Session: open the 24-pupil demo and draw, leaving the selection pending.
    await page.getByTestId('open-demo-24').click();
    await page.waitForFunction(() => location.hash.startsWith('#/session'), null, { timeout: 8000 });
    await page.getByTestId('draw-button').waitFor({ state: 'visible' });
    await page.waitForTimeout(400);
    await page.getByTestId('draw-button').click();
    await page.getByTestId('pending-panel').waitFor({ state: 'visible' });
    await page.waitForTimeout(350);
    await shot('session.jpg');

    // Record the first outcome, then draw again so the stage has a name to show.
    await page.getByRole('button', { name: /^Invited/ }).click();
    await page.getByTestId('pending-panel').waitFor({ state: 'hidden' });
    await page.getByTestId('draw-button').click();
    await page.getByTestId('pending-panel').waitFor({ state: 'visible' });

    // 3. Stage: single-screen projector view (public payload only).
    await page.getByRole('button', { name: 'Use this screen as stage' }).first().click();
    await page.getByTestId('projector-view').waitFor({ state: 'visible' });
    await page.waitForTimeout(700);
    await shot('stage.jpg');

    // Leave the stage: Escape shows the neutral cover first, then teacher controls return.
    await page.keyboard.press('Escape');
    await page.getByTestId('neutral-cover').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Show teacher controls' }).click();
    await page.getByTestId('pending-panel').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Cancel draw' }).click();
    await page.getByTestId('pending-panel').waitFor({ state: 'hidden' });

    // 4. Simplified Chinese UI with a live pending draw (language switch persists).
    await page.getByTestId('locale-select').selectOption('zh-Hans');
    await page.waitForTimeout(350);
    await page.getByTestId('draw-button').click();
    await page.getByTestId('pending-panel').waitFor({ state: 'visible' });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(350);
    await shot('zh-hans.jpg');
    await page.getByTestId('locale-select').selectOption('en-GB');
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: 'Cancel draw' }).click();
    await page.getByTestId('pending-panel').waitFor({ state: 'hidden' });

    // 5. Private history: end the session with "keep a private summary" ticked, then open the summary.
    await page.getByRole('button', { name: 'End session', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor({ state: 'visible' });
    await dialog.getByRole('checkbox').check();
    await dialog.getByRole('button', { name: 'End session', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => location.hash.startsWith('#/classes'), null, { timeout: 8000 });
    // Let the "Session ended and saved privately" toast clear so it does not cover the summary.
    await page.getByTestId('toast').waitFor({ state: 'hidden', timeout: 9000 }).catch(() => undefined);
    await page.getByRole('link', { name: 'History' }).first().click();
    await page.getByRole('heading', { name: 'Private history' }).waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'View summary' }).first().click();
    await page.waitForTimeout(600);
    await shot('history.jpg');
    await desktop.close();

    // --- Mobile walk-through (390x844) ---------------------------------------------------
    const mobile = await browser.newContext(contextOptions({ width: 390, height: 844 }));
    const mob = await mobile.newPage();
    await mob.goto(base, { waitUntil: 'networkidle' });
    await mob.getByTestId('open-demo-24').click();
    await mob.waitForFunction(() => location.hash.startsWith('#/session'), null, { timeout: 8000 });
    await mob.getByTestId('draw-button').waitFor({ state: 'visible' });
    await mob.waitForTimeout(400);
    await mob.getByTestId('draw-button').click();
    await mob.getByTestId('pending-panel').waitFor({ state: 'visible' });
    await mob.waitForTimeout(350);
    await mob.screenshot({ path: path.join(outDir, 'mobile.jpg'), type: 'jpeg', quality: 80 });
    console.log('Captured public/screenshots/mobile.jpg');
    await mobile.close();
  } finally {
    await browser.close().catch(() => {});
    server.kill('SIGTERM');
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
