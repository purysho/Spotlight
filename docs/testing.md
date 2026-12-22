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
| `node scripts/verify-macos-dmg.mjs <dmg> <arch>` | macOS only: mounts a DMG, checks there is one `.app` whose version matches `package.json` and whose executable has exactly the expected Mach-O architecture. Used for the cross-packaged Apple Silicon DMG, which cannot be launch-smoked on the Intel runner. |
| `npm run verify:artifacts -- <dir>` | Validates the five release filenames and minimum sizes; add `--write-sums` to generate `SHA256SUMS.txt`. |

## Test coverage map

- `tests/domain.test.ts`: PRNG/bounded sampling, mode behaviour, outcomes, undo, reshuffle, attendance/pause, backup validation, CSV parsing/export safety, public payload shape.
- `tests/fairness.test.ts`: deterministic fairness properties, including one invitation per eligible pupil per cycle across many seeds and pupil counts.
- `tests/session.test.ts`: IndexedDB repository, compare-and-swap conflicts, finalisation/history and revision behaviour.
- `tests/e2e.spec.ts`: first-run workspace and demo; pending versus committed outcome; reload persistence with no off-origin request; projector sanitisation and live update; single-screen stage and neutral cover; Simplified Chinese persistence; complex-mode skill/rating flow without changing eligibility.
- `scripts/verify-dist.mjs`, `scripts/verify-artifacts.mjs`, `scripts/smoke-unpacked.mjs`, `scripts/verify-macos-dmg.mjs`: post-build and packaging guards used by CI and release workflows. The first three run in this workspace; the macOS DMG checker only runs on the macOS runner because it needs `hdiutil`, `plutil` and `lipo`.

## What was run for this version

In a Linux workspace with a clean install of the committed lockfile.

Final rerun after the UI-readability and workflow changes:

- `npm run typecheck`: passed.
- `npm run lint`: 0 errors, 27 warnings (style-related rules in tests/scripts).
- `npm test`: 3 files, 54 tests passed.
- `npm run build` and `node scripts/verify-dist.mjs`: passed; 8 files, PWA assets and no remote runtime assets confirmed.
- `npm run test:e2e`: 7 tests passed in one run against production `dist/`.
- `.github/workflows/desktop-release.yml` parsed with `js-yaml`: name **Build desktop apps**; triggers `push` (tags `v*`) and `workflow_dispatch`; jobs `version → package → verify → publish`; top-level `contents: read` with `contents: write` only on `publish`; `publish` guarded by `needs.version.outputs.is_tag == 'true' && startsWith(github.ref, 'refs/tags/v')`. `ci.yml`, `pages.yml` and `electron-builder.yml` also parsed.
- Theme and layout review: Playwright Chromium screenshots at 1440x960 in light and dark colour schemes, plus 390x844 mobile in both schemes, covering the classes empty state, create/import preview modal, demo session, pending selection card, single-screen stage, neutral cover, end-session modal, history, class detail with complex mode, roster editor and settings. No page errors. This was a screenshot inspection, not an automated contrast assertion.

Earlier in the same release cycle (before the UI text and workflow edits; Electron, `electron-builder.yml` and the packaging scripts were unchanged afterwards):

- `npm run build:desktop`: passed.
- Linux electron-builder 26.18.0 (Electron 39.8.10, `--linux --x64 --publish never`): produced `Spotlight-Linux-x64.AppImage` (~86 MB) and `Spotlight-Linux-x64.deb` (~87 MB). The `.deb` metadata showed package `spotlight` 1.0.0, amd64, MIT, desktop entry and icons.
- Unpacked Linux Electron `--smoke` under `xvfb-run -a`: passed (`SMOKE_OK`, `app://spotlight`, bridge present, no Node globals). The AppImage's extracted `AppRun --smoke` also passed.

See [Release notes](release-notes-v1.0.0.md) for the complete v1.0.0 summary.

## Not covered in this workspace

- The **Build desktop apps** workflow has been parsed and reviewed locally. Its first GitHub run built and smoke-checked Windows, macOS Intel and Linux, but the macOS Apple Silicon job (then on `macos-latest`) was never allocated a runner because GitHub's hosted arm64 macOS pool was capacity-constrained; the workflow now cross-packages that DMG on `macos-15-intel` instead. The updated workflow, including `scripts/verify-macos-dmg.mjs`, has not yet run on GitHub — that script needs macOS tools (`hdiutil`, `lipo`, `plutil`) and could not be executed in this Linux workspace.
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
