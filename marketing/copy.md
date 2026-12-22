# Spotlight marketing copy

All copy below describes version 1.0.0 and uses only claims implemented in this repository. Do not say installers are available, signed or notarised until the tagged Release workflow has actually published them.

## Name and tagline

**Spotlight**  
**Every student. A chance to shine.**

## Short description (one line)

A free, private, offline-first classroom participation selector and progress tracker for teachers.

## Short description (under 100 characters)

Pick who participates fairly, keep records private, and see every student shine.

## Medium description

Spotlight helps teachers invite pupils to participate without relying on hands-up or cold-calling anxiety. It offers balanced turns, shuffle cycles, pure random draws and deliberate teacher choice, with a projector view that shows only what the class needs to see. Participation records, attendance and optional skill observations stay on the teacher's own computer.

## Long description

Every classroom has students who are quick to raise a hand and students who are still finding their voice. Spotlight is a calm, free classroom participation selector built for both.

Choose a fictional demo class to explore, import your own roster, then invite pupils using balanced turns, shuffle cycles, pure random draws or your own professional judgement. Draws stay pending until you record what happened: invited, answered or passed. You can undo, pause pupils, track coverage of a participation goal, run a quiet countdown and end a session with a clear record.

Put the stage on the projector for the class and keep the private record on your screen. The projector receives only the selected label, question, progress and timer. It never receives names, attendance, counts, history or notes. If you use one screen, Spotlight covers the stage with a neutral screen before showing teacher controls again.

Simple mode is enough for everyday use. Complex mode adds teacher-defined skills and optional 1-5 observations after a pupil responds. Ratings are private, never required, and never used to choose who is picked next.

Spotlight works offline as an installable web app or a desktop app. It has no accounts, analytics, cloud sync or student devices. Rosters, sessions, history and observations are saved locally in IndexedDB on the teacher's computer. They are not encrypted, so use the device's account protection and disk encryption; export a JSON backup when you need a portable copy.

Available in English (UK) and Simplified Chinese, with light, dark and system themes.

## Feature bullets

- Fictional 24- and 56-pupil demo classes, plus paste or CSV roster import.
- Balanced, shuffle, pure random and teacher-choice modes using a seeded, auditable PRNG.
- Pending draws, invited/answered/passed outcomes, undo, cancel and reshuffle.
- Attendance, pause, coverage goal, optional timer and quiet question prompt.
- Separate projector window and single-screen stage with a sanitised payload.
- Private participation record and optional end-of-session history.
- CSV exports: aggregate or named, with spreadsheet-formula protection.
- Optional complex mode with private skill observations that never affect selection.
- Strict, versioned JSON backup import/export with replace or merge.
- English (UK) / Simplified Chinese, light / dark / system theme.
- Installable PWA and sandboxed Electron desktop shells for Windows, macOS and Linux.

## What not to claim

- Do not say the data is encrypted. It is local, not encrypted.
- Do not say the installers are signed or notarised. They are unsigned; macOS needs right-click -> Open on first launch.
- Do not call the macOS DMG a one-click installer. Windows NSIS is one-click; Linux AppImage is portable; `.deb` is a package install; macOS is drag-to-Applications.
- Do not say a public Release, active Pages site or installer download already exists until `v1.0.0` has been tagged and the release workflow has completed.
- Do not claim GDPR/Safeguarding certification, an independent accessibility audit or a completed classroom pilot.

## Suggested social post

> Made Spotlight: a free, private classroom participation selector for teachers. Balanced turns, random draws, a projector that only shows the selected student, and optional skill notes that never affect who is picked. No accounts, no analytics, no cloud. Try the demo: https://purysho.github.io/Spotlight/

## Screenshots and hero

The README hero and screenshots are real captures from the production build with the fictional demo class:

- `public/icons/social-preview.png` — hero artwork (1600x900) from `scripts/hero.html`; regenerate with `npm run render:hero`.
- `public/screenshots/classes.jpg` — private workspace / demo class picker (English).
- `public/screenshots/session.jpg` — live session with a pending draw, stage preview and outcome buttons.
- `public/screenshots/stage.jpg` — single-screen stage showing only the chosen name and public progress.
- `public/screenshots/history.jpg` — private history summary kept on the device.
- `public/screenshots/zh-hans.jpg` — Simplified Chinese session UI.
- `public/screenshots/mobile.jpg` — session at 390px wide.

Regenerate the six screenshots with `npm run capture:screenshots` after `npm run build` (Playwright Chromium required). The capture script uses only the fictional 24-pupil demo class. Earlier shot-list ideas not captured yet: the neutral cover after leaving the stage, and the complex-mode skill matrix on a class page.

Desktop installers are still shown as pending until the `v1.0.0` tag publishes the GitHub Release; the README buttons start resolving at that point. Keep the "pending" wording in any copy written before the Release exists.
