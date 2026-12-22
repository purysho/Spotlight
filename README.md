# Spotlight

**Every student. A chance to shine.**

Pick fairly, keep a private record, and never show the roster on the projector. Spotlight is a free, private, offline-first classroom participation selector and progress tracker for teachers — fair selection modes, a projector that never exposes the roster, and private records that stay on the device. No accounts, no tracking, no cloud sync, no student devices and no internet needed after first load.

▶ [Open the live app](https://purysho.github.io/Spotlight/)

[![Download for Windows](https://img.shields.io/badge/Download%20for%20Windows-%E2%96%BC-0067c0?style=for-the-badge)](https://github.com/purysho/Spotlight/releases/latest/download/Spotlight-Windows-x64-Setup.exe)
[![Download for macOS](https://img.shields.io/badge/Download%20for%20macOS-%E2%96%BC-2f2f2f?style=for-the-badge&logo=apple)](https://github.com/purysho/Spotlight/releases/latest/download/Spotlight-macOS-arm64.dmg)
[![macOS Intel](https://img.shields.io/badge/macOS%20Intel-%E2%96%BC-2f2f2f?style=for-the-badge&logo=apple)](https://github.com/purysho/Spotlight/releases/latest/download/Spotlight-macOS-x64.dmg)
[![Download for Linux AppImage](https://img.shields.io/badge/Download%20for%20Linux%20(AppImage)-%E2%96%BC-fcc624?style=for-the-badge&logo=linux&logoColor=black)](https://github.com/purysho/Spotlight/releases/latest/download/Spotlight-Linux-x64.AppImage)
[![Download for Debian / Ubuntu](https://img.shields.io/badge/Download%20for%20Debian%20%2F%20Ubuntu-%E2%96%BC-a80030?style=for-the-badge&logo=debian)](https://github.com/purysho/Spotlight/releases/latest/download/Spotlight-Linux-x64.deb)

> **Release status: pending.** Download links above return 404 until the first `v1.0.0` tag publishes a Release — this is by design (release first, buttons second). As of 22 December 2026 the manual **Build desktop apps** run on `main` has built and checksum-verified all five installers, but no `v*` tag or Release has been pushed yet. Checksums live in `SHA256SUMS.txt` next to each installer once published. Full contract: [docs/release.md](docs/release.md).

![Spotlight hero — original artwork](public/icons/social-preview.png "Spotlight — Every student. A chance to shine.")

## Screenshots

| Private workspace | Live session — pending pick | Private history |
|---|---|---|
| ![Classes](public/screenshots/classes.jpg "Your classes — start with a fictional demo or import a roster") | ![Pending selection](public/screenshots/session.jpg "A pending draw on the stage preview, with the roster kept off the projector") | ![Private history](public/screenshots/history.jpg "Session summaries stay on this device and are kept only when the teacher chooses") |

| Stage (single screen) | 简体中文界面 | Mobile (390px) |
|---|---|---|
| ![Stage](public/screenshots/stage.jpg "Single-screen stage showing only the chosen name and public progress") | ![简体中文界面](public/screenshots/zh-hans.jpg "Simplified Chinese UI") | ![Mobile](public/screenshots/mobile.jpg "Mobile layout at 390px") |

Screenshots are captured from the running production build (`npm run capture:screenshots`) with fictional demo classes. If a capture has not been generated yet in your checkout, run that script after `npm run build`. The hero artwork is rendered from `scripts/hero.html` with `npm run render:hero`.

## Features

- **Fair selection engine** — four modes: **Balanced turns**, **Shuffle cycles**, **Pure random** and **Teacher choice**, backed by a seeded Mulberry32 PRNG with rejection sampling. `Math.random` is never used in `src/domain/`.
- **Pending draws and a private record** — a draw is not an invitation until the teacher records invited, answered or passed. Undo, cancel, reshuffle, revision compare-and-swap protection and an independent session validator guard the record.
- **Projector and single-screen stage** — a separate projector window or single-screen stage receives only a sanitised public payload: never the roster, attendance, counts, notes, pass history or private records. Leaving single-screen stage shows a neutral cover first.
- **Rosters and demo classes** — fictional 24- and 56-pupil demo classes, custom rosters (paste or CSV import), attendance and pause controls, participation coverage goal, optional countdown timer and a quiet question prompt.
- **Complex mode (optional)** — teacher-defined skills with private, optional 1–5 observations that never affect selection.
- **Backups and exports** — strict versioned JSON backup export/import with replace or merge, aggregate or named CSV exports, and CSV formula-injection protection.
- **Bilingual, themeable interface** — complete English (UK) and Simplified Chinese interface with persisted choice, light/dark/system theme with readable contrast and reduced-motion support.
- **Offline-first PWA + hardened Electron app** — installable PWA with manifest, generated icons and a versioned service worker; desktop app with sandboxed renderer, custom `app://spotlight` protocol, minimal preload bridge and denied permissions, navigation and popups. No server, accounts, analytics or telemetry.

## Privacy & local data

All rosters, sessions, history, settings, skills and ratings are stored **on the teacher's computer only**:

- Browser/PWA: IndexedDB database `spotlight` in that browser profile and origin.
- Desktop app: Chromium's local application-data folder for Spotlight on that computer.
- The only `localStorage` key is `spotlight-public-stage-v1`, which holds the sanitised payload for the projector.
- Backup JSON and CSV exports are created locally and saved wherever the teacher chooses.

Spotlight makes no network requests carrying pupil data. The hosted PWA downloads static app files from GitHub Pages; the desktop app loads local files and makes no runtime internet requests. External links open only when clicked. Local data is **not encrypted** — use operating-system account protection and disk encryption. See [Privacy and local data](docs/privacy.md).

## First-launch notes (unsigned installers)

Desktop installers are **unsigned and not notarised** in v1.0.0. Download them only from the official Purysho GitHub Release, and never disable system security globally.

- **Windows** — `Spotlight-Windows-x64-Setup.exe` is a per-user, one-click NSIS installer with desktop and Start-menu shortcuts. SmartScreen may warn about an unknown publisher: choose **More info → Run anyway**.
- **macOS** — open the DMG and drag Spotlight to Applications. First launch needs right-click → **Open**. School-managed Macs may block unsigned apps.
- **Linux** — the AppImage is portable (`chmod +x Spotlight-Linux-x64.AppImage`, then run it); the `.deb` installs with `sudo apt install ./Spotlight-Linux-x64.deb` and adds a desktop-menu entry.

The Apple Silicon DMG is cross-packaged on the Intel macOS runner and has been verified by mounting the image and checking its version and arm64 architecture, not by launching it. Test it once on a real Apple Silicon Mac before sharing it widely. Signing needs owner certificates and secrets.

## Installers, releases and source upload

Need to know what must be built and how. Full steps are in [docs/release.md](docs/release.md).

1. Open GitHub Desktop, choose **File → Add Local Repository**, select your extracted `Spotlight` source folder, and commit to `main` on `purysho/Spotlight`.
2. On GitHub, open **Settings → Pages → Build and deployment** and choose **Source: GitHub Actions**. The PWA publishes at <https://purysho.github.io/Spotlight/>.
3. In GitHub Desktop, open **Repository → Open in Terminal** and push the release tag:

   ```sh
   git tag v1.0.0
   git push origin v1.0.0
   ```

4. Watch **Actions → Build desktop apps**. Only a pushed `v*` tag publishes. Three hosted runner images build the apps (both macOS DMGs on the Intel macOS image, because GitHub's arm64 macOS pool is capacity-constrained), the Windows, Intel Mac and Linux builds get an unpacked `--smoke` launch check, the Apple Silicon DMG is checked by mounting it and confirming its version and arm64 architecture, a `verify` job writes and verifies `SHA256SUMS.txt`, and the tag-only `publish` job refuses to overwrite an existing Release before attaching the fixed assets:

| Platform | Release asset | Install experience |
| --- | --- | --- |
| Windows x64 | `Spotlight-Windows-x64-Setup.exe` | Per-user, one-click NSIS installer with desktop and Start-menu shortcuts. |
| macOS Apple Silicon | `Spotlight-macOS-arm64.dmg` | Open the DMG and drag Spotlight to Applications. Unsigned; first launch uses right-click → Open. |
| macOS Intel | `Spotlight-macOS-x64.dmg` | Same as above for Intel Macs. |
| Linux x64 | `Spotlight-Linux-x64.AppImage` | Portable single file; mark executable and run. |
| Linux x64 | `Spotlight-Linux-x64.deb` | Debian/Ubuntu package with desktop-menu entry. |

Once that Release exists, the download buttons at the top resolve to its assets; remove the **Release status** blockquote at the same time.

**Want to test the desktop build without releasing?** Open **Actions → Build desktop apps → Run workflow**. A manual run uses the same runners, checks and checksum verification, and its Summary page offers five seven-day artifacts: `spotlight-windows-x64`, `spotlight-macos-arm64`, `spotlight-macos-x64`, `spotlight-linux-x64` (AppImage and `.deb`) and `spotlight-checksums` (`SHA256SUMS.txt`). It never creates a Release.

## Develop

Requires Node.js 20.19 or newer (tested with Node 24) and npm.

```sh
npm ci
npm run dev                   # http://localhost:5173
npm run typecheck
npm run lint
npm test                      # 54 unit, fairness and session tests
npm run build                 # generates icons, typechecks and builds dist/ for /Spotlight/
npm run verify:dist
npx playwright install --with-deps chromium
npm run test:e2e              # 7 browser flows against the production build
npm run render:hero           # scripts/hero.html -> public/icons/social-preview.png
npm run capture:screenshots   # production build -> public/screenshots/*.jpg
```

For the desktop shell:

```sh
npm run build:desktop
npx electron-builder --linux --x64 --publish never -c.directories.output=/tmp/spotlight-release
xvfb-run -a node scripts/smoke-unpacked.mjs
```

On Windows or macOS, run `npx electron-builder --win --x64 --publish never` or `npx electron-builder --mac dmg --arm64 --publish never` (or `--x64`) on the matching operating system. The workflows build Windows and macOS installers on GitHub's hosted runners.

Stack: React 19 + strict TypeScript + Vite 7, Vitest 4 + fake-indexeddb + Playwright, thin Electron 39 shell (electron-builder).

## Verified in this workspace

Linux verification against the committed lockfile; details in [docs/testing.md](docs/testing.md).

- `npm run typecheck`: passed. `npm run lint`: 0 errors (27 style warnings).
- `npm test`: 54 passed. `npm run build` + `npm run verify:dist`: passed (PWA assets present, no remote runtime assets).
- `npm run test:e2e`: 7 passed against the production build, including reload persistence with zero off-origin requests and projector payload sanitisation.
- `npm run render:hero` and `npm run capture:screenshots`: ran against the production build; the hero and all six screenshots were inspected.
- `.github/workflows/desktop-release.yml` parsed: **Build desktop apps**; `version → package → verify → publish`; only `publish` has `contents: write` and only a pushed `v*` tag reaches it.
- Earlier in this release cycle: Linux electron-builder produced `Spotlight-Linux-x64.AppImage` (~86 MB) and `Spotlight-Linux-x64.deb` (~87 MB); the unpacked Electron `--smoke` check and the extracted AppImage's `AppRun --smoke` both passed. See [release notes](docs/release-notes-v1.0.0.md).

On GitHub (`purysho/Spotlight`, 22 December 2026):

- **CI** and **Deploy GitHub Pages** succeeded on `main`; <https://purysho.github.io/Spotlight/> serves the PWA.
- The manual **Build desktop apps** run succeeded for all four `package` jobs — Windows x64, macOS Apple Silicon (cross-packaged on `macos-15-intel`), macOS Intel and Linux AppImage + `.deb` — and `verify` wrote and verified `SHA256SUMS.txt`. `publish` was skipped because a manual run is not a tag, as designed.
- No `v*` tag or GitHub Release exists yet, so the top download buttons are still pending.

Not verified here or in CI: the Apple Silicon DMG has not been launched on Apple Silicon hardware, and no installer has been run on a real Windows or macOS machine by the maintainer.

## Known limitations

- **macOS is not a one-click or signed install.** DMGs are unsigned and not notarised; first launch needs right-click → Open. School-managed Macs may block unsigned apps. Windows SmartScreen may also warn about an unknown publisher. Signing needs owner certificates and secrets.
- Windows and macOS artifacts are produced only by the GitHub-hosted workflow runners; a Linux-built substitute is never accepted. The Apple Silicon DMG is verified structurally (mount, version, architecture) rather than launched.
- Hosted PWA and desktop app keep separate local workspaces. Move data with backup export/import.
- Local data is not encrypted. Browser or desktop storage is accessible to anyone who can use that device profile.
- No independent accessibility or security audit and no classroom pilot have been completed.
- The external shipping-playbook appendix was not available in this session and is not reproduced; see [docs/SHIPPING-PLAYBOOK.md](docs/SHIPPING-PLAYBOOK.md).

## Documentation

- [Release and installation guide](docs/release.md) · [Testing](docs/testing.md) · [Architecture](docs/architecture.md) · [Privacy and local data](docs/privacy.md) · [Accessibility](docs/accessibility.md) · [Release notes v1.0.0](docs/release-notes-v1.0.0.md) · [Shipping playbook status](docs/SHIPPING-PLAYBOOK.md)
- [Handoff](HANDOFF.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Marketing copy](marketing/copy.md)

## Project layout

- `src/domain/` — pure selection engine, seeded PRNG, validator, skills, CSV and backup logic.
- `src/storage/` — IndexedDB repository, compare-and-swap revision checks and session finalisation.
- `src/i18n/` — English (UK) and Simplified Chinese strings.
- `src/components/` — icons, modal, import flow and projector/stage view.
- `src/App.tsx`, `src/styles/app.css` — application shell, teacher screens and styling.
- `electron/` — hardened desktop main process and preload bridge.
- `public/` — manifest, service worker, SVG icon source, the rendered hero (`icons/social-preview.png`) and README screenshots (`screenshots/*.jpg`). Icon PNGs are generated at build time.
- `scripts/` — icon generation, hero rendering, screenshot capture, dist/artifact verification, smoke launch and source packaging.
- `tests/` — Vitest suites and Playwright browser flows.
- `docs/`, `marketing/` — guides, release notes and copy.

## Author and licence

Built by Oliver Mclennan for Purysho. Package version 1.0.0. [MIT License](LICENSE).

<!-- purysho-education-collection -->
## Purysho education collection

Explore the [classroom tool catalogue](https://purysho.github.io/#tools) and [developer portfolio](https://github.com/purysho). Consult this repository's licence, release notes and limitations before deployment.
