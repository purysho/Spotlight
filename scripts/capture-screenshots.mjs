#!/usr/bin/env node
// Capture real product screenshots from the production build for README and marketing.
// Requires `npm run build` first. Output: marketing/screenshots/*.jpg
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'marketing', 'screenshots');
const port = 4187;
const base = `http://127.0.0.1:${port}/Spotlight/`;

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

async function main() {
  await mkdir(outDir, { recursive: true });
  const server = spawn(process.execPath, [path.join(root, 'scripts', 'serve-dist.mjs'), '--port', String(port)], { stdio: 'ignore' });
  const browser = await chromium.launch({ headless: true });
  try {
    await waitForServer(base);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const shot = async (name, target = page, fullPage = false) => {
      await target.screenshot({ path: path.join(outDir, name), type: 'jpeg', quality: 74, fullPage });
      console.log(`Captured marketing/screenshots/${name}`);
    };

    await page.goto(base, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    await shot('01-classes.jpg');

    await page.getByTestId('open-demo-24').click();
    await page.waitForFunction(() => location.hash.startsWith('#/session'), null, { timeout: 8000 });
    await page.waitForTimeout(400);
    await shot('02-session-ready.jpg');

    await page.getByTestId('draw-button').click();
    await page.getByTestId('pending-panel').waitFor({ state: 'visible' });
    await page.waitForTimeout(350);
    await shot('03-session-pending.jpg');

    await page.getByRole('button', { name: /^Invited/ }).click();
    await page.getByTestId('pending-panel').waitFor({ state: 'hidden' });
    await page.getByTestId('draw-button').click();
    await page.getByTestId('pending-panel').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Use this screen as stage' }).first().click();
    await page.getByTestId('projector-view').waitFor({ state: 'visible' });
    await page.waitForTimeout(700);
    await shot('04-projector-stage.jpg');

    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Show teacher controls' }).click();
    await page.getByRole('button', { name: 'Cancel draw' }).click();
    await page.getByTestId('pending-panel').waitFor({ state: 'hidden' });
    await page.getByRole('link', { name: 'Classes' }).first().click();
    await page.getByRole('button', { name: 'Open class' }).click();
    const skills = page.locator('.skills-panel');
    await skills.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await shot('05-skill-progress.jpg', skills);
  } finally {
    await browser.close();
    server.kill('SIGTERM');
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
