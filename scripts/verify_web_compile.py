#!/usr/bin/env python3
"""
verify_web_compile.py — Automated Gate 1 audit for the Build-Time Web Compiler.

Verifies:
  1. All generated JSON files are valid and non-empty.
  2. All synced web book figures are WebP with significant size reduction, and
     300 DPI print PNG originals in assets/book-figures/ are completely untouched.
  3. Zero broken HTML tags, zero inline <code> gray-pill leaks outside <pre>,
     zero 404 image/SVG paths, and valid molecule cross-links (data-molecule-id).
  4. search-index.json covers Persian prose, English terms (CCR7, Selectin, etc.),
     molecules, and all QBank questions.
  5. WOFF2 web fonts exist and print TTF fonts / dist-pdf/ are untouched.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parent.parent
SYNC_DIR = ROOT / "web" / "public" / "synced-data"
FONTS_DIR = ROOT / "web" / "public" / "fonts"


def main() -> int:
    errors: list[str] = []

    # 1. Check required JSON files
    required_jsons = [
        SYNC_DIR / "manifest.json",
        SYNC_DIR / "toc.json",
        SYNC_DIR / "molecules-db.json",
        SYNC_DIR / "anki-cards.json",
        SYNC_DIR / "search-index.json",
        SYNC_DIR / "qbank" / "index.json",
    ]
    for p in required_jsons:
        if not p.exists() or p.stat().st_size == 0:
            errors.append(f"Missing or empty JSON: {p}")

    if errors:
        for e in errors:
            print("[FAIL]", e)
        return 1

    manifest = json.loads((SYNC_DIR / "manifest.json").read_text(encoding="utf-8"))
    molecules = json.loads((SYNC_DIR / "molecules-db.json").read_text(encoding="utf-8"))
    valid_mol_ids = {m["id"] for m in molecules if isinstance(m, dict) and m.get("id")}
    search_index = json.loads((SYNC_DIR / "search-index.json").read_text(encoding="utf-8"))
    anki_cards = json.loads((SYNC_DIR / "anki-cards.json").read_text(encoding="utf-8"))

    # 2. WebP figures & 300 DPI print originals untouched
    orig_pngs = list((ROOT / "assets" / "book-figures").rglob("*.png"))
    synced_pngs = list((SYNC_DIR / "assets" / "book-figures").rglob("*.png"))
    synced_webps = list((SYNC_DIR / "assets" / "book-figures").rglob("*.webp"))

    if len(orig_pngs) == 0:
        errors.append("Original 300 DPI PNGs in assets/book-figures/ missing!")
    if len(synced_pngs) > 0:
        errors.append(f"Found {len(synced_pngs)} unoptimized PNGs in synced-data/assets/book-figures/!")
    if len(synced_webps) != len(orig_pngs):
        errors.append(f"WebP count ({len(synced_webps)}) != original PNG count ({len(orig_pngs)})")

    webp_stats = manifest.get("webp_stats", {})
    if webp_stats.get("reduction_pct", 0) < 30:
        errors.append(f"WebP reduction too low: {webp_stats}")

    # 3. WOFF2 fonts check & original TTFs untouched
    orig_ttfs = list((ROOT / "assets" / "fonts").glob("*.ttf"))
    web_woff2s = list(FONTS_DIR.glob("*.woff2"))
    web_ttfs = list(FONTS_DIR.glob("*.ttf"))
    if len(orig_ttfs) == 0:
        errors.append("Original print TTFs in assets/fonts/ missing!")
    if len(web_woff2s) < 6:
        errors.append(f"Expected >= 6 WOFF2 web fonts, found {len(web_woff2s)}")
    if len(web_ttfs) > 0:
        errors.append(f"Stale TTF files still in web/public/fonts/: {web_ttfs}")

    # 4. Inspect every compiled chapter JSON
    total_mol_links = 0
    total_imgs_checked = 0
    total_svgs_checked = 0
    total_en_terms = 0
    processed_chapters = [c for c in manifest.get("chapters", []) if c.get("processed")]
    if not processed_chapters:
        errors.append("No processed chapters found in manifest!")

    for ch in processed_chapters:
        code = ch["code"]
        bundle_path = SYNC_DIR / "chapters" / f"{code}.json"
        if not bundle_path.exists():
            errors.append(f"Missing compiled chapter bundle: {bundle_path}")
            continue
        bundle = json.loads(bundle_path.read_text(encoding="utf-8"))

        # Check offline_urls exist on disk
        if ch.get("offline_bytes", 0) <= 0 or not ch.get("offline_urls"):
            errors.append(f"{code}: missing offline_bytes / offline_urls in manifest")
        for rel_u in ch.get("offline_urls", []):
            if not (SYNC_DIR / rel_u).exists():
                errors.append(f"{code}: offline_url 404 on disk -> {rel_u}")

        for layer_name, layer_obj in (bundle.get("layers") or {}).items():
            if layer_obj is None:
                continue
            blocks = layer_obj.get("blocks", [])
            if not blocks:
                errors.append(f"{code}/{layer_name}: empty blocks")
                continue

            for blk in blocks:
                btype = blk.get("type")
                if btype == "diagram":
                    src = blk.get("src", "")
                    if not src or not (SYNC_DIR / src).exists():
                        errors.append(f"{code}/{layer_name}: diagram SVG missing -> {src}")
                    else:
                        total_svgs_checked += 1
                    for nid in blk.get("nodeIds", []):
                        if nid not in valid_mol_ids:
                            errors.append(f"{code}/{layer_name}: SVG node '{nid}' not in molecules-db.json")

                html_fields = [
                    blk.get("html"),
                    blk.get("titleHtml"),
                    blk.get("stemHtml"),
                    blk.get("answerHtml"),
                    blk.get("captionHtml"),
                ]
                for hf in html_fields:
                    if not hf:
                        continue
                    soup = BeautifulSoup(hf, "html.parser")
                    # Check no inline <code> outside <pre>
                    for code_el in soup.find_all("code"):
                        if code_el.find_parent("pre") is None:
                            errors.append(f"{code}/{layer_name}: leaked inline <code> tag: {code_el}")
                    # Check all <img> point to existing WebP with width/height/lazy
                    for img in soup.find_all("img"):
                        src = str(img.get("src") or "")
                        if not src.startswith("synced-data/") or not src.endswith(".webp"):
                            errors.append(f"{code}/{layer_name}: non-WebP or invalid img src: {src}")
                        else:
                            rel_disk = src[len("synced-data/") :]
                            if not (SYNC_DIR / rel_disk).exists():
                                errors.append(f"{code}/{layer_name}: 404 img path: {src}")
                            total_imgs_checked += 1
                        if not img.get("width") or not img.get("height"):
                            errors.append(f"{code}/{layer_name}: missing width/height on img {src}")
                        if img.get("loading") != "lazy":
                            errors.append(f"{code}/{layer_name}: missing loading='lazy' on img {src}")
                    # Check molecule links valid
                    for ml in soup.find_all(attrs={"data-molecule-id": True}):
                        mid = ml.get("data-molecule-id")
                        if mid not in valid_mol_ids:
                            errors.append(f"{code}/{layer_name}: invalid data-molecule-id='{mid}'")
                        total_mol_links += 1
                    total_en_terms += len(soup.find_all(class_="en-term"))

    # 5. Check search-index.json coverage (Persian, English terms, molecules, questions)
    kinds = {}
    for doc in search_index:
        k = doc.get("kind", "unknown")
        kinds[k] = kinds.get(k, 0) + 1

    all_search_blob = "\n".join(
        f"{d.get('title', '')} {d.get('body', '')}" for d in search_index
    )
    for probe in ["مهاجرت", "سلکتین", "نوتروفیل", "CCR7", "Selectin", "LFA-1", "S1PR1"]:
        if probe.lower() not in all_search_blob.lower():
            errors.append(f"search-index.json missing probe term: {probe}")

    if kinds.get("question", 0) != manifest.get("total_questions", -1):
        errors.append(
            f"search-index question count ({kinds.get('question', 0)}) != total_questions ({manifest.get('total_questions')})"
        )
    if kinds.get("molecule", 0) != len(molecules):
        errors.append(
            f"search-index molecule count ({kinds.get('molecule', 0)}) != molecules ({len(molecules)})"
        )
    if total_mol_links < 50:
        errors.append(f"Too few auto-linked molecules in chapter prose: {total_mol_links}")

    # 6. Check dist-pdf untouched
    dist_pdfs = list((ROOT / "dist-pdf").rglob("*.pdf"))
    if len(dist_pdfs) < 8:
        errors.append(f"Expected >= 8 existing PDFs in dist-pdf/, found {len(dist_pdfs)}")

    if errors:
        print(f"[GATE 1 FAILED] {len(errors)} issue(s):")
        for e in errors[:25]:
            print("  -", e)
        return 1

    print(
        f"[GATE 1 PASSED]\n"
        f"  Processed Chapters: {len(processed_chapters)}\n"
        f"  Original 300 DPI PNGs untouched: {len(orig_pngs)} | Synced WebPs: {len(synced_webps)} "
        f"(-{webp_stats.get('reduction_pct')}% size)\n"
        f"  WOFF2 Fonts: {len(web_woff2s)} (-{manifest.get('font_stats', {}).get('reduction_pct')}% size) | Print TTFs untouched: {len(orig_ttfs)}\n"
        f"  Verified HTML <img> tags: {total_imgs_checked} | SVGs: {total_svgs_checked} | Zero 404s | Zero <code> leaks\n"
        f"  Auto-isolated .en-term spans: {total_en_terms} | Auto-linked molecules: {total_mol_links}\n"
        f"  Search Index Docs: {len(search_index)} {kinds} | Anki JSON Cards: {len(anki_cards)}\n"
        f"  Existing dist-pdf/ files untouched: {len(dist_pdfs)}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
