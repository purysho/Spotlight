# Release and installation guide

Spotlight version **1.0.0** is built from `purysho/Spotlight`. The only supported source of published installers is a GitHub Release created by `.github/workflows/desktop-release.yml` from a pushed `v1.0.0` tag. A manual workflow run builds downloadable candidate artifacts but never creates a Release.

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
5. Watch **Actions -> Desktop release**. Four native jobs build Windows, macOS arm64, macOS x64 and Linux; each runs a `--smoke` launch check against its unpacked build. The publish job downloads the five artifacts, writes and verifies `SHA256SUMS.txt`, refuses an existing Release, then runs `gh release create` for `v1.0.0` using `docs/release-notes-v1.0.0.md`.
6. Open **Releases** and confirm all six files are attached. The PWA's "Not released yet" tags can then be updated in a later commit (the app intentionally keeps them pending until assets really exist).

A manual **Run workflow** on `Desktop release` builds candidate artifacts for seven days without publishing. This is the safe way to test packaging before tagging.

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
- Desktop release: `contents: write` only for the publish job's token; uploads are candidate artifacts, and publication happens only when `GITHUB_REF_TYPE=tag` and the tag starts with `v`.
- The default GitHub token is sufficient; no repository secrets are required for unsigned builds. Signing/notarisation, if added later, must use repository secrets and must not be placed in the source archive.
- Nothing in the desktop workflows runs on a pull request, so fork code cannot obtain a write token.

## Known release limitations

- Windows and macOS binaries are compiled only on native GitHub runners; they cannot be produced in a Linux workspace. Do not hand-upload a Linux-built Windows/macOS artifact.
- macOS DMGs are unsigned and un-notarised. Windows NSIS output is unsigned. Linux packages are unsigned.
- No automatic update server is configured. "Delete app data on uninstall" is disabled so pupil data survives reinstalling; see [Privacy](privacy.md) for manual data removal.
- The hosted PWA and desktop app share the same UI and local-storage model, but browser storage and Electron storage are separate workspaces; move data with JSON backup export/import.
