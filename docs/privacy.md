# Privacy and local data

Spotlight is designed so that pupil-level information stays on the teacher's own computer. There is no Spotlight account, backend, database server, analytics, telemetry, advertising or cloud sync.

## What is stored

| Data | Examples | Where it lives |
| --- | --- | --- |
| Classes and rosters | class title, display names, seat labels, inclusion setting | IndexedDB database `spotlight`, store `classes` |
| Active session | roster snapshot, counts, attendance, paused pupils, pending draw, outcomes, undo stack, seeded PRNG state, timer, question | IndexedDB `spotlight`, store `kv` |
| Private history (optional) | ended-session summaries and participation counts | IndexedDB `spotlight`, store `history` |
| Settings | language, appearance, history limit/opt-in, complex-mode switch | IndexedDB `spotlight`, store `kv` |
| Skills and observations | teacher-defined skill names and optional 1-5 ratings | inside each class record in `classes` |
| Projector mirror | selected display label, public question, mode label, coverage numbers and timer | `localStorage` key `spotlight-public-stage-v1` only |
| Backup files | a user-exported JSON copy | wherever the teacher saves the file |

Lists of pupil names are also kept inside the active session so that the projector and selection engine never need to query private storage.

## What the projector receives

The separate projector window and single-screen stage receive only a sanitised `PublicStagePayload`:

`sessionId`, `revision`, `locale`, `hasSelection`, `selectionKey`, `displayName`, `question`, `modeLabel`, `progress`, `timer`, `neutralNext`, `reducedMotion`.

The payload never contains the roster, display-name/seat-label mapping, attendance, paused pupils, invitation counts, event history, undo stack, notes, skill ratings, seed or PRNG state. The standalone projector route does not open IndexedDB. A validator rejects malformed payloads in both the sender and receiver.

## What leaves the device

Nothing that identifies a pupil or records participation is transmitted by Spotlight.

- The hosted PWA loads its static files from GitHub Pages over HTTPS. GitHub receives ordinary web-server request information (for example IP address and user agent) when files are loaded, as with any website. No roster, session, history or rating is included in those requests.
- The installed Electron app loads files through its private `app://spotlight` protocol and makes no runtime requests to the internet. Download links open `github.com` or `purysho.github.io` in the default browser only when the teacher clicks them.
- JSON and CSV exports are created locally from memory and downloaded/saved by the teacher. They are not uploaded.
- The service worker caches only same-origin application files. It does not contact third-party origins.

## Security boundary and limits

- Local data is **not encrypted**. Anyone who can open the teacher's operating-system account or browser profile may be able to read it. Use operating-system account protection and full-disk encryption where pupil data warrants it.
- Browser storage is tied to the origin and browser profile. Clearing site data, using a different browser or using private browsing creates a different, empty workspace.
- Electron stores its Chromium profile under the operating system's application-data location (typically `%APPDATA%\Spotlight` on Windows, `~/Library/Application Support/Spotlight` on macOS and `~/.config/Spotlight` on Linux). Uninstalling deliberately keeps this folder so reinstalling does not destroy pupil records; remove it manually to erase the data.
- Backups are plain JSON. Store them with the same care as the live data, and do not put them in a shared or public folder.
- The project does not claim GDPR, FERPA, KCSIE or other regulatory certification. Schools should apply their own retention, access and data-protection policies.

## Erasing data

- Use **Delete class** in the class detail page to remove one class and its history.
- Use **Clear history** on the History page to remove ended-session records.
- Clearing browser site data removes the PWA workspace.
- For Electron, remove the application-data folder listed above after closing Spotlight, or remove the whole operating-system user profile if the device is being reassigned.

Export a backup first if the records may be needed later.

## Backups and imported files

Backup import is strict: file size is bounded, JSON is parsed defensively, IDs and versions are checked, the active session is validated independently, and unknown future schema versions are rejected. Replace and merge are explicit choices. Imported or user-supplied CSV text is treated as plain text, never executable markup, and generated CSV cells are guarded against spreadsheet formula injection. See [Architecture](architecture.md) and [Testing](testing.md).
