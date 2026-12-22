# Spotlight

**Every student. A chance to shine.**

Spotlight is a free, private, offline-first classroom participation selector and progress tracker by Purysho. Teachers get fair selection modes, a projector that never exposes the roster, and private local records. There are no accounts, analytics, cloud sync or student devices.

## What is included

- Fictional demo classes for 24 and 56 pupils, custom rosters (paste or CSV import), and aggregate or named CSV exports.
- Four selection modes: **Balanced turns**, **Shuffle cycles**, **Pure random** and **Teacher choice**, backed by a seeded Mulberry32 PRNG with rejection sampling.
- Pending draws with recorded outcomes (invited, answered, passed), undo, cancel, reshuffle, revision-conflict protection and an independent session validator.
- Attendance and pause controls, participation coverage goal, optional countdown timer, quiet question prompt and private participation record.
- Separate projector window and single-screen stage that receive only a sanitised public payload - never the roster, attendance, counts, notes or history. Leaving single-screen stage shows a neutral cover first.
- Optional **Complex mode** with teacher-defined skills and private, optional 1-5 observations that never affect selection.
- English (UK) and Simplified Chinese interface, light/dark/system theme with readable contrast across dialogs, forms, sidebar, session controls and the stage preview, and reduced-motion support.
- Strict versioned JSON backup export/import with replace or merge, and CSV formula-injection protection.
- Installable **PWA** (manifest, generated icons, versioned service worker, offline app shell).
- Hardened **Electron** desktop app (sandboxed renderer, custom `app://spotlight` protocol, minimal preload bridge, denied permissions/navigation/popups).
- Packaging configuration and GitHub Actions for CI, GitHub Pages and a **Build desktop apps** workflow: tag pushes publish Releases, while manual runs build, smoke-check, checksum-verify and upload candidate installers without publishing.

## Where pupil data lives

All rosters, sessions, history, settings, skills and ratings are stored **on the teacher's computer only**:

- Browser/PWA: IndexedDB database `spotlight` in that browser profile and origin.
- Desktop app: Chromium's local application-data folder for Spotlight on that computer.
- The only `localStorage` key is `spotlight-public-stage-v1`, which holds the sanitised payload for the projector.
- Backup JSON and CSV exports are created locally and saved wherever the teacher chooses.

Spotlight makes no network requests carrying pupil data. The hosted PWA downloads static app files from GitHub Pages; the desktop app loads local files and makes no runtime internet requests. External links open only when clicked. Local data is **not encrypted** - use operating-system account protection and disk encryption. See [Privacy and local data](docs/privacy.md).

## Run locally

Requires Node.js 20.19 or newer (tested with Node 24) and npm.

```sh
npm ci
npm run dev
```

Open the address Vite prints (usually http://localhost:5173).

```sh
npm run typecheck
npm run lint
npm test                 # 54 unit, fairness and session tests
npm run build            # generates icons, typechecks and builds dist/ for /Spotlight/
npm run verify:dist
npx playwright install --with-deps chromium
npm run test:e2e         # 7 browser flows
```

For the desktop shell:

```sh
npm run build:desktop
npx electron-builder --linux --x64 --publish never -c.directories.output=/tmp/spotlight-release
xvfb-run -a node scripts/smoke-unpacked.mjs
```

On Windows or macOS, run `npx electron-builder --win --x64 --publish never` or `npx electron-builder --mac dmg --arm64 --publish never` (or `--x64`) on the matching operating system. Only native runners can produce those installers.

## Installers and GitHub Desktop upload

This ZIP is the **source project**, not the installers. Upload it to GitHub, then the workflows build the installers. Full steps are in [docs/release.md](docs/release.md).

1. Extract `Spotlight-source.zip`. Open GitHub Desktop, choose **File -> Add Local Repository**, select the extracted `Spotlight` folder, and create a repository there when GitHub Desktop offers to do so. Keep the name `Spotlight`, branch `main`, and publish it as `purysho/Spotlight`.
2. On GitHub, open **Settings -> Pages -> Build and deployment** and choose **Source: GitHub Actions**. The PWA publishes at <https://purysho.github.io/Spotlight/>.
3. In GitHub Desktop, open **Repository -> Open in Terminal** and push the release tag:

   ```sh
   git tag v1.0.0
   git push origin v1.0.0
   ```

4. Watch **Actions -> Build desktop apps**. Only a pushed `v*` tag publishes. Three hosted runner images build the apps (both macOS DMGs on the Intel macOS image, because GitHub's arm64 macOS pool is capacity-constrained), the Windows, Intel Mac and Linux builds get an unpacked `--smoke` launch check, the Apple Silicon DMG is checked by mounting it and confirming its version and arm64 architecture, a `verify` job writes and verifies `SHA256SUMS.txt`, and the tag-only `publish` job refuses to overwrite an existing Release before attaching the fixed assets:

| Platform | Release asset | Install experience |
| --- | --- | --- |
| Windows x64 | `Spotlight-Windows-x64-Setup.exe` | Per-user, one-click NSIS installer with desktop and Start-menu shortcuts. |
| macOS Apple Silicon | `Spotlight-macOS-arm64.dmg` | Open the DMG and drag Spotlight to Applications. Unsigned; first launch uses right-click -> Open. |
| macOS Intel | `Spotlight-macOS-x64.dmg` | Same as above for Intel Macs. |
| Linux x64 | `Spotlight-Linux-x64.AppImage` | Portable single file; mark executable and run. |
| Linux x64 | `Spotlight-Linux-x64.deb` | Debian/Ubuntu package with desktop-menu entry. |

**Want to test the desktop build without releasing?** Open **Actions -> Build desktop apps -> Run workflow**. A manual run uses the same native runners, smoke checks and checksum verification, and its Summary page offers five seven-day artifacts: `spotlight-windows-x64`, `spotlight-macos-arm64`, `spotlight-macos-x64`, `spotlight-linux-x64` (AppImage and `.deb`) and `spotlight-checksums` (`SHA256SUMS.txt`). It never creates a Release. No Release, Pages deployment or installer download exists until the owner completes the steps above.

## Verified in this workspace

Linux verification against the committed lockfile.

Final rerun after the UI-readability and workflow changes:

- `npm run typecheck`: passed.
- `npm run lint`: 0 errors, 27 style warnings.
- `npm test`: 54 passed.
- `npm run build` + `node scripts/verify-dist.mjs`: passed (8 files, PWA assets present, no remote runtime assets).
- `npm run test:e2e`: 7 passed in one full run against production `dist/`, including reload persistence with zero off-origin requests and projector payload sanitisation.
- `.github/workflows/desktop-release.yml` parsed: **Build desktop apps**; `version → package → verify → publish`; only `publish` has `contents: write` and only a pushed `v*` tag reaches it.
- Light and dark screenshots (desktop 1440x960, mobile 390x844) of the classes, import modal, session, pending selection, stage, neutral cover, history, class detail, roster editor and settings views were captured and inspected; no page errors.

Earlier in the same release cycle (before the UI text and workflow edits; Electron and packaging config unchanged since):

- `npm run build:desktop`: passed. Linux electron-builder produced `Spotlight-Linux-x64.AppImage` (~86 MB) and `Spotlight-Linux-x64.deb` (~87 MB); the `.deb` carries package `spotlight` 1.0.0, the desktop entry and icons.
- Unpacked Electron `--smoke` under `xvfb-run` passed (`SMOKE_OK`, `app://spotlight`, bridge present, no Node globals); the extracted AppImage's `AppRun --smoke` also passed. Full details are in [release notes](docs/release-notes-v1.0.0.md).

Not verified here: Windows and macOS installers cannot be built or launched in this Linux workspace; they depend on the native GitHub Actions jobs. The **Build desktop apps** workflow has not been executed on GitHub yet. No public Release, Pages deployment or signed/notarised installer exists yet.

## Known limitations

- **macOS is not a one-click or signed install.** DMGs are unsigned and not notarised; first launch needs right-click -> Open. School-managed Macs may block unsigned apps. Windows SmartScreen may also warn about an unknown publisher. Signing needs owner certificates and secrets.
- Windows and macOS artifacts are produced only by their native workflow runners; a Linux-built substitute is never accepted.
- Hosted PWA and desktop app keep separate local workspaces. Move data with backup export/import.
- Local data is not encrypted. Browser or desktop storage is accessible to anyone who can use that device profile.
- No independent accessibility or security audit and no classroom pilot have been completed.
- The external shipping-playbook appendix was not available in this session and is not reproduced; see [docs/SHIPPING-PLAYBOOK.md](docs/SHIPPING-PLAYBOOK.md).

## Documentation

- [Architecture](docs/architecture.md)
- [Testing](docs/testing.md)
- [Privacy and local data](docs/privacy.md)
- [Accessibility](docs/accessibility.md)
- [Release and installation guide](docs/release.md)
- [Release notes v1.0.0](docs/release-notes-v1.0.0.md)
- [Shipping playbook status](docs/SHIPPING-PLAYBOOK.md)
- [Handoff](HANDOFF.md), [Changelog](CHANGELOG.md), [Contributing](CONTRIBUTING.md), [Security](SECURITY.md)
- [Marketing copy](marketing/copy.md)

## Project layout

- `src/domain/` - pure selection engine, seeded PRNG, validator, skills, CSV and backup logic.
- `src/storage/` - IndexedDB repository, compare-and-swap revision checks and session finalisation.
- `src/i18n/` - English (UK) and Simplified Chinese strings.
- `src/components/` - icons, modal, import flow and projector/stage view.
- `src/App.tsx`, `src/styles/app.css` - application shell, teacher screens and styling.
- `electron/` - hardened desktop main process and preload bridge.
- `public/` - manifest, service worker and SVG icon source (PNG icons are generated at build time).
- `scripts/` - icon generation, dist/artifact verification, smoke launch, screenshot capture and source packaging.
- `tests/` - Vitest suites and Playwright browser flows.
- `docs/`, `marketing/` - guides, release notes and copy.

## Author and licence

Built by Oliver Mclennan for Purysho. Package version 1.0.0. [MIT License](LICENSE).
