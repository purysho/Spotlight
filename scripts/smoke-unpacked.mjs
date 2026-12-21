#!/usr/bin/env node
// Launch each newly packaged Electron build with --smoke and require SMOKE_OK.
// On headless Linux run under: xvfb-run -a node scripts/smoke-unpacked.mjs
import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist-desktop');
const platform = process.platform;
const arch = process.env.SPOTLIGHT_SMOKE_ARCH || process.arch;

function candidates() {
  if (platform === 'win32') return [path.join(out, 'win-unpacked', 'Spotlight.exe'), path.join(out, 'win-unpacked', 'spotlight.exe')];
  if (platform === 'darwin') {
    const dirs = arch === 'arm64' ? ['mac-arm64', 'mac'] : ['mac', 'mac-x64', 'mac-intel'];
    return dirs.map((dir) => path.join(out, dir, 'Spotlight.app', 'Contents', 'MacOS', 'Spotlight'));
  }
  return [path.join(out, 'linux-unpacked', 'spotlight'), path.join(out, 'linux-unpacked', 'Spotlight')];
}

async function findExecutable() {
  for (const candidate of candidates()) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      // try next
    }
  }
  return null;
}

async function main() {
  const executable = await findExecutable();
  if (!executable) {
    console.error(`No unpacked Electron build found. Looked in:\n- ${candidates().join('\n- ')}`);
    process.exit(1);
  }
  const args = ['--smoke'];
  // Chromium's setuid sandbox is commonly unavailable on headless CI runners; this flag is only for the startup check.
  if (platform === 'linux' && (process.env.CI || process.env.SPOTLIGHT_SMOKE_NO_SANDBOX)) args.push('--no-sandbox');
  console.log(`Smoke launching: ${executable} ${args.join(' ')}`);

  const child = spawn(executable, args, {
    cwd: path.dirname(executable),
    env: { ...process.env, ELECTRON_ENABLE_LOGGING: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += String(chunk); });
  child.stderr.on('data', (chunk) => { stderr += String(chunk); });
  const timeout = setTimeout(() => {
    child.kill('SIGKILL');
    console.error('Smoke launch timed out after 60 seconds');
  }, 60_000);
  child.on('error', (error) => {
    clearTimeout(timeout);
    console.error(`Failed to start packaged app: ${String(error)}`);
    process.exit(1);
  });
  child.on('close', (code) => {
    clearTimeout(timeout);
    if (process.env.SPOTLIGHT_SMOKE_VERBOSE) {
      process.stdout.write(stdout);
      process.stderr.write(stderr);
    }
    if (code === 0 && /SMOKE_OK/.test(stdout)) {
      console.log(`Smoke passed for ${path.relative(root, executable)}`);
      process.exit(0);
    }
    console.error(`Smoke failed (exit ${code}). Output:\n${stdout}\n${stderr}`);
    process.exit(1);
  });
}

void main();
