# Testing and verification

## Automated checks

| Command | What it checks |
| --- | --- |
| `npm run typecheck` | Strict TypeScript across app, tests, scripts and configs. |
| `npm run lint` | oxlint over `src`, `tests` and `scripts`. Warnings are style suggestions; errors fail the command. |
| `npm test` | Vitest: 54 domain, fairness and session tests using `fake-indexeddb`. |
| `npm run build` | Generates icons, typechecks and builds the `/Spotlight/` production bundle into `dist/`. |
| `npm run verify:dist` | Checks required PWA files, manifest icons, CSP, service-worker syntax and absence of remote runtime assets. |
| `npm run test:e2e` | Playwright: seven browser flows against the built `dist/` served under `/Spotlight/`. |
| `npm run build:desktop` | Typechecks and builds the relative-base bundle used by Electron. |
| `npm run smoke:unpacked` | Launches the packaged/unpacked Electron binary with `--smoke`; use `xvfb-run -a` on headless Linux. |
| `npm run verify:artifacts -- <dir>` | Validates the five release filenames and minimum sizes; add `--write-sums` to generate `SHA256SUMS.txt`. |

## Test coverage map

- `tests/domain.test.ts`: PRNG/bounded sampling, mode behaviour, outcomes, undo, reshuffle, attendance/pause, backup validation, CSV parsing/export safety, public payload shape.
- `tests/fairness.test.ts`: deterministic fairness properties, including one invitation per eligible pupil per cycle across many seeds and pupil counts.
- `tests/session.test.ts`: IndexedDB repository, compare-and-swap conflicts, finalisation/history and revision behaviour.
- `tests/e2e.spec.ts`: first-run workspace and demo; pending versus committed outcome; reload persistence with no off-origin request; projector sanitisation and live update; single-screen stage and neutral cover; Simplified Chinese persistence; complex-mode skill/rating flow without changing eligibility.
- `scripts/verify-dist.mjs`, `scripts/verify-artifacts.mjs`, `scripts/smoke-unpacked.mjs`: post-build and packaging guards used by CI and release workflows.

## What was run for this version

In a temporary Linux workspace with a clean install of the committed lockfile:

- `npm run typecheck`: passed.
- `npm run lint`: 0 errors, 27 warnings (style-related rules in tests/scripts).
- `npm test`: 3 files, 54 tests passed.
- `npm run build` and `node scripts/verify-dist.mjs`: passed; PWA assets and no remote runtime assets confirmed.
- `npm run test:e2e`: 7 tests passed in one run against production `dist/`.
- `npm run build:desktop`: passed.
- Linux electron-builder 26.18.0 (Electron 39.8.10, `--linux --x64 --publish never`): produced `Spotlight-Linux-x64.AppImage` (~86 MB) and `Spotlight-Linux-x64.deb` (~87 MB). The `.deb` metadata showed package `spotlight` 1.0.0, amd64, MIT, desktop entry and icons.
- Unpacked Linux Electron `--smoke` under `xvfb-run -a`: passed (`SMOKE_OK`, `app://spotlight`, bridge present, no Node globals). The AppImage's extracted `AppRun --smoke` also passed.
- Workflow and builder YAML parsed successfully with `js-yaml`.

See [Release notes](release-notes-v1.0.0.md) for the complete v1.0.0 summary.

## Not covered in this workspace

- Windows and macOS installers, code signing/notarisation and native smoke launches must run on their own GitHub Actions runners.
- No manual screen-reader, high-contrast or real-classroom pilot has been performed.
- The service-worker offline reload is exercised only indirectly; a dedicated offline/airplane-mode browser test is still recommended.
- No security penetration test or third-party audit has been performed.

## Reproducing browser tests locally

```sh
npm ci
npx playwright install --with-deps chromium
npm run build
npm run test:e2e
```

The Playwright config starts `scripts/serve-dist.mjs` on port 4173, serves the project at `/Spotlight/` (matching GitHub Pages) and uses one worker so IndexedDB tests do not interfere. On CI, a retry and HTML report are enabled.
