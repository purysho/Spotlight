# Spotlight v1.0.0

**Every student. A chance to shine.**

Spotlight is a free, private, offline-first classroom participation selector and progress tracker by Purysho. Version 1.0.0 is the first complete source release. The installers below are attached to this Release only after the tagged GitHub Actions workflow has built, smoke-checked and verified them on native runners.

## Highlights

- **Fair selection.** Balanced turns, shuffle cycles, pure random and teacher choice share one seeded, revision-checked selection engine using a Mulberry32 PRNG with rejection sampling.
- **Deliberate outcomes.** Draws stay pending until you record invited, answered or passed. Undo, cancel, reshuffle and revision-conflict protection are built in.
- **Private by design.** Classes, rosters, active sessions, history, settings, skills and ratings are stored locally in IndexedDB on the teacher's computer. There is no Spotlight account, backend, analytics, telemetry or cloud sync.
- **A projector that stays public.** The separate projector window and single-screen stage receive only a sanitised payload: selected label, question, mode, coverage and timer. They never receive the roster, attendance, pause state, invitation counts, history, notes or ratings. Single-screen stage returns through a neutral cover first.
- **Useful classroom controls.** Attendance and pause, participation coverage goal, optional countdown timer, quiet question prompt and a private participation record, with optional end-of-session history.
- **Optional Complex mode.** Define skills and add optional private 1-5 observations. Ratings never influence who is selected.
- **Portable records.** Strict versioned JSON backup export/import with replace or merge, plus aggregate or named CSV exports with spreadsheet-formula protection.
- **Two languages, three themes.** English (UK) and Simplified Chinese; light, dark and system appearance with readable contrast across dialogs, forms, sidebar, session controls and the stage preview; reduced-motion support.
- **Works offline.** Installable PWA with a versioned service worker, plus a hardened Electron desktop app using `app://spotlight`, a sandboxed renderer, a minimal preload bridge and denied permissions, popups and outside navigation.

## Release assets

| Platform | Asset | Installation |
| --- | --- | --- |
| Windows x64 | `Spotlight-Windows-x64-Setup.exe` | Per-user one-click NSIS installer with desktop and Start-menu shortcuts; no administrator prompt. |
| macOS Apple Silicon | `Spotlight-macOS-arm64.dmg` | Open the DMG and drag Spotlight to Applications. |
| macOS Intel | `Spotlight-macOS-x64.dmg` | Open the DMG and drag Spotlight to Applications. |
| Linux x64 | `Spotlight-Linux-x64.AppImage` | Portable single file; mark executable and run. |
| Linux x64 | `Spotlight-Linux-x64.deb` | Debian/Ubuntu package; install through the software centre or `sudo apt install ./Spotlight-Linux-x64.deb`. |
| Any | `SHA256SUMS.txt` | Verify downloads before installing. |

### Installation notes and limitations

- **macOS is not a one-click or signed install.** The DMGs are unsigned and not notarised. On first launch, right-click Spotlight.app, choose **Open**, then confirm. School-managed Macs may block unsigned apps.
- **Windows may show an "Unknown publisher" warning** (SmartScreen) because the installer is unsigned. Choose **More info -> Run anyway** only if you downloaded it from this Release and its checksum matches.
- **Linux packages are unsigned.** AppImage needs FUSE or can be run with `--appimage-extract-and-run`; the `.deb` is the better choice on managed Debian/Ubuntu machines.
- **Local data is not encrypted.** Anyone with access to the teacher's unlocked computer account or browser profile may be able to read it. Use operating-system account protection and full-disk encryption where pupil data warrants it.
- **Browser and desktop workspaces are separate.** Move data between the hosted PWA and the installed app with JSON backup export/import.
- **Uninstalling keeps local data** so reinstalling does not destroy pupil records. See `docs/privacy.md` for manual removal.
- No automatic update service is configured.

## Verification for this version

Verified in the Linux development workspace against the committed lockfile:

- `npm run typecheck`: passed.
- `npm run lint`: 0 errors, 27 style warnings.
- `npm test`: 3 files, 54 tests passed (domain, fairness and IndexedDB session tests).
- `npm run build` and `node scripts/verify-dist.mjs`: passed; 8 files, PWA assets present and no remote runtime assets.
- `npm run test:e2e`: 7 Playwright flows passed in one run against the production `dist/` served under `/Spotlight/`, covering first-run/demo, outcomes, reload persistence with zero off-origin requests, projector sanitisation, single-screen stage and neutral cover, Simplified Chinese persistence and complex-mode ratings.
- `npm run build:desktop` and electron-builder 26.18.0 with Electron 39.8.10 on Linux x64: produced `Spotlight-Linux-x64.AppImage` (about 86 MB) and `Spotlight-Linux-x64.deb` (about 87 MB, package `spotlight` 1.0.0, amd64, maintainer and desktop entry present).
- Unpacked Linux Electron `--smoke` under `xvfb-run`: passed (`SMOKE_OK`, `app://spotlight`, preload bridge present, no Node globals). The AppImage's extracted `AppRun --smoke` also passed.
- All workflow and electron-builder YAML files parsed successfully. The desktop workflow is named **Build desktop apps** in the Actions tab and runs `version → package → verify → publish`; manual runs verify and upload candidate artifacts without publishing.
- Light and dark screenshots of the main teacher views and the stage (desktop and mobile) were captured with Playwright Chromium and inspected after the contrast and layout fixes.

Not built or run in this workspace:

- `Spotlight-Windows-x64-Setup.exe`, `Spotlight-macOS-arm64.dmg` and `Spotlight-macOS-x64.dmg`. These are produced only by the `windows-latest` and `macos-15-intel` jobs in `.github/workflows/desktop-release.yml` (**Build desktop apps**). Windows and the Intel macOS DMG get an unpacked `--smoke` launch check; the Apple Silicon DMG is cross-packaged on the Intel macOS runner (GitHub's hosted arm64 macOS pool is capacity-constrained) and verified by mounting the image and checking its version and arm64 architecture rather than a native launch.
- The Apple Silicon DMG has not been launched on an Apple Silicon Mac by the maintainer; test it once on real hardware before sharing it widely.
- No code signing, notarisation, independent accessibility/security audit or real-classroom pilot has been completed.

## Getting started

- **Hosted PWA:** <https://purysho.github.io/Spotlight/> once the Pages workflow has completed for this repository.
- **Desktop:** install from the assets above, or build from source with the commands in `README.md`.
- Start with a fictional demo class, or add your own class and paste/import a roster.
- Open **Settings** inside the app for appearance, language, history and backup controls; projector, mode and complex-mode controls live on the Session and class pages.

Full guides are in the repository: `README.md`, `docs/release.md`, `docs/privacy.md`, `docs/testing.md` and `docs/architecture.md`.

## Licence

MIT License. Built by Oliver Mclennan for Purysho.
