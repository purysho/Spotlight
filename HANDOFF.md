# Handoff - Spotlight v1.0.0

## Current state

Spotlight 1.0.0 is feature-complete as source and already published on `purysho/Spotlight` (`main`); `Spotlight-source.zip` contains a single top-level `Spotlight/` folder for upload through GitHub Desktop. The hosted PWA is live at <https://purysho.github.io/Spotlight/>. As of 22 December 2026 there is **no `v*` tag and no GitHub Release**, so the README download buttons and in-app download rows are still labelled pending.

Latest pass: README presentation matched to Scatter — `scripts/hero.html` rendered by `npm run render:hero` to `public/icons/social-preview.png`, six README screenshots captured by `npm run capture:screenshots` into `public/screenshots/`, shields.io one-click buttons pointing at `releases/latest/download/<asset>` behind a "Release status: pending" blockquote, and the source packager updated to ship that README artwork.

## Verified in this workspace

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed (after the final UI and workflow edits) |
| `npm run lint` | 0 errors, 27 style warnings |
| `npm test` | 54 passed (3 files) |
| `npm run build` + `node scripts/verify-dist.mjs` | Passed; 16 files, PWA assets present, no remote runtime assets |
| `npm run test:e2e` | 7 passed in one run against production `dist/` at `/Spotlight/` |
| README artwork | `npm run render:hero` produced `public/icons/social-preview.png` (1600x900, 145 KB) and `npm run capture:screenshots` produced `public/screenshots/{classes,session,stage,history,zh-hans,mobile}.jpg` from the production build with the fictional demo class. All seven images were inspected. |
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
- GitHub state (checked through the API on 22 December 2026): `CI` and `Deploy GitHub Pages` succeeded on `main` (`bb6f1f5`) and <https://purysho.github.io/Spotlight/> is live. The first manual **Build desktop apps** run (5082595910) lost its `macos-latest` Apple Silicon job to GitHub's arm64 capacity shortage, so the workflow was changed to cross-package that DMG on `macos-15-intel`. The updated workflow ran as manual run 50825959910 on `e25994a` and succeeded for all four `package` jobs (Windows x64, macOS Apple Silicon DMG, macOS Intel DMG, Linux AppImage + `.deb`) and `verify`; `publish` was skipped as designed for a manual run. `scripts/verify-macos-dmg.mjs` executed on the macOS runner in that run.
- No `v*` tag exists and the GitHub Releases API returns `[]`, so no public installer download exists yet; the README blockquote and in-app "Not released yet" labels stay.
- The Apple Silicon DMG has only been verified structurally (mount, version, arm64 Mach-O architecture); it has not been launched on Apple Silicon hardware.
- No code signing/notarisation, independent accessibility audit, penetration test or classroom pilot.
- Service-worker offline reload is covered only indirectly; a manual airplane-mode reload test is recommended.

## Owner steps still required

The upload, Pages setup and a green candidate build are done. What remains:

1. Replace your local repository contents with the refreshed ZIP and commit and push to `main` in GitHub Desktop (README, hero, screenshots, capture/render scripts, packager and docs changed).
2. In GitHub Desktop open **Repository -> Open in Terminal** and push the tag:
   ```sh
   git tag v1.0.0
   git push origin v1.0.0
   ```
3. Watch **Actions -> Build desktop apps**. The `version → package → verify` jobs repeat the green candidate build; the tag-only `publish` job re-verifies the assets, refuses to overwrite an existing Release and attaches all six files to the `v1.0.0` Release. Confirm all six on the Releases page.
4. Only once those six assets exist: remove the **Release status** blockquote from `README.md`, switch the download rows in `src/App.tsx` (`DOWNLOADS`, the "Not released yet" tag, `downloadPending` in `src/i18n/en-GB.ts` and `zh-Hans.ts`), and update the pending notes here and in `marketing/copy.md`. The README buttons already point at `releases/latest/download/<asset>` and start working as soon as the Release is published.
5. Test the Apple Silicon DMG on a real Apple Silicon Mac and `Spotlight-Windows-x64-Setup.exe` on a Windows PC before sharing widely.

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
- `artifacts/` screenshots are local verification aids and are excluded from `Spotlight-source.zip`. README artwork is the only binary that ships: `public/icons/social-preview.png` and `public/screenshots/*.jpg` (plus `.gitkeep`) are allowlisted in `scripts/package-source.py` and are required entries. `.gitignore` ignores generated `public/icons/*.png` except `social-preview.png`.
- README presentation mirrors `purysho/Scatter`: tagline, `▶ Open the live app`, five shields.io buttons to `https://github.com/purysho/Spotlight/releases/latest/download/<asset>`, a **Release status** blockquote (pending until the tagged Release exists), the hero image, and two 3-column screenshot tables. Regenerate artwork with `npm run render:hero` (edit `scripts/hero.html`) and `npm run capture:screenshots` (after `npm run build`; fictional demo class only).

## Known limitations to communicate honestly

- macOS DMGs are unsigned drag-to-Applications images, not signed or one-click installers. First launch may require right-click -> Open. Windows SmartScreen may warn about an unknown publisher.
- Browser/PWA and Electron stores are separate. Local data is not encrypted.
- The external shipping-playbook appendix referenced in the brief was unavailable and is not reproduced; `docs/SHIPPING-PLAYBOOK.md` explains this and links the real shipping procedure.
