# Security policy

## Supported versions

| Version | Security fixes |
| --- | --- |
| 1.0.x | Supported |

## Reporting a vulnerability

Please do not publish exploit details or real pupil data in a public issue. Use GitHub's private **Security -> Report a vulnerability** form on `purysho/Spotlight` if it is available; otherwise contact Oliver Mclennan (Purysho) through the contact method on the repository profile and include only the minimum information needed to reproduce the problem.

Useful reports include the affected version, browser or operating system, a description of the impact and steps to reproduce with fictional data. Never attach a real class roster, backup file or local IndexedDB export.

## Security model in brief

- Spotlight has no backend and transmits no pupil data. Browser/Electron storage is the only persistent data store and is **not encrypted**; see [docs/privacy.md](docs/privacy.md).
- The Electron shell uses `contextIsolation`, Chromium sandboxing, no Node integration, a fixed custom protocol, denied permissions/popups/navigation and an allowlist for external links. The projector window has no preload bridge.
- The projector receives only a validated public payload. Imported backups, JSON and CSV input are treated as untrusted data and validated before use.
- Distribution builds are currently unsigned. Verify downloaded installers against `SHA256SUMS.txt` from the tagged GitHub Release before installing.

## Out of scope

- Someone with access to the teacher's unlocked device or browser profile can read local data; full-disk encryption and operating-system account security are deployment responsibilities.
- Lost devices, unencrypted backup files, screenshots of the projector and school-policy compliance are not controlled by the application.
- Vulnerabilities in Electron, Chromium, Vite, React or other dependencies that are already fixed in a supported upstream release should be reported upstream; dependency update pull requests are welcome.
