#!/usr/bin/env python3
"""Create a clean, GitHub Desktop-friendly source archive for Spotlight.

The archive has a single top-level Spotlight/ folder and never includes
dependencies, build output, local preview artifacts, caches or .git data.
"""
from __future__ import annotations

import os
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "Spotlight-source.zip"
TOP = "Spotlight"

ROOT_FILES = [
    ".gitignore",
    ".oxlintrc.json",
    "AGENTS.md",
    "CHANGELOG.md",
    "CONTRIBUTING.md",
    "HANDOFF.md",
    "LICENSE",
    "README.md",
    "SECURITY.md",
    "electron-builder.yml",
    "index.html",
    "package.json",
    "package-lock.json",
    "playwright.config.ts",
    "tsconfig.json",
    "vite.config.ts",
    "vitest.config.ts",
]

SOURCE_DIRS = ["src", "tests"]
OPTIONAL_DIRS = ["public", "electron", "scripts", "docs", "marketing", ".github"]
FORBIDDEN_PARTS = {"node_modules", "dist", "dist-desktop", "release", "artifacts", ".cache-logs", ".git", ".freecode", "test-results", "playwright-report"}
FORBIDDEN_SUFFIXES = {".zip", ".log", ".png", ".jpg", ".jpeg", ".webp", ".mp4", ".webm"}


def readme_artwork(rel: Path) -> bool:
    """Binary artwork the README embeds (hero + screenshot tables) ships with the source.

    Everything else binary (build output, captures, videos) stays out of the archive.
    """
    if rel.as_posix() == "public/icons/social-preview.png":
        return True
    return (
        len(rel.parts) == 3
        and rel.parts[0] == "public"
        and rel.parts[1] == "screenshots"
        and rel.suffix.lower() in {".jpg", ".jpeg", ".png"}
    )


def wanted(path: Path) -> bool:
    rel = path.relative_to(ROOT)
    if any(part in FORBIDDEN_PARTS for part in rel.parts):
        return False
    if path.suffix.lower() in FORBIDDEN_SUFFIXES and not readme_artwork(rel):
        return False
    if path.name in {".DS_Store", "Thumbs.db"} or path.name.startswith(".env"):
        return False
    return True


def collect() -> list[Path]:
    files: list[Path] = []
    for name in ROOT_FILES:
        path = ROOT / name
        if not path.is_file():
            raise SystemExit(f"Required file missing: {name}")
        files.append(path)
    for dirname in SOURCE_DIRS + OPTIONAL_DIRS:
        base = ROOT / dirname
        if not base.is_dir():
            continue
        for path in base.rglob("*"):
            if path.is_file() and "__pycache__" not in path.parts and wanted(path):
                files.append(path)
    return sorted(set(files), key=lambda p: p.relative_to(ROOT).as_posix())


def main() -> int:
    files = collect()
    if not files:
        raise SystemExit("No files to package")
    tmp = OUTPUT.with_suffix(".zip.tmp")
    if tmp.exists():
        tmp.unlink()
    with zipfile.ZipFile(tmp, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for path in files:
            rel = path.relative_to(ROOT).as_posix()
            zf.write(path, f"{TOP}/{rel}")
    os.replace(tmp, OUTPUT)

    with zipfile.ZipFile(OUTPUT) as zf:
        bad = zf.testzip()
        if bad is not None:
            raise SystemExit(f"Corrupt archive entry: {bad}")
        names = zf.namelist()
        required = [
            f"{TOP}/README.md",
            f"{TOP}/package.json",
            f"{TOP}/package-lock.json",
            f"{TOP}/src/App.tsx",
            f"{TOP}/src/domain/engine.ts",
            f"{TOP}/src/styles/app.css",
            f"{TOP}/electron/main.cjs",
            f"{TOP}/electron-builder.yml",
            f"{TOP}/docs/release-notes-v1.0.0.md",
            f"{TOP}/.github/workflows/desktop-release.yml",
            f"{TOP}/scripts/verify-macos-dmg.mjs",
            f"{TOP}/.github/workflows/pages.yml",
            f"{TOP}/scripts/hero.html",
            f"{TOP}/scripts/render-hero.mjs",
            f"{TOP}/scripts/capture-screenshots.mjs",
            f"{TOP}/public/icons/social-preview.png",
            f"{TOP}/public/screenshots/.gitkeep",
            f"{TOP}/public/screenshots/classes.jpg",
            f"{TOP}/public/screenshots/session.jpg",
            f"{TOP}/public/screenshots/stage.jpg",
            f"{TOP}/public/screenshots/history.jpg",
            f"{TOP}/public/screenshots/zh-hans.jpg",
            f"{TOP}/public/screenshots/mobile.jpg",
        ]
        missing = [name for name in required if name not in names]
        if missing:
            raise SystemExit(f"Archive missing required entries: {missing}")
        unsafe = [name for name in names if name.startswith("/") or ".." in name.split("/") or not name.startswith(f"{TOP}/")]
        forbidden = [name for name in names if any(f"/{part}/" in name for part in FORBIDDEN_PARTS) or name.endswith(".zip")]
        if unsafe or forbidden:
            raise SystemExit(f"Archive contains unsafe or forbidden entries: {unsafe + forbidden}")
    size = OUTPUT.stat().st_size
    print(f"Created {OUTPUT.name}: {len(files)} files, {size} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
