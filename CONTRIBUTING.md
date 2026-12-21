# Contributing to Spotlight

Thanks for helping improve a free tool for teachers. Please keep changes small, privacy-preserving and usable by non-technical teachers.

## Before you start

- Use fictional pupil names and data in every test, screenshot, issue and pull request.
- Discuss large behaviour or data-model changes in an issue first. Backup compatibility and the projector privacy boundary are sensitive areas.
- Do not add accounts, analytics, remote fonts, telemetry, cloud sync or network calls that carry pupil data. Spotlight is local-first by design.

## Development

Requirements: Node.js 20.19+ (CI uses Node 24) and npm.

```sh
npm ci
npm run dev
```

Before opening a pull request run:

```sh
npm run typecheck
npm run lint
npm test
npm run build
node scripts/verify-dist.mjs
npx playwright install --with-deps chromium
npm run test:e2e
```

If you touch Electron or packaging, also run `npm run build:desktop`, `npx electron-builder --linux --x64 --publish never -c.directories.output=/tmp/spotlight-release` and `xvfb-run -a node scripts/smoke-unpacked.mjs`. Generated installers belong outside the repository.

## Rules that must not regress

- Domain selection code must use the seeded PRNG; never add `Math.random()` under `src/domain/`.
- Skills/ratings must never affect eligibility, counts or selection order.
- The projector and single-screen stage receive only `PublicStagePayload`. Do not pass the session, class, roster, history, notes or counts into projector components.
- Pending draws stay pending until an outcome is committed. Undo/reshuffle/conflicts follow the existing revision-checked pipeline.
- Backup imports must stay strict and reject unsupported versions. CSV output must stay safe against spreadsheet formula injection.
- Keep desktop download links labelled pending until a real tagged Release contains the asset. Do not fake release files or checksums.
- The Electron shell must stay sandboxed; do not expose Node APIs or a generic IPC bridge to the renderer.
- Keep interface text in both `en-GB` and `zh-Hans` and preserve accessible labels.

## Design and documentation

Match the existing navy/cream/amber/teal theme and CSS variables in `src/styles/app.css`. Update the relevant file in `docs/` when behaviour, storage, privacy, packaging or tests change. If a version changes, update `package.json`, the service-worker `VERSION`, the release workflow notes filename/version references and documentation together.

## Commits and pull requests

Describe what changed, why, and which checks you ran. Note any visual, accessibility or installer impact. By contributing you agree that your contribution is licensed under the MIT License in [LICENSE](LICENSE).
