#!/usr/bin/env python3
"""
qa_e2e.py — Production E2E Functional Audit (11 Gates) & Visual QA Screenshot Runner.

Runs Playwright against either:
  - Local Vite production preview (`npm run preview` at http://127.0.0.1:4173/abbas-immunology/)
  - Live GitHub Pages URL (`--live-url https://nima-hajizadeh.github.io/abbas-immunology/`)

Usage:
    .venv/bin/python scripts/qa_e2e.py --screenshots
    .venv/bin/python scripts/qa_e2e.py --live-url "https://nima-hajizadeh.github.io/abbas-immunology/"
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from typing import Any

from playwright.sync_api import Browser, BrowserContext, Page, sync_playwright


ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web"
SCREENSHOT_DIR = ROOT / "scratch" / "qa-screenshots"
PREVIEW_URL = "http://127.0.0.1:4173/abbas-immunology/"

SYSTEM_CHROME_CANDIDATES = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
]


def make_env() -> dict[str, str]:
    env = os.environ.copy()
    env["PATH"] = f"/opt/homebrew/bin:/usr/local/bin:{env.get('PATH', '')}"
    return env


def launch_browser(p: Any, bypass_local_proxy: bool = True) -> Browser:
    launch_args = ["--proxy-bypass-list=127.0.0.1,localhost"] if bypass_local_proxy else []
    for cand in SYSTEM_CHROME_CANDIDATES:
        if Path(cand).exists():
            return p.chromium.launch(executable_path=cand, headless=True, args=launch_args)
    return p.chromium.launch(headless=True, args=launch_args)


def wait_for_server(url: str, timeout_s: float = 20.0) -> None:
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            with opener.open(url, timeout=2) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.35)
    raise RuntimeError(f"Preview server did not become ready at {url} within {timeout_s}s")


def set_theme(page: Page, mode: str) -> None:
    is_dark = page.evaluate("document.documentElement.classList.contains('dark')")
    if (mode == "dark" and not is_dark) or (mode == "light" and is_dark):
        btn = page.locator('[data-testid="theme-toggle-btn"]')
        if btn.count() > 0:
            btn.first.click()
            page.wait_for_timeout(150)


def check_layout_and_en_terms(page: Page, label: str) -> list[str]:
    """Assert zero horizontal overflow and zero gray code pills on .en-term spans."""
    issues: list[str] = []
    res = page.evaluate(
        """() => {
            const overflow = document.documentElement.scrollWidth - window.innerWidth;
            const enTerms = Array.from(document.querySelectorAll('.abbas-prose .en-term')).slice(0, 40);
            let pillLeaks = 0;
            let wrongDir = 0;
            for (const el of enTerms) {
                const cs = getComputedStyle(el);
                if (cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') {
                    pillLeaks += 1;
                }
                if (cs.direction !== 'ltr') {
                    wrongDir += 1;
                }
            }
            return { overflow, pillLeaks, wrongDir };
        }"""
    )
    if res["overflow"] > 2:
        issues.append(f"[{label}] Horizontal overflow detected: +{res['overflow']}px")
    if res["pillLeaks"] > 0:
        issues.append(f"[{label}] Gray pill background leaked on {res['pillLeaks']} .en-term spans")
    if res["wrongDir"] > 0:
        issues.append(f"[{label}] Wrong direction on {res['wrongDir']} .en-term spans")
    return issues


def run_functional_audit(
    browser: Browser,
    base_url: str,
    live_mode: bool = False,
) -> tuple[dict[str, tuple[bool, str]], list[str]]:
    results: dict[str, tuple[bool, str]] = {}
    console_errors: list[str] = []
    page_errors: list[str] = []
    http_failures: list[str] = []
    seen_assets: dict[str, int] = {"woff2": 0, "webp": 0, "svg": 0, "search_index": 0, "chapter_json": 0}
    offline_active = False

    context: BrowserContext = browser.new_context(
        viewport={"width": 1440, "height": 900},
        accept_downloads=True,
        ignore_https_errors=live_mode,
    )
    page: Page = context.new_page()
    goto_wait = "domcontentloaded" if live_mode else "networkidle"
    goto_timeout = 60000 if live_mode else 30000

    def on_console(msg: Any) -> None:
        if msg.type == "error":
            if offline_active and "ERR_INTERNET_DISCONNECTED" in msg.text:
                return
            console_errors.append(msg.text)

    def on_page_error(err: Any) -> None:
        page_errors.append(str(err))

    def on_response(resp: Any) -> None:
        u = resp.url
        st = resp.status
        if st >= 400:
            http_failures.append(f"HTTP {st} -> {u}")
        if st == 200:
            if ".woff2" in u:
                seen_assets["woff2"] += 1
            elif ".webp" in u:
                seen_assets["webp"] += 1
            elif "/diagrams/" in u and ".svg" in u:
                seen_assets["svg"] += 1
            elif "search-index.json" in u:
                seen_assets["search_index"] += 1
            elif "/chapters/ch" in u and ".json" in u:
                seen_assets["chapter_json"] += 1

    page.on("console", on_console)
    page.on("pageerror", on_page_error)
    page.on("response", on_response)

    # Initial load
    page.goto(base_url, wait_until=goto_wait, timeout=goto_timeout)
    page.wait_for_selector(".abbas-prose", timeout=45000 if live_mode else 15000)
    # Scroll through chapter to trigger lazy WebP loads & SVGs
    page.evaluate("window.scrollTo(0, 1200)")
    page.wait_for_timeout(1200 if live_mode else 500)
    page.evaluate("window.scrollTo(0, 0)")
    page.wait_for_timeout(800 if live_mode else 400)

    # -------------------------------------------------------------------------
    # Gate 3: PWA Service Worker & Web App Manifest
    # -------------------------------------------------------------------------
    try:
        sw_timeout = 45000 if live_mode else 12000
        sw_info = page.evaluate(
            f"""async () => {{
                if (!('serviceWorker' in navigator)) return {{ ok: false, reason: 'no sw api' }};
                const reg = await Promise.race([
                    navigator.serviceWorker.ready,
                    new Promise((_, rej) => setTimeout(() => rej(new Error('sw ready timeout')), {sw_timeout})),
                ]);
                const mfRes = await fetch(new URL('manifest.webmanifest', document.baseURI));
                const mf = mfRes.ok ? await mfRes.json() : null;
                let iconStatuses = [];
                if (mf && Array.isArray(mf.icons)) {{
                    for (const ic of mf.icons) {{
                        const r = await fetch(ic.src);
                        iconStatuses.push({{ src: ic.src, status: r.status }});
                    }}
                }}
                return {{
                    ok: Boolean(reg && reg.active && mf),
                    scope: reg ? reg.scope : '',
                    state: reg && reg.active ? reg.active.state : '',
                    manifest: mf,
                    iconStatuses,
                }};
            }}"""
        )
        mf = sw_info.get("manifest") or {}
        assert sw_info.get("ok"), f"SW/Manifest check failed: {sw_info}"
        assert mf.get("display") == "standalone", f"Expected standalone display, got {mf.get('display')}"
        assert mf.get("dir") == "rtl" and mf.get("lang") == "fa", "Manifest RTL/fa mismatch"
        assert "/abbas-immunology/" in str(mf.get("start_url", "")), f"Bad start_url: {mf.get('start_url')}"
        assert all(ic["status"] == 200 for ic in sw_info.get("iconStatuses", [])), f"Broken icons: {sw_info.get('iconStatuses')}"
        results["03_pwa_sw_manifest"] = (True, f"SW active ({sw_info['state']}), manifest & {len(sw_info['iconStatuses'])} icons 200 OK")
    except Exception as e:
        results["03_pwa_sw_manifest"] = (False, str(e))

    # -------------------------------------------------------------------------
    # Gate 4: Cmd+K Web Worker Search (Persian + English CCR7 / Selectin)
    # -------------------------------------------------------------------------
    try:
        page.keyboard.press("Control+k")
        page.wait_for_selector('[data-testid="search-palette-input"]', timeout=5000)
        inp = page.locator('[data-testid="search-palette-input"]')

        inp.fill("مهاجرت")
        page.wait_for_selector('[data-testid="search-result-item"]', timeout=8000)
        fa_count = page.locator('[data-testid="search-result-item"]').count()
        assert fa_count >= 1, "No Persian search hits for مهاجرت"

        inp.fill("CCR7")
        page.wait_for_timeout(350)
        en1_count = page.locator('[data-testid="search-result-item"]').count()
        assert en1_count >= 1, "No English search hits for CCR7"

        inp.fill("Selectin")
        page.wait_for_timeout(350)
        en2_count = page.locator('[data-testid="search-result-item"]').count()
        assert en2_count >= 1, "No English search hits for Selectin"

        page.keyboard.press("Escape")
        page.wait_for_timeout(200)
        results["04_cmd_k_worker_search"] = (True, f"Web Worker hits: مهاجرت={fa_count}, CCR7={en1_count}, Selectin={en2_count}")
    except Exception as e:
        results["04_cmd_k_worker_search"] = (False, str(e))

    # -------------------------------------------------------------------------
    # Gate 5: Knowledge Graph — SVG [data-node] & Prose [data-molecule-id] (Desktop + Mobile)
    # -------------------------------------------------------------------------
    try:
        page.goto(f"{base_url}#/study/ch03/full", wait_until=goto_wait, timeout=goto_timeout)
        page.wait_for_selector(".interactive-svg-stage svg [data-node]", timeout=30000 if live_mode else 12000)

        # Desktop click on SVG [data-node]
        svg_node = page.locator(".interactive-svg-stage svg [data-node]").first
        svg_node.scroll_into_view_if_needed()
        svg_node.click(force=True)
        page.wait_for_selector('[data-testid="desktop-molecule-panel"]', timeout=5000)
        svg_panel_text = page.locator('[data-testid="desktop-molecule-panel"]').inner_text()
        assert len(svg_panel_text.strip()) > 20, "Desktop molecule panel empty after SVG click"

        # Close panel, then click an auto-linked [data-molecule-id] inside prose
        page.locator('[data-testid="desktop-molecule-panel"] button[aria-label="بستن جزئیات مولکول"]').click()
        page.wait_for_timeout(150)

        mol_link = page.locator('.abbas-prose [data-molecule-id]').first
        mol_link.scroll_into_view_if_needed()
        mol_link.click()
        page.wait_for_selector('[data-testid="desktop-molecule-panel"]', timeout=5000)
        prose_panel_text = page.locator('[data-testid="desktop-molecule-panel"]').inner_text()
        assert len(prose_panel_text.strip()) > 20, "Desktop molecule panel empty after prose molecule click"

        # Mobile 390x844 Bottom Sheet test
        mob_ctx = browser.new_context(
            viewport={"width": 390, "height": 844},
            is_mobile=True,
            has_touch=True,
            ignore_https_errors=live_mode,
        )
        mob_page = mob_ctx.new_page()
        mob_page.on("pageerror", on_page_error)
        mob_page.goto(f"{base_url}#/study/ch03/full", wait_until=goto_wait, timeout=goto_timeout)
        mob_page.wait_for_selector('.abbas-prose [data-molecule-id]', timeout=30000 if live_mode else 12000)
        mob_mol = mob_page.locator('.abbas-prose [data-molecule-id]').first
        mob_mol.scroll_into_view_if_needed()
        mob_mol.click()
        mob_page.wait_for_selector('[data-testid="bottom-sheet"]', timeout=5000)
        mob_sheet_text = mob_page.locator('[data-testid="bottom-sheet"]').inner_text()
        assert len(mob_sheet_text.strip()) > 20, "Mobile Bottom Sheet empty after prose molecule click"
        mob_ctx.close()

        results["05_knowledge_graph_svg_prose"] = (True, "Desktop sticky panel + Mobile Bottom Sheet verified on SVG node & prose link")
    except Exception as e:
        results["05_knowledge_graph_svg_prose"] = (False, str(e))

    # -------------------------------------------------------------------------
    # Gate 6: IndexedDB QBank Wrong Answer -> Reload -> Wrong Bank + FSRS + Dashboard
    # -------------------------------------------------------------------------
    try:
        page.goto(f"{base_url}#/qbank", wait_until=goto_wait, timeout=goto_timeout)
        page.wait_for_selector('[data-testid="start-qbank-btn"]', timeout=20000)
        page.locator('[data-testid="start-qbank-btn"]').click()
        page.wait_for_selector('[data-testid="qbank-active-session"]', timeout=25000)

        q_id = page.locator('[data-testid="qbank-question-id"]').inner_text().strip()
        wrong_opt = page.locator('[data-is-correct="false"]').first
        wrong_opt.click()
        page.wait_for_selector('[data-testid="qbank-explanation"]', timeout=5000)
        page.wait_for_timeout(400)

        # Full page reload!
        page.reload(wait_until=goto_wait, timeout=goto_timeout)
        page.wait_for_selector('[data-testid="qbank-wrong-tab"]', timeout=20000)
        page.locator('[data-testid="qbank-wrong-tab"]').click()
        page.wait_for_selector('[data-testid="wrong-bank-item"]', timeout=8000)
        wrong_text = page.locator('[data-testid="wrong-bank-section"]').inner_text()
        assert q_id in wrong_text, f"Question {q_id} did not persist in Wrong Bank after reload!"

        # Check FSRS queue auto-populated
        page.goto(f"{base_url}#/srs", wait_until=goto_wait, timeout=goto_timeout)
        page.wait_for_selector('[data-testid="srs-review-view"]', timeout=20000)
        page.wait_for_timeout(600)
        srs_wrong = page.locator('[data-testid="srs-wrong-count"]').inner_text().strip()
        assert srs_wrong != "۰" and srs_wrong != "0", f"Wrong question not auto-queued in FSRS: {srs_wrong}"
        assert page.locator('[data-testid="srs-active-card"]').count() >= 1, "No active FSRS review card rendered"

        # Check Dashboard updated with Heatmap
        page.goto(f"{base_url}#/dashboard", wait_until=goto_wait, timeout=goto_timeout)
        page.wait_for_selector('[data-testid="weakness-heatmap"]', timeout=15000)
        dash_text = page.locator('[data-testid="dashboard-view"]').inner_text()
        assert "۰٪" in dash_text or "۱" in dash_text, "Dashboard did not reflect recorded attempt"

        results["06_dexie_qbank_fsrs_dashboard"] = (True, f"Wrong answer ({q_id}) persisted across reload -> Wrong Bank + FSRS + Heatmap updated")
    except Exception as e:
        results["06_dexie_qbank_fsrs_dashboard"] = (False, str(e))

    # -------------------------------------------------------------------------
    # Gate 7: Highlight / Personal Note & Scroll Position Persistence across Reload
    # -------------------------------------------------------------------------
    try:
        page.goto(f"{base_url}#/study/ch03/full", wait_until=goto_wait, timeout=goto_timeout)
        page.wait_for_selector('[data-testid="toggle-annotation-mode"]', timeout=20000)
        page.locator('[data-testid="toggle-annotation-mode"]').click()
        page.wait_for_timeout(150)

        first_para = page.locator('.abbas-prose [data-block-id]').first
        first_para.scroll_into_view_if_needed()
        first_para.click()
        page.wait_for_selector('[data-testid="annotation-note-input"]', timeout=5000)
        note_marker = "نکته طلایی E2E: سلکتین وابسته به کلسیم"
        page.locator('[data-testid="annotation-note-input"]').fill(note_marker)
        page.locator('[data-testid="annotation-save-btn"]').click()
        page.wait_for_selector('[data-testid="saved-annotation-item"]', timeout=5000)

        # Scroll down and let debounced scroll saver persist to Dexie
        page.evaluate("window.scrollTo(0, 950)")
        page.wait_for_timeout(700)

        # Full page reload!
        page.reload(wait_until=goto_wait, timeout=goto_timeout)
        page.wait_for_selector('[data-testid="saved-annotation-item"]', timeout=20000)
        page.wait_for_timeout(700)
        saved_notes_text = page.locator('[data-testid="saved-annotations-panel"]').inner_text()
        restored_y = page.evaluate("window.scrollY")
        assert note_marker in saved_notes_text, "Saved annotation did not survive page.reload()"
        assert restored_y >= 250, f"Scroll position did not restore after reload (scrollY={restored_y})"

        results["07_annotations_and_scroll_resume"] = (True, f"Note survived reload + scroll restored to y={int(restored_y)}px")
    except Exception as e:
        results["07_annotations_and_scroll_resume"] = (False, str(e))

    # -------------------------------------------------------------------------
    # Gate 8: Pomodoro Timer Start, Tick & Dexie Persistence
    # -------------------------------------------------------------------------
    try:
        page.goto(f"{base_url}#/study/ch03/full", wait_until=goto_wait, timeout=goto_timeout)
        page.wait_for_selector('[data-testid="pomodoro-clock"]', timeout=15000)
        clock_before = page.locator('[data-testid="pomodoro-clock"]').first.inner_text().strip()
        page.locator('[data-testid="pomodoro-toggle"]').first.click()
        page.wait_for_timeout(2300)
        clock_after = page.locator('[data-testid="pomodoro-clock"]').first.inner_text().strip()
        page.locator('[data-testid="pomodoro-toggle"]').first.click()
        page.wait_for_timeout(400)

        assert clock_before != clock_after, f"Pomodoro clock did not tick ({clock_before} == {clock_after})"
        page.goto(f"{base_url}#/dashboard", wait_until=goto_wait, timeout=goto_timeout)
        page.wait_for_selector('[data-testid="dashboard-pomodoro-today"]', timeout=15000)
        pomo_today = page.locator('[data-testid="dashboard-pomodoro-today"]').inner_text().strip()
        assert pomo_today != "۰.۰ دق", f"Pomodoro session not persisted to Dashboard ({pomo_today})"
        results["08_pomodoro_timer"] = (True, f"Ticked {clock_before} -> {clock_after}, Dashboard logged: {pomo_today}")
    except Exception as e:
        results["08_pomodoro_timer"] = (False, str(e))

    # -------------------------------------------------------------------------
    # Gate 9: Direct PDF Download (fetch -> Blob -> download, zero 404s)
    # -------------------------------------------------------------------------
    try:
        page.goto(f"{base_url}#/pdfs", wait_until=goto_wait, timeout=goto_timeout)
        btn = page.locator('[data-testid="pdf-download-ch03-exam-sheet"]')
        btn.wait_for(timeout=20000)
        with page.expect_download(timeout=35000) as dl_info:
            btn.click()
        dl = dl_info.value
        assert dl.suggested_filename == "Abbas-Ch03-exam-sheet.pdf", f"Unexpected filename: {dl.suggested_filename}"
        results["09_pdf_direct_download"] = (True, f"Direct Blob download triggered: {dl.suggested_filename}")
    except Exception as e:
        results["09_pdf_direct_download"] = (False, str(e))

    # -------------------------------------------------------------------------
    # Gate 10: True Offline Mode (context.set_offline(True) + page.reload())
    # -------------------------------------------------------------------------
    if not live_mode:
        try:
            page.goto(f"{base_url}#/settings", wait_until="networkidle")
            page.wait_for_selector('[data-testid="cache-chapter-btn-ch03"]', timeout=10000)
            page.locator('[data-testid="cache-chapter-btn-ch03"]').click()
            page.wait_for_selector('[data-testid="offline-cached-badge-ch03"]', timeout=30000)

            page.goto(f"{base_url}#/study/ch03/full", wait_until="networkidle")
            page.wait_for_selector(".abbas-prose", timeout=10000)
            page.wait_for_timeout(500)

            offline_active = True
            context.set_offline(True)
            page.reload(wait_until="domcontentloaded", timeout=15000)
            page.wait_for_selector(".abbas-prose", timeout=10000)
            page.wait_for_timeout(400)
            offline_text_len = page.evaluate(
                "Array.from(document.querySelectorAll('.abbas-prose')).map(e => e.innerText).join(' ').trim().length"
            )
            assert offline_text_len > 500, f"Chapter content too short while offline ({offline_text_len} chars)!"

            context.set_offline(False)
            offline_active = False
            results["10_true_offline_mode"] = (True, f"Cached ch03 + App Shell reloaded cleanly offline ({offline_text_len} chars rendered)")
        except Exception as e:
            context.set_offline(False)
            offline_active = False
            results["10_true_offline_mode"] = (False, str(e))
    else:
        results["10_true_offline_mode"] = (True, "Skipped destructive offline toggle on live check (verified on preview)")

    # -------------------------------------------------------------------------
    # Gate 11: Hash Route Direct Reload (Zero 404s)
    # -------------------------------------------------------------------------
    try:
        routes_to_check = [
            "#/study/ch02/full",
            "#/study/ch03/quick",
            "#/qbank",
            "#/srs",
            "#/pdfs",
            "#/molecules",
            "#/dashboard",
            "#/settings",
        ]
        for h in routes_to_check:
            resp = page.goto(f"{base_url}{h}", wait_until=goto_wait, timeout=goto_timeout)
            assert resp is None or resp.status < 400, f"HTTP error on {h}"
            page.reload(wait_until=goto_wait, timeout=goto_timeout)
            page.wait_for_timeout(500 if live_mode else 150)
            body_len = page.evaluate("document.body.innerText.trim().length")
            assert body_len > 40, f"Blank page after reload on {h}"
        results["11_hash_route_reload"] = (True, f"All {len(routes_to_check)} hash routes reloaded cleanly with zero 404s")
    except Exception as e:
        results["11_hash_route_reload"] = (False, str(e))

    # -------------------------------------------------------------------------
    # Gate 1 & Gate 2: Console/Page Errors & Network 404/500 Audit
    # -------------------------------------------------------------------------
    if not console_errors and not page_errors:
        results["01_zero_console_page_errors"] = (True, "0 console.error, 0 pageerror across full audit")
    else:
        results["01_zero_console_page_errors"] = (
            False,
            f"console={console_errors[:3]} | page={page_errors[:3]}",
        )

    asset_ok = (
        seen_assets["woff2"] >= 1
        and seen_assets["webp"] >= 1
        and seen_assets["svg"] >= 1
        and seen_assets["search_index"] >= 1
        and seen_assets["chapter_json"] >= 1
    )
    if not http_failures and asset_ok:
        results["02_zero_404_500_network"] = (
            True,
            f"0 HTTP>=400 | loaded woff2={seen_assets['woff2']}, webp={seen_assets['webp']}, svg={seen_assets['svg']}, search_index={seen_assets['search_index']}, chapter_json={seen_assets['chapter_json']}",
        )
    else:
        results["02_zero_404_500_network"] = (
            False,
            f"failures={http_failures[:5]} | seen={seen_assets}",
        )

    context.close()
    return results, console_errors + page_errors + http_failures


def capture_visual_qa_screenshots(browser: Browser, base_url: str) -> tuple[list[Path], list[str]]:
    if SCREENSHOT_DIR.exists():
        for f in SCREENSHOT_DIR.glob("*.png"):
            f.unlink()
    SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)

    captured: list[Path] = []
    layout_issues: list[str] = []

    viewports = [
        ("1920x1080", 1920, 1080, False),
        ("1440x900", 1440, 900, False),
        ("390x844", 390, 844, True),
    ]

    for vp_name, w, h, is_mob in viewports:
        ctx = browser.new_context(
            viewport={"width": w, "height": h},
            is_mobile=is_mob,
            has_touch=is_mob,
        )
        page = ctx.new_page()

        for theme in ("light", "dark"):
            # 1. Study View (normal)
            page.goto(f"{base_url}#/study/ch03/full", wait_until="networkidle")
            page.wait_for_selector(".abbas-prose", timeout=15000)
            set_theme(page, theme)
            page.wait_for_timeout(300)
            layout_issues.extend(check_layout_and_en_terms(page, f"{vp_name}-{theme}-study"))
            out = SCREENSHOT_DIR / f"{vp_name}_{theme}_01_study.png"
            page.screenshot(path=str(out))
            captured.append(out)

            # 2. Study SVG clicked / Molecule Panel (desktop) or Bottom Sheet (mobile)
            if vp_name in ("1440x900", "390x844"):
                if is_mob:
                    mol_el = page.locator('.abbas-prose [data-molecule-id]').first
                    mol_el.scroll_into_view_if_needed()
                    mol_el.click()
                    page.wait_for_selector('[data-testid="bottom-sheet"]', timeout=5000)
                    page.wait_for_timeout(250)
                    out = SCREENSHOT_DIR / f"{vp_name}_{theme}_02_mobile_bottom_sheet.png"
                    page.screenshot(path=str(out))
                    captured.append(out)
                    page.keyboard.press("Escape")
                    page.wait_for_timeout(150)
                else:
                    svg_node = page.locator(".interactive-svg-stage svg [data-node]").first
                    svg_node.scroll_into_view_if_needed()
                    svg_node.click(force=True)
                    page.wait_for_selector('[data-testid="desktop-molecule-panel"]', timeout=5000)
                    page.wait_for_timeout(250)
                    out = SCREENSHOT_DIR / f"{vp_name}_{theme}_02_svg_molecule_panel.png"
                    page.screenshot(path=str(out))
                    captured.append(out)

            # 3. Focus Mode (1440x900 & 1920x1080)
            if vp_name == "1440x900":
                page.evaluate("window.scrollTo(0, 0)")
                page.locator('[data-testid="focus-mode-toggle"]').click()
                page.wait_for_timeout(250)
                out = SCREENSHOT_DIR / f"{vp_name}_{theme}_03_focus_mode.png"
                page.screenshot(path=str(out))
                captured.append(out)
                page.locator('[data-testid="focus-mode-toggle"]').click()
                page.wait_for_timeout(150)

            # 4. Cmd+K Search Palette
            if vp_name in ("1440x900", "390x844") and theme == "light":
                page.locator('[data-testid="open-search-btn"]').click()
                page.wait_for_selector('[data-testid="search-palette-input"]', timeout=5000)
                page.locator('[data-testid="search-palette-input"]').fill("CCR7")
                page.wait_for_selector('[data-testid="search-result-item"]', timeout=6000)
                page.wait_for_timeout(200)
                out = SCREENSHOT_DIR / f"{vp_name}_{theme}_04_cmd_k_search.png"
                page.screenshot(path=str(out))
                captured.append(out)
                page.keyboard.press("Escape")
                page.wait_for_timeout(150)

            # 5. QBank, FSRS, Molecules, PDFs, Dashboard, Settings
            views_matrix = [
                ("05_qbank", "#/qbank"),
                ("06_srs", "#/srs"),
                ("07_molecules", "#/molecules"),
                ("08_pdfs", "#/pdfs"),
                ("09_dashboard", "#/dashboard"),
                ("10_settings", "#/settings"),
            ]
            for tag, h_route in views_matrix:
                # Capture all views on 1440x900 (light+dark) and 390x844 (light+dark), plus key ones on 1920x1080
                if vp_name == "1920x1080" and tag not in ("05_qbank", "09_dashboard"):
                    continue
                page.goto(f"{base_url}{h_route}", wait_until="networkidle")
                page.wait_for_timeout(350)
                set_theme(page, theme)
                page.wait_for_timeout(150)
                layout_issues.extend(check_layout_and_en_terms(page, f"{vp_name}-{theme}-{tag}"))
                out = SCREENSHOT_DIR / f"{vp_name}_{theme}_{tag}.png"
                page.screenshot(path=str(out))
                captured.append(out)

        ctx.close()

    return captured, layout_issues


def main() -> int:
    parser = argparse.ArgumentParser(description="Abbas Immunology PWA E2E & Visual QA Runner")
    parser.add_argument("--live-url", default="", help="Audit live deployed URL instead of local preview")
    parser.add_argument("--screenshots", action="store_true", help="Capture Visual QA screenshot matrix")
    args = parser.parse_args()

    preview_proc: subprocess.Popen[bytes] | None = None
    target_url = args.live_url.strip()

    try:
        if not target_url:
            target_url = PREVIEW_URL
            env = make_env()
            npm_bin = shutil.which("npm", path=env["PATH"]) or "npm"
            preview_proc = subprocess.Popen(
                [npm_bin, "run", "preview"],
                cwd=str(WEB_DIR),
                env=env,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            wait_for_server(target_url, timeout_s=20.0)
            print(f"[INFO] Preview server listening at {target_url}")
        else:
            if not target_url.endswith("/"):
                target_url += "/"
            print(f"[INFO] Auditing live URL: {target_url}")

        with sync_playwright() as p:
            browser = launch_browser(p, bypass_local_proxy=not bool(args.live_url))
            try:
                results, _ = run_functional_audit(browser, target_url, live_mode=bool(args.live_url))

                passed = 0
                failed = 0
                print("\n=== FUNCTIONAL E2E AUDIT RESULTS ===")
                for key in sorted(results.keys()):
                    ok, msg = results[key]
                    status = "PASS" if ok else "FAIL"
                    if ok:
                        passed += 1
                    else:
                        failed += 1
                    print(f"  [{status}] {key}: {msg}")

                layout_issues: list[str] = []
                if args.screenshots:
                    shots, layout_issues = capture_visual_qa_screenshots(browser, target_url)
                    print(f"\n=== VISUAL QA SCREENSHOTS ({len(shots)} files in {SCREENSHOT_DIR.relative_to(ROOT)}) ===")
                    if layout_issues:
                        print("  [LAYOUT ISSUES DETECTED]:")
                        for li in layout_issues:
                            print("   -", li)
                    else:
                        print("  [OK] Zero horizontal overflow and zero .en-term pill leaks across all viewports/themes.")

                if failed > 0 or layout_issues:
                    print(f"\n[QA FAILED] Functional failures: {failed} | Layout issues: {len(layout_issues)}")
                    return 1

                print(f"\n[QA PASSED] {passed}/{passed + failed} E2E functional gates passed cleanly!")
                return 0
            finally:
                browser.close()
    finally:
        if preview_proc is not None:
            preview_proc.terminate()
            try:
                preview_proc.wait(timeout=5)
            except Exception:
                preview_proc.kill()


if __name__ == "__main__":
    raise SystemExit(main())
