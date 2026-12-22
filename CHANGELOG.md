# Changelog

All notable changes to Spotlight are recorded here. The version matches `package.json`, the service-worker cache (`spotlight-v1.0.0`) and the git tag without its leading `v`.

## [1.0.0] - 2026-12-21

First complete source release. It is ready to publish as `v1.0.0`; binaries become public only when the tagged GitHub Release workflow completes.

### Added

- React 19 + TypeScript + Vite PWA for classroom participation selection, private participation records and optional skill observations.
- Fictional 24-pupil and 56-pupil demo classes, paste/CSV roster import, aggregate and named CSV export.
- Seeded Mulberry32 PRNG with rejection sampling; Balanced, Shuffle, Pure random and Teacher choice modes.
- Pending draws, invited/answered/passed outcomes, undo, cancel, reshuffle, attendance/pause, coverage goal, optional timer, quiet question prompt and cycle summaries.
- Independent session validator, revision compare-and-swap persistence and strict versioned JSON backup import/export.
- Private participation history, session CSV exports, history limit controls and opt-in retention.
- Complex mode with teacher-defined skills and optional private 1-5 observations that never influence selection.
- Separate projector window and single-screen stage that receive only a sanitised public payload; neutral cover before teacher controls return.
- English (UK) and Simplified Chinese UI, light/dark/system theme and reduced-motion support, built on semantic colour tokens so dialogs, forms, sidebar, session controls and the stage preview stay readable in both themes (including a mobile top bar fix).
- Installable PWA manifest, generated SVG-derived icons, versioned service worker and offline app shell.
- Hardened Electron desktop shell (`app://spotlight`, sandboxed renderer, minimal preload bridge, denied permissions/navigation/popups).
- electron-builder configuration for Windows x64 NSIS, macOS arm64/x64 DMG and Linux x64 AppImage + Debian package, with fixed artifact names.
- GitHub Actions for CI, Pages deployment and the **Build desktop apps** workflow: tag-only desktop releases with checksum generation/verification, manual candidate builds that never publish, and the Apple Silicon DMG cross-packaged on the Intel macOS runner (with DMG mount and architecture check) because GitHub's hosted arm64 macOS pool is capacity-constrained.
- Unit/fairness/session tests, seven Playwright browser flows, dist verification, artifact verification, unpacked smoke check and source packager.
- Scatter-style README presentation: hero artwork rendered from `scripts/hero.html` to `public/icons/social-preview.png`, six production-build screenshots in `public/screenshots/` captured by `npm run capture:screenshots`, shields.io one-click buttons for every platform pointing at the latest GitHub Release assets behind a clearly labelled pending release status, and README screenshot tables. The source archive ships that README artwork.
- Project documentation, privacy/accessibility notes, release guide, security policy, contributing guide, handoff notes and marketing copy.

### Known limitations

- macOS DMGs and Windows installers are unsigned; macOS first launch needs right-click -> Open. No Apple notarisation or Windows publisher certificate is included.
- Windows and macOS installers are built only by native GitHub Actions runners and have not been executed in the Linux development workspace.
- Hosted PWA and desktop storage are separate; move data with backup export/import.
- Local data is not encrypted. Browser/OS account security and disk encryption are deployment responsibilities.
- No independent accessibility audit, security audit or classroom pilot has been completed.
- The external shipping-playbook appendix referred to in the brief was unavailable and is not reproduced.
