# Architecture

Spotlight is a static single-page application that can also be wrapped as a desktop app. There is no application server.

## Runtime shapes

| Shape | Entry | Asset base | Notes |
| --- | --- | --- | --- |
| Browser / installable PWA | `index.html` -> `src/main.tsx` | `/Spotlight/` for production, `/` in dev | Service worker and manifest are used. |
| GitHub Pages | built `dist/` | `/Spotlight/` | Deployed by `.github/workflows/pages.yml`. |
| Electron desktop | `electron/main.cjs` | relative `./` | Built with `npm run build:desktop`; files served from `app://spotlight`. |

Routes are hash-based: `#/classes`, `#/class/<id>`, `#/session`, `#/history`, `#/settings` and standalone `#/projector`.

## Layers

```text
src/domain/        pure rules: PRNG, selection engine, validator, backup, CSV, skills, history types
src/storage/       IndexedDB repository, revision compare-and-swap, session finalisation
src/stage.ts       local BroadcastChannel + sanitised localStorage mirror
src/components/    dialogs, import flow, icons and projector/stage view
src/App.tsx        UI shell, pages, action orchestration and persistence calls
src/i18n/          English (UK) and Simplified Chinese string tables
```

`src/domain/` has no IndexedDB, DOM or UI dependency. It can be tested directly in Node and is the source of truth for invariants.

## Selection engine

- **Seeded PRNG.** `src/domain/prng.ts` uses Mulberry32 over one unsigned 32-bit state. Bounded integers use rejection sampling, so there is no modulo bias. Fisher-Yates shuffles consume only that state. `Math.random()` is not used by the domain.
- **Real seeds.** New classroom sessions obtain their initial 32-bit seed from `crypto.getRandomValues`; fixed example seeds exist only for deterministic tests/demos.
- **Modes.** Balanced turns, shuffle cycles, pure random and teacher choice share the same pending/commit pipeline. Teacher choice records a manual outcome and does not consume a random draw.
- **Pending draws.** Drawing creates a pending selection but does not increment invitation counts or add a private event. Recording invited, answered or passed commits the event atomically. Cancel, undo and reshuffle are explicit actions.
- **Independent validator.** `src/domain/validator.ts` recomputes counts, coverage, cycle structure and event consistency from the roster snapshot without importing the selector or PRNG. Persisted and imported sessions must pass it.
- **Skills never select.** Complex-mode ratings live on the class record, are optional, and are never read by the selection engine.

## Persistence and concurrency

`SpotlightRepository` in `src/storage/db.ts` owns the IndexedDB database `spotlight` (version 1) with stores `classes`, `kv` and `history`.

Active-session writes use compare-and-swap inside a readwrite transaction: the caller supplies the revision it last saw, and the write is rejected with `SessionConflictError` if the stored revision differs. The UI then offers to reload the newer state instead of silently overwriting another tab's action. Ending a session atomically stores an optional history summary and clears the active session.

Backup export produces versioned JSON. Import bounds file size, validates the complete structure and active session, rejects unsupported versions and offers replace or merge. No backup data is uploaded.

## Projector boundary

The teacher window computes a `PublicStagePayload` from the session and sends it on `BroadcastChannel('spotlight-stage-v1')`; it also mirrors it under `localStorage['spotlight-public-stage-v1']` for a newly opened projector. The projector validates incoming data before rendering and never reads IndexedDB. A separate window opened in a browser is cleared when its opener closes. Single-screen stage is rendered by the shell directly from the same sanitised payload and is covered by CSS chrome-hiding rules.

## PWA and offline behaviour

`public/manifest.webmanifest` declares the app name, theme, icons and shortcuts. `scripts/generate-icons.mjs` is a pure-Node rasteriser that creates the 192/512 PWA icons and `build/icon.png` from the SVG geometry at build time, so binary icons do not need to be committed.

`public/sw.js` is versioned (`spotlight-v1.0.0`). It precaches the shell, reads the built `index.html` to discover hashed JS/CSS, uses network-first for navigations with cached fallback, and cache-first-with-refresh for same-origin static assets. Cross-origin requests are ignored. The service worker is not registered in Electron, which already ships all files locally.

## Electron security

- Custom privileged standard scheme `app://spotlight`, mapped only inside `dist/`.
- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webviewTag: false`, web security on.
- Preload exposes only `isDesktop`, `openProjector()` and `openExternal(url)`; there is no generic IPC channel.
- Permission requests/checks are denied. Navigation outside the trusted app origin is blocked. Popups are denied; allowlisted HTTPS links (`github.com`, `purysho.github.io`) open in the system browser.
- The projector window has no preload bridge. A single-instance lock focuses the existing window on relaunch.
- The `--smoke` flag loads the app, waits for the real DOM, and exits 0 only when the bridge exists, `location.protocol === 'app:'`, a heading rendered and Node globals are absent.

## UI theming and layout

`src/styles/app.css` is the single stylesheet. Colour is expressed through semantic custom properties on `:root`, with overrides under `@media (prefers-color-scheme: dark)` and `:root[data-theme="dark"]` / `:root[data-theme="light"]`:

- Surfaces: `--cream` (page background), `--paper`, `--surface`, `--surface-2`, `--line`, `--line-strong`.
- Text: `--ink`, `--ink-2`, `--muted`, `--placeholder`, and `--on-brand` for text and icon strokes on navy `--brand-ink` surfaces such as the sidebar, toast, dark buttons, stage preview, neutral cover and projector. `--cream` turns dark in dark mode and must never be used as text colour on those surfaces.
- Accents and states: `--teal` (fills and buttons), `--teal-ink` (text and links), `--amber`, `--focus`, `--danger` / `--danger-ink` / `--danger-surface` / `--danger-border`, and `--warning-surface` / `--warning-border` / `--warning-ink`. `color-scheme` is set on the root so native controls match the active theme.

Dialogs are native `<dialog>` elements in `src/components/Modal.tsx` carrying `modal modal-sm`, `modal-md` or `modal-lg`, with an inner `.modal-card`. `dialog.modal` sets its own colour, background, border and `::backdrop`, because the browser default dialog colour does not follow the page theme.

## Packaging

`electron-builder.yml` targets Windows x64 NSIS (per-user, one-click), macOS arm64/x64 DMG and Linux x64 AppImage + Debian package. Fixed artifact names are checked by `scripts/verify-artifacts.mjs`. Linux package outputs are generated locally and in CI on Ubuntu; Windows and macOS packages are produced only by their native GitHub Actions runners. See [Release](release.md).

`.github/workflows/desktop-release.yml` is named **Build desktop apps**. It runs on a pushed `v*` tag or manual `workflow_dispatch` and has four jobs:

1. `version` reads `package.json`, checks that a tag equals `v` + version, and outputs `version` and `is_tag`.
2. `package` is a four-entry matrix: `windows-latest` (`--win --x64`), `macos-15-intel` (`--mac dmg --arm64` for Apple Silicon, cross-packaged there because GitHub's hosted arm64 macOS pool is capacity-constrained), `macos-15-intel` (`--mac dmg --x64`) and `ubuntu-latest` (`--linux --x64`, producing both AppImage and `.deb`). Each builds `build:desktop`, packages with `--publish never`, checks its output — `scripts/smoke-unpacked.mjs` launches the unpacked app with `--smoke` for Windows, Intel macOS and Linux, while the cross-packaged Apple Silicon DMG is mounted and checked for bundle version and arm64 Mach-O architecture by `scripts/verify-macos-dmg.mjs` — and uploads its installer(s) as a seven-day artifact.
3. `verify` downloads all five installers, writes and re-verifies `SHA256SUMS.txt` with `scripts/verify-artifacts.mjs`, and uploads it as `spotlight-checksums`.
4. `publish` runs only for a pushed `v*` tag, holds the workflow's only `contents: write` permission, re-verifies the checksums, refuses to overwrite an existing Release and creates the Release with `gh release create` using `docs/release-notes-<tag>.md`.

Manual runs therefore produce candidate artifacts and checksums (five workflow artifacts containing six files) without publishing anything.
