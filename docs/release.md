# Release and installation guide

Spotlight version **1.0.0** is built from `purysho/Spotlight`. The only supported source of published installers is a GitHub Release created by `.github/workflows/desktop-release.yml`, which appears in the Actions tab as **Build desktop apps**, from a pushed `v1.0.0` tag. A manual workflow run builds, smoke-checks and verifies downloadable candidate artifacts but never creates a Release.

## Release assets

These five files are the complete installable set. Every tagged Release must contain all five plus `SHA256SUMS.txt`; `scripts/verify-artifacts.mjs` enforces the names, minimum sizes and checksums.

| Platform | File | Installation behaviour |
| --- | --- | --- |
| Windows x64 | `Spotlight-Windows-x64-Setup.exe` | Per-user NSIS installer: one-click install, optional launch, desktop and Start-menu shortcuts, no administrator prompt. |
| macOS Apple Silicon | `Spotlight-macOS-arm64.dmg` | Disk image containing Spotlight.app and an Applications shortcut. Open the image and drag Spotlight to Applications. |
| macOS Intel | `Spotlight-macOS-x64.dmg` | Same as above for Intel Macs. |
| Linux x64 | `Spotlight-Linux-x64.AppImage` | Portable single file. Make it executable and run; no installation step. |
| Linux x64 Debian/Ubuntu | `Spotlight-Linux-x64.deb` | Native package with desktop-menu entry; install through the software centre or `sudo apt install ./Spotlight-Linux-x64.deb`. |

**macOS is not a one-click or signed install.** The project has no Apple Developer ID certificate or notarisation credentials, so the DMGs are unsigned. On first launch macOS Gatekeeper may block the app; the teacher must right-click Spotlight.app, choose **Open**, then confirm. School-managed Macs may forbid unsigned apps. Windows SmartScreen may also show an "Unknown publisher" warning because the Windows installer is unsigned. Signing would require owner-supplied certificates and secrets and is outside this source archive.

## Publish from the GitHub Desktop upload

1. Upload the extracted `Spotlight/` folder as the `purysho/Spotlight` repository using GitHub Desktop (see the main README for the exact clicks) and push `main`.
2. On GitHub open **Settings -> Pages -> Build and deployment** and set **Source** to **GitHub Actions**. The `Deploy GitHub Pages` workflow then publishes the PWA at <https://purysho.github.io/Spotlight/>. If Actions asks for write access, enable **Settings -> Actions -> General -> Workflow permissions -> Read and write permissions**.
3. Confirm the **CI** workflow passes on the pushed commit.
4. Create and push tag `v1.0.0`. GitHub Desktop cannot push tags from its normal buttons; use **Repository -> Open in Terminal** (or Command Prompt) in the local repository:

   ```sh
   git tag v1.0.0
   git push origin v1.0.0
   ```

   The tag must equal `v` + the `version` field in `package.json`. The workflow fails before building if they differ. Do not create a GitHub Release by hand first: the publish job deliberately refuses to overwrite an existing Release.
5. Watch **Actions -> Build desktop apps**. The workflow runs four jobs in order:
   - `version` checks that the tag equals `v` + the `package.json` version.
   - `package` builds on three runner images: `windows-latest` (Windows x64 NSIS), `macos-15-intel` (both macOS DMGs) and `ubuntu-latest` (Linux x64 AppImage + `.deb`). The Apple Silicon DMG is cross-packaged on the Intel macOS image with `--mac dmg --arm64` (see the note below). Windows, the Intel DMG and both Linux packages run a `--smoke` launch check against their unpacked build; the Apple Silicon DMG is verified by mounting the image and checking the bundle version and arm64 Mach-O architecture (`scripts/verify-macos-dmg.mjs`). Each job uploads its installer(s) as a workflow artifact.
   - `verify` downloads all five installers, writes `SHA256SUMS.txt`, re-verifies every checksum and uploads the checksums as the `spotlight-checksums` artifact.
   - `publish` runs only for a pushed `v*` tag and the workflow's only `contents: write` permission. It re-verifies the five assets against `SHA256SUMS.txt`, refuses to overwrite an existing Release, then runs `gh release create` for `v1.0.0` using `docs/release-notes-v1.0.0.md`.
6. Open **Releases** and confirm all six files are attached. Only then switch the README and the app from "pending" to live in a follow-up commit — see [After the Release is published](#after-the-release-is-published).

### After the Release is published

The README buttons already point at `https://github.com/purysho/Spotlight/releases/latest/download/<asset>` for the five fixed filenames, so they start working the moment the Release exists. The app and README deliberately still say "pending" until then. Once the `v1.0.0` Release page shows `Spotlight-Windows-x64-Setup.exe`, `Spotlight-macOS-arm64.dmg`, `Spotlight-macOS-x64.dmg`, `Spotlight-Linux-x64.AppImage`, `Spotlight-Linux-x64.deb` and `SHA256SUMS.txt`:

- Remove the **Release status: pending** blockquote from `README.md` (keep the buttons and hero).
- In `src/App.tsx`, drop the `pending-tag` "Not released yet" chips from the download rows, and update `downloadPending` / `downloadUnavailable` in `src/i18n/en-GB.ts` and `zh-Hans.ts`.
- Update the pending notes in `HANDOFF.md`, `marketing/copy.md` and `docs/release-notes-v1.0.0.md`.
- Re-run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run verify:dist`, `npm run test:e2e`, then `npm run package:source` and upload through GitHub Desktop.

### README artwork and screenshots

- Hero: edit `scripts/hero.html`, then `npm run render:hero` writes `public/icons/social-preview.png` (1600x900). `.gitignore` excludes generated `public/icons/*.png` but keeps this file.
- Screenshots: `npm run build && npm run capture:screenshots` serves `dist/` on port 4187 and writes `public/screenshots/{classes,session,stage,history,zh-hans,mobile}.jpg` from the real UI with the fictional demo class. It needs Playwright Chromium (`npx playwright install chromium`); set `PLAYWRIGHT_CHROMIUM_PATH` to use a preinstalled browser.
- `scripts/package-source.py` allowlists those images so they ship in `Spotlight-source.zip`; every other binary stays out of the source archive.

### Test packaging without publishing (manual run)

Open **Actions -> Build desktop apps -> Run workflow**, choose the branch and run it. The same `package` jobs build and check all five installers, and `verify` checksums everything, but `publish` is skipped because the run is not a `v*` tag. When the run finishes, its **Summary** page lists five downloadable artifacts kept for seven days:

| Artifact | Contents |
| --- | --- |
| `spotlight-windows-x64` | `Spotlight-Windows-x64-Setup.exe` |
| `spotlight-macos-arm64` | `Spotlight-macOS-arm64.dmg` |
| `spotlight-macos-x64` | `Spotlight-macOS-x64.dmg` |
| `spotlight-linux-x64` | `Spotlight-Linux-x64.AppImage` and `Spotlight-Linux-x64.deb` |
| `spotlight-checksums` | `SHA256SUMS.txt` |

Download them before the seven-day expiry. A manual run never creates or modifies a Release.

### Why the Apple Silicon DMG is built on the Intel runner

GitHub's hosted arm64 macOS pool (`macos-latest`, `macos-15`, `macos-14`) is capacity-constrained. Jobs targeting it can sit in the queue for many minutes and then be cancelled before any step runs with "The job was not acquired by Runner of type hosted even after multiple attempts". Pinning a different arm64 label does not help because they share the same pool, while the Intel image (`macos-15-intel`) starts immediately.

Spotlight has no native modules, so electron-builder can package the official arm64 Electron runtime on the Intel image with `--mac dmg --arm64`. The resulting `Spotlight-macOS-arm64.dmg` is an Apple Silicon build, not a translation layer. The only trade-off is that an Intel runner cannot launch arm64 code, so this one artifact gets a mount + version + Mach-O architecture check (`scripts/verify-macos-dmg.mjs`) instead of the `--smoke` launch that the Windows, Intel macOS and Linux builds receive. Test the Apple Silicon DMG once on a real Apple Silicon Mac before sharing it widely. If GitHub's arm64 capacity recovers and you prefer a native launch smoke for it, change that matrix entry back to `os: macos-latest` with `check: launch`.

### If a job fails to start or the run stops early

- **"The job was not acquired by Runner of type hosted even after multiple attempts"** (often alongside an **Internal server error** annotation from GitHub): the GitHub-hosted runner could not be allocated before the job started. That is a GitHub capacity or service problem, not a problem with the build or the source.
- Fix: on the same run page use **Re-run failed jobs** (the circular-arrow button next to **Re-run all jobs**), or from a terminal:

  ```sh
  gh run rerun <run-id> --failed
  ```

  Only the failed job and the jobs after it (`verify`, and `publish` on a `v*` tag) run again. Artifacts already uploaded by the successful `package` jobs in the first attempt belong to the same run and are reused, so the installers that already built are not rebuilt.
- A run that is still queued on the old `macos-latest` entry was started from an older workflow file. Upload the updated workflow first, then cancel that run and start a new one. If the stuck run came from a `v1.0.0` tag push and no Release exists yet, move the tag to the updated commit (`git push origin :refs/tags/v1.0.0`, then delete and re-push `v1.0.0`) so the tag itself runs the updated workflow. Never move a tag after a Release has been published from it.
- To see which files are available from a completed run, open the run's **Summary** page or run `gh run download <run-id>`.
- The Node.js 20 deprecation lines under the job list are warnings about the GitHub action runtime, not build errors; they can be ignored until the workflow's action versions are next updated.

## Local commands

```sh
npm ci
npm run build && npm run verify:dist
npm run test:e2e
npm run build:desktop
npx electron-builder --linux --x64 --publish never -c.directories.output=/tmp/spotlight-release
xvfb-run -a node scripts/smoke-unpacked.mjs
node scripts/verify-artifacts.mjs <release-directory> --write-sums
node scripts/verify-artifacts.mjs <release-directory>
```

`npm run package:source` recreates the GitHub Desktop-ready `Spotlight-source.zip`. Generated dependencies, `dist/`, installers and caches are excluded.

## Workflow permissions and safety

- CI: read-only contents; typecheck, lint, unit tests, build, dist verification and Playwright.
- Pages: `pages: write` and `id-token: write`, deploying only `dist/`.
- Build desktop apps: workflow-level `contents: read`; `contents: write` is granted only to the `publish` job, which runs only when `version` reports `is_tag=true` (the tag equals `v` + `package.json` version) and the ref starts with `refs/tags/v`. Manual runs and their artifact uploads use the read-only token and never create a Release.
- The default GitHub token is sufficient; no repository secrets are required for unsigned builds. Signing/notarisation, if added later, must use repository secrets and must not be placed in the source archive.
- Nothing in the desktop workflows runs on a pull request, so fork code cannot obtain a write token.

## Known release limitations

- Windows and macOS binaries are compiled only on GitHub's hosted Windows and macOS runners; they cannot be produced in a Linux workspace. Do not hand-upload a Linux-built Windows/macOS artifact. The Apple Silicon DMG is cross-packaged on the Intel macOS runner and is verified by DMG mount and architecture check rather than a native launch smoke.
- macOS DMGs are unsigned and un-notarised. Windows NSIS output is unsigned. Linux packages are unsigned.
- No automatic update server is configured. "Delete app data on uninstall" is disabled so pupil data survives reinstalling; see [Privacy](privacy.md) for manual data removal.
- The hosted PWA and desktop app share the same UI and local-storage model, but browser storage and Electron storage are separate workspaces; move data with JSON backup export/import.
