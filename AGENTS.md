# Project notes

freecode reads this file before every change. Add anything it should always remember about this project.

## Spotlight

- Product: Spotlight by Purysho - offline-first classroom participation selector and private progress tracker.
- Stack: React 19 + strict TypeScript + Vite 7, Vitest 4, oxlint; npm lockfile is committed. No runtime network calls or external assets.
- UI routes are hash-based (`#/classes`, `#/session`, `#/history`, `#/settings`); the standalone projector is `#/projector`.
- Selection logic lives in `src/domain/` and must never use `Math.random`; it uses the seeded PRNG in `prng.ts`. Complex-mode skill ratings must never affect selection.
- The projector must only receive `PublicStagePayload` (via BroadcastChannel/localStorage mirror) and must never read IndexedDB or receive roster, attendance, counts, history or notes.
- Single-screen stage is wrapped by the app shell; CSS `:has(.stage-shell)` / `:has(.neutral-cover)` hides the teacher chrome. Returning from stage goes to the neutral cover first.
- Session saves use compare-and-swap on `revision`; ending a session atomically writes optional history and clears the active session.
- Keep desktop links labelled as pending/not released until real installers exist on a tagged GitHub Release.
- Verified for v1.0.0 in a temporary Linux copy: `npm run typecheck`, `npm run lint` (0 errors, 27 style warnings), `npm test` (54 tests), `npm run build`, `scripts/verify-dist.mjs`, `npm run test:e2e` (7 Playwright flows in one run), `npm run build:desktop`, Linux electron-builder (AppImage + deb), unpacked `--smoke` and extracted-AppImage `--smoke`. Details are in `HANDOFF.md` and `docs/release-notes-v1.0.0.md`.
- Windows and macOS installers are built only by native GitHub Actions runners and have not been executed in this Linux workspace. No GitHub Release, tag or Pages deployment exists yet; the owner must upload, set Pages to GitHub Actions and push `v1.0.0`.
- The shipping-playbook appendix from the brief was unavailable; `docs/SHIPPING-PLAYBOOK.md` records that limitation instead of inventing text. Do not claim macOS DMGs are signed or one-click.
- `scripts/generate-icons.mjs` is pure Node and recreates `public/icons/icon-192.png`, `public/icons/icon-512.png` and `build/icon.png` from the SVG geometry; those PNGs are build outputs and gitignored. Run it (or `npm run build`, via `prebuild`) before packaging.
- Package source with `npm run package:source` (creates `Spotlight-source.zip` with a top-level `Spotlight/` folder, excluding node_modules, dist, artifacts and caches).
- PWA assets live in `public/` (manifest, icons, versioned `sw.js`); Electron shell is `electron/main.cjs` + `electron/preload.cjs` with `electron-builder.yml`; workflows are in `.github/workflows/`. Local package outputs must stay outside the saved workspace (use `/tmp`), because large generated folders exceed the backup limit.
- CSS theming: text on navy `--brand-ink` surfaces (sidebar, toast, dark buttons, stage preview/shell, neutral cover, projector, brand mark) uses `var(--on-brand)`, never `var(--cream)` — `--cream` is the page background and turns dark in dark mode. Text accents use `--teal-ink`; check `--danger-*` / `--warning-*` / `--focus` tokens exist for both themes.
- Modals are native `<dialog>` with `className="modal modal-${size}"` (sm/md/lg) and an inner `.modal-card`; keep explicit `color: var(--ink)` on `dialog.modal` and its backdrop styling.
- `.github/workflows/desktop-release.yml` is named **Build desktop apps**: `version → package → verify → publish`. Top-level `contents: read`; only `publish` has `contents: write` and it runs only for `refs/tags/v*` with `is_tag == 'true'`. A manual `workflow_dispatch` run builds, checks, checksums and uploads five 7-day artifacts (`spotlight-windows-x64`, `spotlight-macos-arm64`, `spotlight-macos-x64`, `spotlight-linux-x64`, `spotlight-checksums`) and must never create or modify a Release. `verify` runs on both manual and tag runs.
- Both macOS DMGs build on `macos-15-intel` (the Intel image), not `macos-latest`: GitHub's hosted arm64 macOS pool is capacity-constrained and queues or cancels jobs with "not acquired by Runner of type hosted". Electron-builder cross-packages the arm64 DMG there (`--mac dmg --arm64`); Spotlight has no native modules. The matrix `check` field selects `launch` (`scripts/smoke-unpacked.mjs`) for Windows, Intel macOS and Linux, or `dmg-arch` (`scripts/verify-macos-dmg.mjs`, macOS-only: mount DMG, check bundle version and arm64 Mach-O arch) for the Apple Silicon DMG.
- UI readability was re-verified after the theme fixes with Playwright light/dark screenshots (desktop 1440x960 and mobile 390x844); `artifacts/` holds temporary screenshots and is excluded from the source ZIP.
