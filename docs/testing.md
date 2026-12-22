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
| `npm run render:hero` | Renders `scripts/hero.html` to `public/icons/social-preview.png` (1600x900) with Playwright Chromium. |
| `npm run capture:screenshots` | Serves the built `dist/` on port 4187 and captures `public/screenshots/{classes,session,stage,history,zh-hans,mobile}.jpg` from the real UI with the fictional demo class. Needs `npm run build` and Playwright Chromium first. |
| `npm run build:desktop` | Typechecks and builds the relative-base bundle used by Electron. |
| `npm run smoke:unpacked` | Launches the packaged/unpacked Electron binary with `--smoke`; use `xvfb-run -a` on headless Linux. |
| `node scripts/verify-macos-dmg.mjs <dmg> <arch>` | macOS only: mounts a DMG, checks there is one `.app` whose version matches `package.json` and whose executable has exactly the expected Mach-O architecture. Used for the cross-packaged Apple Silicon DMG, which cannot be launch-smoked on the Intel runner. |
| `npm run verify:artifacts -- <dir>` | Validates the five release filenames and minimum sizes; add `--write-sums` to generate `SHA256SUMS.txt`. |

## Test coverage map

- `tests/domain.test.ts`: PRNG/bounded sampling, mode behaviour, outcomes, undo, reshuffle, attendance/pause, backup validation, CSV parsing/export safety, public payload shape.
- `tests/fairness.test.ts`: deterministic fairness properties, including one invitation per eligible pupil per cycle across many seeds and pupil counts.
- `tests/session.test.ts`: IndexedDB repository, compare-and-swap conflicts, finalisation/history and revision behaviour.
- `tests/e2e.spec.ts`: first-run workspace and demo; pending versus committed outcome; reload persistence with no off-origin request; projector sanitisation and live update; single-screen stage and neutral cover; Simplified Chinese persistence; complex-mode skill/rating flow without changing eligibility.
- `scripts/verify-dist.mjs`, `scripts/verify-artifacts.mjs`, `scripts/smoke-unpacked.mjs`, `scripts/verify-macos-dmg.mjs`: post-build and packaging guards used by CI and release workflows. The first three run in this workspace; the macOS DMG checker only runs on the macOS runner because it needs `hdiutil`, `plutil` and `lipo`.
- `scripts/render-hero.mjs`, `scripts/hero.html` and `scripts/capture-screenshots.mjs`: generate the README hero and screenshots; the screenshots are inspected by hand, there is no pixel comparison.

## What was run for this version

In a Linux workspace with a clean install of the committed lockfile.

Final rerun after the README hero, screenshot and packaging changes:

- `npm run typecheck`: passed.
- `npm run lint`: 0 errors, 27 warnings (style-related rules in tests/scripts, 35 files linted).
- `npm test`: 3 files, 54 tests passed.
- `npm run build` and `node scripts/verify-dist.mjs`: passed; 16 files (`dist/` now also carries `icons/social-preview.png`, `screenshots/*.jpg` and `screenshots/.gitkeep`), PWA assets and no remote runtime assets confirmed.
- `npm run test:e2e`: 7 tests passed in one run against production `dist/`.
- `npm run render:hero`: `public/icons/social-preview.png` rendered at 1600x900 (145 KB) and inspected. `npm run capture:screenshots`: six JPEGs written to `public/screenshots/` (classes, session, stage, history, zh-hans, mobile) and all six inspected; the first attempt exposed a toast covering the history table and a scrolled Chinese capture, both fixed in the script.
- `npm run package:source`: `Spotlight-source.zip` includes the hero, six screenshots, `.gitkeep`, `scripts/hero.html`, `scripts/render-hero.mjs` and `scripts/capture-screenshots.mjs`; the archive was extracted to a clean directory and the checks below were re-run from it.
- `.github/workflows/desktop-release.yml` parsed with `js-yaml`: name **Build desktop apps**; triggers `push` (tags `v*`) and `workflow_dispatch`; jobs `version → package → verify → publish`; top-level `contents: read` with `contents: write` only on `publish`; `publish` guarded by `needs.version.outputs.is_tag == 'true' && startsWith(github.ref, 'refs/tags/v')`. `ci.yml`, `pages.yml` and `electron-builder.yml` also parsed.
- Theme and layout review: Playwright Chromium screenshots at 1440x960 in light and dark colour schemes, plus 390x844 mobile in both schemes, covering the classes empty state, create/import preview modal, demo session, pending selection card, single-screen stage, neutral cover, end-session modal, history, class detail with complex mode, roster editor and settings. No page errors. This was a screenshot inspection, not an automated contrast assertion.

Earlier in the same release cycle (before the UI text and workflow edits; Electron, `electron-builder.yml` and the packaging scripts were unchanged afterwards):

- `npm run build:desktop`: passed.
- Linux electron-builder 26.18.0 (Electron 39.8.10, `--linux --x64 --publish never`): produced `Spotlight-Linux-x64.AppImage` (~86 MB) and `Spotlight-Linux-x64.deb` (~87 MB). The `.deb` metadata showed package `spotlight` 1.0.0, amd64, MIT, desktop entry and icons.
- Unpacked Linux Electron `--smoke` under `xvfb-run -a`: passed (`SMOKE_OK`, `app://spotlight`, bridge present, no Node globals). The AppImage's extracted `AppRun --smoke` also passed.

See [Release notes](release-notes-v1.0.0.md) for the complete v1.0.0 summary.

## Not covered in this workspace

- `scripts/verify-macos-dmg.mjs` needs macOS tools (`hdiutil`, `lipo`, `plutil`) and cannot be executed in this Linux workspace. On GitHub, the manual **Build desktop apps** run 50825959910 (22 December 2026) succeeded for all four `package` jobs — including the Apple Silicon DMG cross-packaged on `macos-15-intel`, whose `Verify Apple Silicon DMG` step ran this script — and for `verify`; `publish` was skipped because a manual run is not a tag. The first run (5082595910) had lost the then-`macos-latest` Apple Silicon job to GitHub's arm64 capacity shortage. No `v*` tag or Release has been pushed yet, and the Apple Silicon DMG has still not been launched on Apple Silicon hardware.
- There is no automated visual-regression or contrast assertion; theme readability was checked by capturing and inspecting screenshots.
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
