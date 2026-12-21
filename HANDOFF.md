# Handoff - Spotlight v1.0.0

## Current state

Spotlight 1.0.0 is feature-complete as source and verified on Linux. Everything needed to upload to `purysho/Spotlight` via GitHub Desktop is in the repository root and in `Spotlight-source.zip` (single top-level `Spotlight/` folder). There is no Git repository, tag, GitHub Release or Pages deployment in this workspace; those steps require the owner's GitHub account.

## Verified in this workspace

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm run lint` | 0 errors, 27 style warnings |
| `npm test` | 54 passed (3 files) |
| `npm run build` + `node scripts/verify-dist.mjs` | Passed; 8 files, PWA assets present, no remote runtime assets |
| `npm run test:e2e` | 7 passed in one run against production `dist/` at `/Spotlight/` |
| `npm run build:desktop` | Passed |
| Linux electron-builder (`--linux --x64 --publish never`) | Produced `Spotlight-Linux-x64.AppImage` (~86 MB) and `Spotlight-Linux-x64.deb` (~87 MB) |
| Unpacked Linux Electron `--smoke` | Passed under `xvfb-run` (`SMOKE_OK`, `app://spotlight`, bridge present, no Node globals) |
| Extracted AppImage `AppRun --smoke` | Passed under `xvfb-run` |
| `.deb` metadata | Package `spotlight` 1.0.0, amd64, MIT, correct maintainer, desktop entry and icons installed |
| Workflow/config YAML parse | Passed for `ci.yml`, `desktop-release.yml`, `pages.yml`, `electron-builder.yml` |

Browser tests used Playwright Chromium with `PLAYWRIGHT_BROWSERS_PATH=/tmp/spotlight-pw`. Generated build outputs and installers stayed in `/tmp`, not in the saved project tree.

## Not verified here

- Windows and macOS packages cannot be built or executed in this Linux workspace. They depend on the native GitHub Actions runners (`windows-latest`, `macos-latest` arm64, `macos-15-intel` x64) and their smoke steps.
- No public Release, installer download or Pages site exists yet.
- No code signing/notarisation, independent accessibility audit, penetration test or classroom pilot.
- Service-worker offline reload is covered only indirectly; a manual airplane-mode reload test is recommended.

## Owner steps still required

1. Extract `Spotlight-source.zip` and add the `Spotlight` folder as a local repository in GitHub Desktop; publish it to `purysho/Spotlight` on `main`.
2. In GitHub repository settings, set **Pages -> Build and deployment -> Source** to **GitHub Actions**.
3. Confirm **CI** passes and **Deploy GitHub Pages** completes; the PWA should be at <https://purysho.github.io/Spotlight/>.
4. Optionally run **Desktop release** manually first to test candidate packaging artifacts (no Release is created).
5. Push tag `v1.0.0` from a terminal opened through GitHub Desktop:
   ```sh
   git tag v1.0.0
   git push origin v1.0.0
   ```
6. Watch **Actions -> Desktop release**. The publish job refuses to overwrite an existing Release, verifies the fixed assets, writes `SHA256SUMS.txt` and attaches all six files to the `v1.0.0` Release.
7. After the Release exists, optionally update the "not released yet" labels in the UI and README to point at the public Release URL in a later commit.

Full detail: `docs/release.md` and `README.md`.

## Invariants to preserve

- No `Math.random()` in `src/domain/`; seeded PRNG only. Skill ratings never affect selection.
- Projector and single-screen stage receive only `PublicStagePayload`; never pass roster, attendance, counts, history or notes. Standalone projector must not open IndexedDB.
- Pending draws do not change counts until an outcome is committed. Session writes use revision compare-and-swap.
- Backup import stays strict and versioned; CSV output stays formula-injection safe.
- Desktop download links stay labelled pending until the assets actually exist on a tagged Release. Do not fake installers or checksums.
- Electron stays sandboxed with a minimal preload bridge; local package outputs belong outside the saved project tree.
- Build-time generated PNG icons are not committed; `scripts/generate-icons.mjs` recreates them.
- Release tag must equal `v` + `package.json` version; release notes file is `docs/release-notes-<tag>.md`.

## Known limitations to communicate honestly

- macOS DMGs are unsigned drag-to-Applications images, not signed or one-click installers. First launch may require right-click -> Open. Windows SmartScreen may warn about an unknown publisher.
- Browser/PWA and Electron stores are separate. Local data is not encrypted.
- The external shipping-playbook appendix referenced in the brief was unavailable and is not reproduced; `docs/SHIPPING-PLAYBOOK.md` explains this and links the real shipping procedure.
