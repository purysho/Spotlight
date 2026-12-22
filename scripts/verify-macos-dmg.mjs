#!/usr/bin/env node
// Verify a packaged macOS DMG without launching the app inside it.
//
// The Apple Silicon DMG is cross-packaged on the Intel macOS runner because
// GitHub's hosted arm64 macOS pool is capacity-constrained, so that build
// cannot be launch-smoked on its own runner. This script mounts the image and
// checks the bundle instead: one .app, matching version and expected Mach-O arch.
//
// Usage: node scripts/verify-macos-dmg.mjs <dmg> <expected-arch> [expected-version]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dmg = path.resolve(process.argv[2] ?? 'dist-desktop/Spotlight-macOS-arm64.dmg');
const expectedArch = process.argv[3] ?? 'arm64';
const expectedVersion = process.argv[4] ?? JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const MIN_BYTES = 20 * 1024 * 1024;

function run(command, args) {
  return execFileSync(command, args, { encoding: 'utf8' }).trim();
}

function verify() {
  if (!existsSync(dmg)) throw new Error(`DMG not found: ${dmg}`);
  const size = statSync(dmg).size;
  if (size < MIN_BYTES) throw new Error(`DMG is unexpectedly small: ${size} bytes (expected at least ${MIN_BYTES})`);

  const mountPoint = mkdtempSync(path.join(os.tmpdir(), 'spotlight-dmg-'));
  let attached = false;
  try {
    run('hdiutil', ['attach', '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', mountPoint, dmg]);
    attached = true;

    const apps = readdirSync(mountPoint).filter((name) => name.endsWith('.app'));
    if (apps.length !== 1) throw new Error(`expected exactly one .app in the DMG, found: ${apps.join(', ') || 'none'}`);
    const appName = apps[0];
    const infoPlist = path.join(mountPoint, appName, 'Contents', 'Info.plist');
    if (!existsSync(infoPlist)) throw new Error(`${appName} has no Contents/Info.plist`);

    const bundleVersion = run('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', infoPlist]);
    if (bundleVersion !== expectedVersion) throw new Error(`${appName} version ${bundleVersion} does not match package.json ${expectedVersion}`);

    const executableName = run('plutil', ['-extract', 'CFBundleExecutable', 'raw', infoPlist]);
    const executable = path.join(mountPoint, appName, 'Contents', 'MacOS', executableName);
    if (!existsSync(executable)) throw new Error(`${appName} has no executable at Contents/MacOS/${executableName}`);

    const arches = run('lipo', ['-archs', executable]).split(/\s+/).filter(Boolean);
    if (arches.length !== 1 || arches[0] !== expectedArch) {
      throw new Error(`${executableName} architectures are [${arches.join(', ')}], expected [${expectedArch}] only`);
    }

    console.log(`DMG verified: ${path.relative(root, dmg)} (${size} bytes)`);
    console.log(`  bundle: ${appName} ${bundleVersion}`);
    console.log(`  executable: ${executableName} [${arches.join(', ')}]`);
  } finally {
    if (attached) {
      try {
        execFileSync('hdiutil', ['detach', mountPoint, '-force'], { stdio: 'ignore' });
      } catch {
        console.error(`Warning: could not detach ${mountPoint}; the runner will discard it.`);
      }
    }
    rmSync(mountPoint, { recursive: true, force: true });
  }
}

if (process.platform !== 'darwin') {
  console.error(`DMG verification must run on macOS (this script uses hdiutil, plutil and lipo; current platform: ${process.platform}).`);
  process.exit(1);
}
try {
  verify();
} catch (error) {
  console.error(`DMG verification failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
