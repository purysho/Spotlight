#!/usr/bin/env node
// Render scripts/hero.html to public/icons/social-preview.png (1600x900) with Playwright Chromium.
// The rendered PNG is committed with the repository, so this only needs re-running when the artwork changes.
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public', 'icons', 'social-preview.png');
// PLAYWRIGHT_CHROMIUM_PATH lets CI or a sandbox point at a preinstalled Chromium; otherwise Playwright's own build is used.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || (existsSync('/usr/bin/chromium-headless-shell') ? '/usr/bin/chromium-headless-shell' : undefined);

const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  await page.goto(pathToFileURL(path.join(root, 'scripts', 'hero.html')).href, { waitUntil: 'load' });
  await page.waitForTimeout(250);
  await page.screenshot({ path: out, type: 'png' });
  console.log(`Hero rendered: ${path.relative(root, out)} (1600x900)`);
} finally {
  await browser.close().catch(() => {});
}
