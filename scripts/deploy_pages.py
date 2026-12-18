#!/usr/bin/env python3
"""
deploy_pages.py — Build web/dist and deploy it to the `gh-pages` branch
on GitHub (requires only standard `repo` scope, no `workflow` scope).

Uses a temporary Git index + `commit-tree` with `HEAD` (`main`) as a merge
ancestor so identical blobs in `web/public/synced-data/` and `web/public/fonts/`
already present on `origin/main` are reused on GitHub without re-uploading
tens of megabytes on every deploy.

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


def make_env(extra: dict[str, str] | None = None) -> dict[str, str]:
    env = os.environ.copy()
    env["PATH"] = f"/opt/homebrew/bin:/usr/local/bin:{Path.home() / '.local/bin'}:{env.get('PATH', '')}"
    if extra:
        env.update(extra)
    return env


def run(cmd: list[str], cwd: Path = ROOT, extra_env: dict[str, str] | None = None) -> str:
    res = subprocess.run(
        cmd,
        cwd=str(cwd),
        env=make_env(extra_env),
        check=True,
        text=True,
        capture_output=True,
    )
    return res.stdout.strip()


def ref_exists(ref: str) -> bool:
    res = subprocess.run(
        ["git", "rev-parse", "--verify", "--quiet", ref],
        cwd=str(ROOT),
        env=make_env(),
        capture_output=True,
    )
    return res.returncode == 0


def main() -> int:
    print("1. Type-checking (tsc --noEmit) & building web/dist ...")
    subprocess.run(["npx", "tsc", "--noEmit"], cwd=str(WEB_DIR), env=make_env(), check=True)
    subprocess.run(["npm", "run", "build"], cwd=str(WEB_DIR), env=make_env(), check=True)

    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        stage_dir = tmp_path / "site"
        stage_dir.mkdir(parents=True, exist_ok=True)
        for item in DIST_DIR.iterdir():
            dest = stage_dir / item.name
            if item.is_dir():
                shutil.copytree(item, dest)
            else:
                shutil.copy2(item, dest)
        handwritten_src = ROOT / "build" / "web"
        if handwritten_src.exists():
            shutil.copytree(handwritten_src, stage_dir / "handwritten", dirs_exist_ok=True)
            print("   Included build/web -> /handwritten/")
        (stage_dir / ".nojekyll").write_text("", encoding="utf-8")

        tmp_index = str(tmp_path / "gh_pages.index")
        git_env = {
            "GIT_INDEX_FILE": tmp_index,
            "GIT_WORK_TREE": str(stage_dir),
        }

        print("2. Writing gh-pages tree ...")
        run(["git", "add", "--all"], cwd=ROOT, extra_env=git_env)
        tree_sha = run(["git", "write-tree"], cwd=ROOT, extra_env=git_env)

        parents: list[str] = []
        if ref_exists("refs/remotes/origin/gh-pages"):
            parents.extend(["-p", run(["git", "rev-parse", "refs/remotes/origin/gh-pages"])])
        if ref_exists("HEAD"):
            head_sha = run(["git", "rev-parse", "HEAD"])
            if head_sha not in parents:
                parents.extend(["-p", head_sha])

        commit_cmd = ["git", "commit-tree", tree_sha, *parents, "-m", "Deploy web/dist to GitHub Pages"]
        commit_sha = run(commit_cmd, cwd=ROOT)
        run(["git", "update-ref", "refs/heads/gh-pages", commit_sha], cwd=ROOT)

    print("3. Pushing gh-pages to origin (reusing synced blobs from main) ...")
    subprocess.run(
        ["git", "push", "--force", "origin", "gh-pages"],
        cwd=str(ROOT),
        env=make_env(),
        check=True,
    )
    print("[OK] Deployed web/dist to origin/gh-pages!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
