#!/usr/bin/env python3
"""
deploy_pages.py — Build web/dist and deploy it directly to the `gh-pages` branch
on GitHub (works with standard `repo` scope, no `workflow` scope required).

Usage:
    .venv/bin/python scripts/deploy_pages.py
"""

from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web"
DIST_DIR = WEB_DIR / "dist"


def run(cmd: list[str], cwd: Path = ROOT, env: dict[str, str] | None = None) -> None:
    merged_env = os.environ.copy()
    merged_env["PATH"] = f"/opt/homebrew/bin:/usr/local/bin:{Path.home() / '.local/bin'}:{merged_env.get('PATH', '')}"
    if env:
        merged_env.update(env)
    subprocess.run(cmd, cwd=str(cwd), env=merged_env, check=True)


def main() -> int:
    print("1. Building web/dist ...")
    run(["npm", "run", "build"], cwd=WEB_DIR)

    remote_url = subprocess.check_output(
        ["git", "remote", "get-url", "origin"], cwd=str(ROOT), text=True
    ).strip()

    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        print("2. Preparing gh-pages worktree ...")
        run(["git", "init", "-b", "gh-pages"], cwd=tmp_path)
        run(["git", "config", "http.postBuffer", "524288000"], cwd=tmp_path)
        run(["git", "config", "http.lowSpeedLimit", "0"], cwd=tmp_path)
        run(["git", "config", "http.lowSpeedTime", "999999"], cwd=tmp_path)
        run(["git", "remote", "add", "origin", remote_url], cwd=tmp_path)

        # Copy built static site + .nojekyll
        for item in DIST_DIR.iterdir():
            dest = tmp_path / item.name
            if item.is_dir():
                shutil.copytree(item, dest)
            else:
                shutil.copy2(item, dest)
        (tmp_path / ".nojekyll").write_text("", encoding="utf-8")

        run(["git", "add", "."], cwd=tmp_path)
        run(["git", "commit", "-m", "Deploy Abbas Immunology to GitHub Pages"], cwd=tmp_path)
        print("3. Pushing to origin/gh-pages ...")
        run(["git", "push", "--force", "origin", "gh-pages"], cwd=tmp_path)

    print("[OK] Deployed web/dist to origin/gh-pages!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
