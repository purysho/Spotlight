#!/usr/bin/env node
// Verify the fixed release artifact contract and SHA256SUMS.txt.
// Usage:
//   node scripts/verify-artifacts.mjs artifacts --write-sums
//   node scripts/verify-artifacts.mjs artifacts
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const REQUIRED_ARTIFACTS = [
  'Spotlight-Windows-x64-Setup.exe',
  'Spotlight-macOS-arm64.dmg',
  'Spotlight-macOS-x64.dmg',
  'Spotlight-Linux-x64.AppImage',
  'Spotlight-Linux-x64.deb',
];
const CHECKSUMS = 'SHA256SUMS.txt';
const MIN_BYTES = {
  'Spotlight-Windows-x64-Setup.exe': 20 * 1024 * 1024,
  'Spotlight-macOS-arm64.dmg': 20 * 1024 * 1024,
  'Spotlight-macOS-x64.dmg': 20 * 1024 * 1024,
  'Spotlight-Linux-x64.AppImage': 20 * 1024 * 1024,
  'Spotlight-Linux-x64.deb': 10 * 1024 * 1024,
};

async function sha256(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')))
      .on('error', reject);
  });
}

async function main() {
  const args = process.argv.slice(2);
  const writeSums = args.includes('--write-sums');
  const dirArg = args.find((arg) => !arg.startsWith('--'));
  const dir = path.resolve(dirArg || 'artifacts');
  const errors = [];

  let entries = [];
  try {
    entries = await readdir(dir);
  } catch {
    console.error(`Artifact directory not found: ${dir}`);
    process.exit(1);
  }

  const present = entries.filter((name) => !name.startsWith('.')).sort();
  for (const name of REQUIRED_ARTIFACTS) {
    if (!present.includes(name)) {
      errors.push(`Missing artifact: ${name}`);
      continue;
    }
    const info = await stat(path.join(dir, name));
    if (!info.isFile() || info.size < MIN_BYTES[name]) {
      errors.push(`Artifact too small or not a file: ${name} (${info.size} bytes, expected at least ${MIN_BYTES[name]})`);
    }
  }

  const allowed = new Set([...REQUIRED_ARTIFACTS, CHECKSUMS]);
  for (const name of present) {
    if (!allowed.has(name)) errors.push(`Unexpected artifact: ${name}`);
  }

  if (writeSums) {
    if (errors.length > 0) {
      console.error(errors.join('\n'));
      process.exit(1);
    }
    const lines = [];
    for (const name of [...REQUIRED_ARTIFACTS].sort()) {
      lines.push(`${await sha256(path.join(dir, name))}  ${name}`);
    }
    await writeFile(path.join(dir, CHECKSUMS), `${lines.join('\n')}\n`, 'utf8');
    console.log(`Wrote ${CHECKSUMS}`);
  }

  const checksumPath = path.join(dir, CHECKSUMS);
  let checksumText = '';
  try {
    checksumText = await readFile(checksumPath, 'utf8');
  } catch {
    errors.push(`Missing ${CHECKSUMS}; run with --write-sums after all five artifacts exist`);
  }
  if (checksumText) {
    const entriesFromFile = checksumText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const match = /^([0-9a-f]{64})  (.+)$/.exec(line);
        return match ? { digest: match[1], name: match[2] } : null;
      });
    if (entriesFromFile.some((entry) => entry === null)) errors.push(`${CHECKSUMS} has malformed lines`);
    const valid = entriesFromFile.filter(Boolean);
    const names = valid.map((entry) => entry.name).sort();
    if (JSON.stringify(names) !== JSON.stringify([...REQUIRED_ARTIFACTS].sort())) {
      errors.push(`${CHECKSUMS} must list exactly the five release artifacts`);
    }
    for (const entry of valid) {
      if (!REQUIRED_ARTIFACTS.includes(entry.name)) continue;
      try {
        const actual = await sha256(path.join(dir, entry.name));
        if (actual !== entry.digest) errors.push(`Checksum mismatch: ${entry.name}`);
      } catch {
        errors.push(`Cannot read ${entry.name} for checksum verification`);
      }
    }
  }

  if (errors.length > 0) {
    console.error(`Artifact verification failed:\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  console.log(`Verified ${REQUIRED_ARTIFACTS.length} artifacts and ${CHECKSUMS} in ${dir}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
