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
   - `package` builds on four native runners: `windows-latest` (Windows x64 NSIS), `macos-latest` (macOS arm64 DMG), `macos-15-intel` (macOS x64 DMG) and `ubuntu-latest` (Linux x64 AppImage + `.deb`). Each runs a `--smoke` launch check against its unpacked build and uploads its installer(s) as a workflow artifact.
   - `verify` downloads all five installers, writes `SHA256SUMS.txt`, re-verifies every checksum and uploads the checksums as the `spotlight-checksums` artifact.
   - `publish` runs only for a pushed `v*` tag and the workflow's only `contents: write` permission. It re-verifies the five assets against `SHA256SUMS.txt`, refuses to overwrite an existing Release, then runs `gh release create` for `v1.0.0` using `docs/release-notes-v1.0.0.md`.
6. Open **Releases** and confirm all six files are attached. The PWA's "Not released yet" tags can then be updated in a later commit (the app intentionally keeps them pending until assets really exist).

### Test packaging without publishing (manual run)

Open **Actions -> Build desktop apps -> Run workflow**, choose the branch and run it. The same `package` jobs build all five installers and run the unpacked `--smoke` checks, and `verify` checksums everything, but `publish` is skipped because the run is not a `v*` tag. When the run finishes, its **Summary** page lists five downloadable artifacts kept for seven days:

| Artifact | Contents |
| --- | --- |
| `spotlight-windows-x64` | `Spotlight-Windows-x64-Setup.exe` |
| `spotlight-macos-arm64` | `Spotlight-macOS-arm64.dmg` |
| `spotlight-macos-x64` | `Spotlight-macOS-x64.dmg` |
| `spotlight-linux-x64` | `Spotlight-Linux-x64.AppImage` and `Spotlight-Linux-x64.deb` |
| `spotlight-checksums` | `SHA256SUMS.txt` |

Download them before the seven-day expiry. A manual run never creates or modifies a Release.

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

- Windows and macOS binaries are compiled only on native GitHub runners; they cannot be produced in a Linux workspace. Do not hand-upload a Linux-built Windows/macOS artifact.
- macOS DMGs are unsigned and un-notarised. Windows NSIS output is unsigned. Linux packages are unsigned.
- No automatic update server is configured. "Delete app data on uninstall" is disabled so pupil data survives reinstalling; see [Privacy](privacy.md) for manual data removal.
- The hosted PWA and desktop app share the same UI and local-storage model, but browser storage and Electron storage are separate workspaces; move data with JSON backup export/import.
