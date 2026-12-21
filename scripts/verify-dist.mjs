#!/usr/bin/env node
// Guard the production build: required PWA/assets exist, assets are relative to /Spotlight/,
// and the built app references no remote scripts, styles, fonts or images.
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const errors = [];

async function exists(rel) {
  try {
    const info = await stat(path.join(root, rel));
    return info.isFile() && info.size > 0;
  } catch {
    return false;
  }
}

async function walk(dir, acc = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, acc);
    else acc.push(full);
  }
  return acc;
}

async function main() {
  const required = [
    'index.html',
    'sw.js',
    'manifest.webmanifest',
    'icons/icon.svg',
    'icons/icon-192.png',
    'icons/icon-512.png',
  ];
  for (const rel of required) {
    if (!(await exists(rel))) errors.push(`dist/${rel} is missing or empty`);
  }

  let html = '';
  try {
    html = await readFile(path.join(root, 'index.html'), 'utf8');
  } catch {
    errors.push('dist/index.html is unreadable');
  }
  if (html) {
    const refs = Array.from(html.matchAll(/(?:src|href)="([^"]+)"/g)).map((match) => match[1]);
    for (const ref of refs) {
      if (/^(https?:)?\/\//i.test(ref)) errors.push(`Remote asset reference in index.html: ${ref}`);
      if (ref.startsWith('/assets/') || ref.startsWith('/icons/') || ref.startsWith('/manifest')) {
        errors.push(`Asset reference is not base-relative for /Spotlight/: ${ref}`);
      }
      if (/^(\.\/)?assets\//.test(ref) && !(await exists(ref.replace(/^\.\//, '')))) {
        errors.push(`Referenced bundle is missing: ${ref}`);
      }
    }
    if (!html.includes('Content-Security-Policy')) errors.push('CSP meta tag missing from index.html');
  }

  let manifest = null;
  try {
    manifest = JSON.parse(await readFile(path.join(root, 'manifest.webmanifest'), 'utf8'));
  } catch {
    errors.push('manifest.webmanifest is not valid JSON');
  }
  if (manifest) {
    if (!manifest.name || !manifest.short_name || !manifest.start_url || !manifest.display) errors.push('Manifest is missing required fields');
    const icons = (manifest.icons || []).map((icon) => icon.src);
    for (const size of ['192x192', '512x512']) {
      if (!(manifest.icons || []).some((icon) => icon.sizes === size && icons.includes(icon.src))) errors.push(`Manifest has no ${size} icon`);
    }
    for (const icon of icons) {
      if (!(await exists(icon))) errors.push(`Manifest icon missing from dist: ${icon}`);
    }
    for (const shot of manifest.screenshots || []) {
      if (!(await exists(shot.src))) errors.push(`Manifest screenshot missing from dist: ${shot.src}`);
    }
  }

  const sw = await readFile(path.join(root, 'sw.js'), 'utf8').catch(() => '');
  if (sw) {
    try {
      // Syntax-check the worker as a classic script.
      new Function(sw);
    } catch (error) {
      errors.push(`sw.js has a syntax error: ${String(error)}`);
    }
    if (/https?:\/\//.test(sw)) errors.push('sw.js must not reference remote origins');
  }

  const files = await walk(root);
  for (const file of files) {
    if (!/\.(js|css|html)$/.test(file)) continue;
    const text = await readFile(file, 'utf8');
    const remote = text.match(/https?:\/\/[^\s"'<>)]+/g) || [];
    for (const url of remote) {
      if (url.startsWith('http://www.w3.org/') || url.startsWith('https://react.dev/') || url.startsWith('https://github.com/purysho/Spotlight')) continue;
      errors.push(`Remote URL in ${path.relative(root, file)}: ${url}`);
    }
  }

  if (errors.length > 0) {
    console.error(`Dist verification failed:\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  console.log(`Dist verified: ${files.length} files, PWA assets present, no remote runtime assets.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
