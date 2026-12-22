# Handoff - Spotlight v1.0.0

## Current state

Spotlight 1.0.0 is feature-complete as source, verified on Linux, and ready to upload to `purysho/Spotlight` via GitHub Desktop (`Spotlight-source.zip` contains a single top-level `Spotlight/` folder). There is no Git repository, tag, GitHub Release or Pages deployment in this workspace; those steps require the owner's GitHub account.

Latest pass: the UI was made readable in both themes (see below) and `.github/workflows/desktop-release.yml` was rewritten as **Build desktop apps** with `version → package → verify → publish` jobs.

## Verified in this workspace

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed (after the final UI and workflow edits) |
| `npm run lint` | 0 errors, 27 style warnings |
| `npm test` | 54 passed (3 files) |
| `npm run build` + `node scripts/verify-dist.mjs` | Passed; 8 files, PWA assets present, no remote runtime assets |
| `npm run test:e2e` | 7 passed in one run against production `dist/` at `/Spotlight/` |
| Workflow parse | `desktop-release.yml` parses: name **Build desktop apps**, triggers `push` (tags `v*`) and `workflow_dispatch`, jobs `version → package → verify → publish`; top-level `contents: read`, `contents: write` only on `publish`; `publish` guarded by `needs.version.outputs.is_tag == 'true' && startsWith(github.ref, 'refs/tags/v')`. `ci.yml`, `pages.yml` and `electron-builder.yml` also parse. |
| Light/dark UI review | Playwright Chromium screenshots at 1440x960 (light and dark) and 390x844 (light and dark): classes, create/import preview modal, pending selection card, single-screen stage, neutral cover, end-session modal, history, class detail with complex mode, roster editor, settings. No page errors. |
| Earlier in this release cycle | `npm run build:desktop`; Linux electron-builder produced `Spotlight-Linux-x64.AppImage` (~86 MB) and `Spotlight-Linux-x64.deb` (~87 MB); unpacked Electron `--smoke` and extracted AppImage `--smoke` passed under `xvfb-run`; `.deb` metadata showed package `spotlight` 1.0.0, amd64, MIT, desktop entry and icons |

Browser tests used Playwright Chromium with `PLAYWRIGHT_BROWSERS_PATH=/tmp/spotlight-pw`. Generated build outputs and installers stayed in `/tmp`, not in the saved project tree. Electron, `electron-builder.yml` and the packaging scripts were not changed after the packaging run above.

## UI readability pass

- Problems found in the dark-theme screenshot: `<dialog>` text fell back to black; `--cream` (which is dark `#111b28` in dark mode) was used as light text on navy surfaces, hiding the sidebar, toast, dark buttons, stage preview and stage shell; bare `<input>` elements were unstyled white boxes; many modal, form and session classes had no CSS at all.
- Fix in `src/styles/app.css`: semantic tokens (`--on-brand`, `--teal-ink`, `--ink-2`, `--muted`, `--placeholder`, `--line-strong`, `--danger-*`, `--warning-*`, `--focus`, `color-scheme`) with light and dark values. `dialog.modal` resets colour, padding, border and styles `::backdrop`. Restored layout and spacing for import/backup dialogs, roster and skills editors, session stage controls, history, settings and helper text. Mobile top bar now puts the status line above two side-by-side selects.
- `src/components/Modal.tsx`: the `<dialog>` itself carries `modal modal-{size}`; the inner card is `.modal-card`. `src/components/Icons.tsx`: the brand mark uses `--on-brand`. `src/App.tsx`: mobile nav links carry the `nav-item` class.
- Invariant: text on navy brand surfaces uses `var(--on-brand)`, never `var(--cream)`.

## Not verified here

- Windows and macOS packages cannot be built or executed in this Linux workspace. They depend on GitHub's hosted Windows and macOS runners (`windows-latest`, `macos-15-intel`), their smoke steps, and the macOS-only `scripts/verify-macos-dmg.mjs`.
- The **Build desktop apps** workflow has been parsed and reviewed locally. On its first GitHub run (manual run 5082595910) the Windows, macOS Intel and Linux jobs built and smoke-checked successfully, but the macOS Apple Silicon job was never allocated a runner ("not acquired by Runner of type hosted ... Internal server error" after ~15 minutes queued on `macos-latest`), so `verify` and `publish` were skipped. GitHub's hosted arm64 macOS pool is capacity-constrained and pinning `macos-15`/`macos-14` uses the same pool.
- Fix applied: the Apple Silicon DMG now cross-packages on `macos-15-intel` (`--mac dmg --arm64`) and is verified with the new macOS-only `scripts/verify-macos-dmg.mjs` (mount DMG, check bundle version and arm64 Mach-O arch), while Windows, Intel macOS and Linux keep the `--smoke` launch. The updated workflow and that script have not run on GitHub yet.
- No public Release, installer download or Pages site exists yet.
- No code signing/notarisation, independent accessibility audit, penetration test or classroom pilot.
- Service-worker offline reload is covered only indirectly; a manual airplane-mode reload test is recommended.

## Owner steps still required

1. Extract `Spotlight-source.zip` and add the `Spotlight` folder as a local repository in GitHub Desktop; publish it to `purysho/Spotlight` on `main`.
2. In GitHub repository settings, set **Pages -> Build and deployment -> Source** to **GitHub Actions**.
3. Confirm **CI** passes and **Deploy GitHub Pages** completes; the PWA should be at <https://purysho.github.io/Spotlight/>.
4. Optionally test packaging first: **Actions -> Build desktop apps -> Run workflow**. This builds all five installers on GitHub's hosted Windows and macOS runners (both macOS DMGs on `macos-15-intel`), runs the unpacked smoke checks plus the Apple Silicon DMG mount/architecture check, verifies checksums and uploads five seven-day workflow artifacts (`spotlight-windows-x64`, `spotlight-macos-arm64`, `spotlight-macos-x64`, `spotlight-linux-x64` with both Linux files, and `spotlight-checksums`) — six files in total. No Release is created. A run queued on the old `macos-latest` entry came from the previous workflow file; upload the updated workflow, cancel it and start a fresh run.
5. Push tag `v1.0.0` from a terminal opened through GitHub Desktop:
   ```sh
   git tag v1.0.0
   git push origin v1.0.0
   ```
6. Watch **Actions -> Build desktop apps**. The `verify` job writes and verifies `SHA256SUMS.txt`; the tag-only `publish` job re-verifies the assets, refuses to overwrite an existing Release and attaches all six files to the `v1.0.0` Release.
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
- Text on navy brand surfaces uses `var(--on-brand)`; `--cream` is the page background and turns dark in dark mode, so it must never be used as text colour on `--brand-ink` surfaces.
- Dialogs are native `<dialog>` elements with `className="modal modal-${size}"` and an inner `.modal-card`; keep explicit `color: var(--ink)` on `dialog.modal`.
- `.github/workflows/desktop-release.yml` is named **Build desktop apps**. Only the `publish` job has `contents: write` and it must only run for `refs/tags/v*`. Manual runs build, check, checksum and upload candidate artifacts, and must never create or modify a Release. Both macOS DMGs build on `macos-15-intel`; do not switch them back to `macos-latest` unless GitHub's arm64 macOS capacity has recovered.
- `artifacts/` screenshots are local verification aids and are excluded from `Spotlight-source.zip`.

## Known limitations to communicate honestly

- macOS DMGs are unsigned drag-to-Applications images, not signed or one-click installers. First launch may require right-click -> Open. Windows SmartScreen may warn about an unknown publisher.
- Browser/PWA and Electron stores are separate. Local data is not encrypted.
- The external shipping-playbook appendix referenced in the brief was unavailable and is not reproduced; `docs/SHIPPING-PLAYBOOK.md` explains this and links the real shipping procedure.
