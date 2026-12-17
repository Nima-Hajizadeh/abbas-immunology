#!/usr/bin/env python3
"""
publish_pdf_releases.py — Upload all optimized chapter PDFs in dist-pdf/chXX/
to a GitHub Release (`pdfs-latest`) and generate data/pdf-releases.json so the
web app serves instant Direct Streaming Downloads with `Content-Disposition: attachment`
(without bloating git/gh-pages or using RAM-heavy fetch->Blob buffering).

Usage:
    .venv/bin/python scripts/publish_pdf_releases.py
    .venv/bin/python scripts/publish_pdf_releases.py --tag pdfs-latest
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST_PDF = ROOT / "dist-pdf"
OUT_MAP = ROOT / "data" / "pdf-releases.json"
DEFAULT_TAG = "pdfs-latest"
VALID_LAYERS = ("full", "quick", "exam-sheet", "qbank")


def make_env() -> dict[str, str]:
    env = os.environ.copy()
    env["PATH"] = f"/opt/homebrew/bin:/usr/local/bin:{Path.home() / '.local/bin'}:{env.get('PATH', '')}"
    return env


def run_cmd(cmd: list[str], check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        cmd,
        cwd=str(ROOT),
        env=make_env(),
        text=True,
        capture_output=True,
        check=check,
    )


def detect_github_repo() -> str:
    res = run_cmd(["git", "remote", "get-url", "origin"])
    url = res.stdout.strip()
    m = re.search(r"github\.com[:/]([^/]+/[^/.]+?)(?:\.git)?$", url)
    if not m:
        raise RuntimeError(f"Could not parse GitHub owner/repo from origin URL: {url}")
    return m.group(1)


def main() -> int:
    parser = argparse.ArgumentParser(description="Publish chapter PDFs to GitHub Releases")
    parser.add_argument("--tag", default=DEFAULT_TAG, help="GitHub Release tag (default: pdfs-latest)")
    parser.add_argument("--dry-run", action="store_true", help="Write data/pdf-releases.json without uploading")
    args = parser.parse_args()

    gh_bin = shutil.which("gh", path=make_env()["PATH"])
    if not gh_bin and not args.dry_run:
        raise RuntimeError("GitHub CLI (gh) not found in PATH.")

    repo = detect_github_repo()
    tag = args.tag.strip()

    pdf_entries: list[tuple[str, str, Path, str]] = []
    for ch_dir in sorted(DIST_PDF.glob("ch*")):
        m = re.match(r"^ch(\d{2})$", ch_dir.name)
        if not m:
            continue
        code = ch_dir.name
        num_str = m.group(1)
        for layer in VALID_LAYERS:
            src = ch_dir / f"{layer}.pdf"
            if src.exists() and src.stat().st_size > 0:
                asset_name = f"Abbas-Ch{num_str}-{layer}.pdf"
                pdf_entries.append((code, layer, src, asset_name))

    if not pdf_entries:
        print("[SKIP] No chapter PDFs found in dist-pdf/ch*/")
        return 0

    release_map: dict[str, dict[str, str]] = {}
    for code, layer, _, asset_name in pdf_entries:
        release_map.setdefault(code, {})[layer] = (
            f"https://github.com/{repo}/releases/download/{tag}/{asset_name}"
        )

    if not args.dry_run:
        # Ensure release exists
        view_res = run_cmd([gh_bin, "release", "view", tag, "--repo", repo], check=False)
        if view_res.returncode != 0:
            print(f"[INFO] Creating GitHub Release '{tag}' on {repo} ...")
            run_cmd([
                gh_bin,
                "release",
                "create",
                tag,
                "--repo",
                repo,
                "--title",
                "Abbas Immunology — Optimized Academic PDFs",
                "--notes",
                "Direct streaming PDF archive for Abbas Immunology (11e) chapters (full, quick, exam-sheet, qbank).",
            ])

        with tempfile.TemporaryDirectory(prefix="abbas_release_pdfs_") as tmp_str:
            tmp_dir = Path(tmp_str)
            upload_paths: list[str] = []
            for _, _, src, asset_name in pdf_entries:
                staged = tmp_dir / asset_name
                shutil.copy2(src, staged)
                upload_paths.append(str(staged))

            print(f"[INFO] Uploading {len(upload_paths)} PDF assets to release '{tag}' ...")
            run_cmd([gh_bin, "release", "upload", tag, "--repo", repo, "--clobber", *upload_paths])

    OUT_MAP.parent.mkdir(parents=True, exist_ok=True)
    OUT_MAP.write_text(json.dumps(release_map, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[OK] Updated {OUT_MAP.relative_to(ROOT)} with {len(pdf_entries)} GitHub Release PDF URLs (tag: {tag}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
