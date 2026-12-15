#!/usr/bin/env python3
"""
parse_toc.py — Extract chapter structure and exact PDF/book page ranges from
source-book/abbas-original.pdf into source-book/toc.json.

Usage:
    .venv/bin/python scripts/parse_toc.py
    .venv/bin/python scripts/parse_toc.py --pdf source-book/abbas-original.pdf --out source-book/toc.json
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pymupdf as fitz  # PyMuPDF


CHAPTER_PATTERNS = [
    re.compile(r"^chapter\s+(\d{1,2})\b\s*[:.\-–—]*\s*(.+)$", re.IGNORECASE),
    re.compile(r"^(\d{1,2})\s*[:.\-–—]\s+(.+)$"),
    re.compile(r"^(\d{1,2})\s+([A-Z].{3,})$"),
]

NON_CHAPTER_TITLE_KEYWORDS = (
    "review questions",
    "appendix",
    "glossary",
    "index",
    "selected readings",
    "clinical cases",
)


def clean_title(text: str) -> str:
    text = text.replace("\u200b", "").replace("\ufeff", "").replace("\r", " ").replace("\n", " ")
    text = re.sub(r"\s+", " ", text).strip()
    text = re.sub(r"\s*\.{2,}\s*\d*\s*$", "", text).strip()
    return text


def detect_book_page_number(doc: fitz.Document, pdf_page_1based: int) -> int | None:
    """Attempt to read the printed book page number via PDF page label or header/footer."""
    idx = pdf_page_1based - 1
    if idx < 0 or idx >= len(doc):
        return None

    # 1. Try PDF page label first (very reliable in Elsevier PDFs)
    try:
        label = doc[idx].get_label()
        if label and label.strip().isdigit():
            return int(label.strip())
    except Exception:
        pass

    # 2. Fallback: look for standalone integer in top/bottom 10% of the page
    page = doc[idx]
    h = page.rect.height
    candidates: list[int] = []
    for blk in page.get_text("blocks"):
        x0, y0, x1, y1, txt = blk[0], blk[1], blk[2], blk[3], blk[4]
        if y1 < h * 0.12 or y0 > h * 0.88:
            for token in re.findall(r"\b(\d{1,4})\b", txt):
                val = int(token)
                if 1 <= val <= len(doc) + 50:
                    candidates.append(val)
    if candidates:
        # Prefer number closest to expected offset
        return candidates[0]
    return None


def match_chapter_title(title: str) -> tuple[int, str] | None:
    cleaned = clean_title(title)
    if not cleaned:
        return None
    low = cleaned.lower()
    if any(low.startswith(k) for k in ("figure", "fig.", "table", "box", "appendix", "part ")):
        return None
    if any(kw in low for kw in NON_CHAPTER_TITLE_KEYWORDS):
        return None
    for pat in CHAPTER_PATTERNS:
        m = pat.match(cleaned)
        if m:
            num = int(m.group(1))
            name = clean_title(m.group(2))
            if 1 <= num <= 40 and len(name) >= 4:
                return num, name
    return None


def parse_from_outline(doc: fitz.Document) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    """Parse chapters, subheadings, and appendices from PDF bookmarks."""
    toc = doc.get_toc(simple=False)
    if not toc:
        return [], [], []

    raw_outline = [
        {"level": int(item[0]), "title": clean_title(str(item[1])), "pdf_page": int(item[2])}
        for item in toc
        if len(item) >= 3 and int(item[2]) >= 1
    ]

    # Detect the outline level used for numbered chapters (typically level 1)
    chapter_level: int | None = None
    for entry in raw_outline:
        matched = match_chapter_title(entry["title"])
        if matched and matched[0] == 1:
            chapter_level = entry["level"]
            break

    chapter_hits: list[dict[str, Any]] = []
    seen_chapter_nums: set[int] = set()

    for idx, entry in enumerate(raw_outline):
        if chapter_level is not None and entry["level"] != chapter_level:
            continue
        matched = match_chapter_title(entry["title"])
        if not matched:
            continue
        ch_num, ch_title = matched
        page = entry["pdf_page"]
        if ch_num in seen_chapter_nums:
            continue
        if chapter_hits and page <= chapter_hits[-1]["pdf_start_page"]:
            continue
        seen_chapter_nums.add(ch_num)
        chapter_hits.append(
            {
                "outline_idx": idx,
                "level": entry["level"],
                "chapter": ch_num,
                "code": f"ch{ch_num:02d}",
                "title_en": ch_title,
                "pdf_start_page": page,
                "subheadings": [],
            }
        )

    chapter_hits.sort(key=lambda c: c["chapter"])
    if not chapter_hits:
        return [], [], raw_outline

    # Collect all same-level (L1) backmatter / appendix entries appearing after the final chapter
    last_ch = chapter_hits[-1]
    backmatter_hits: list[dict[str, Any]] = []
    for idx, entry in enumerate(raw_outline):
        if idx <= last_ch["outline_idx"]:
            continue
        if entry["level"] == last_ch["level"] and entry["pdf_page"] > last_ch["pdf_start_page"]:
            backmatter_hits.append(
                {
                    "outline_idx": idx,
                    "level": entry["level"],
                    "title": entry["title"],
                    "pdf_start_page": entry["pdf_page"],
                }
            )

    # Determine end pages and collect child subheadings from outline
    total_pages = len(doc)
    first_backmatter_page = (
        min(b["pdf_start_page"] for b in backmatter_hits if b["pdf_start_page"] > chapter_hits[-1]["pdf_start_page"])
        if any(b["pdf_start_page"] > chapter_hits[-1]["pdf_start_page"] for b in backmatter_hits)
        else total_pages + 1
    )

    for i, ch in enumerate(chapter_hits):
        if i + 1 < len(chapter_hits):
            next_start = chapter_hits[i + 1]["pdf_start_page"]
            end_page = max(ch["pdf_start_page"], next_start - 1)
            next_outline_idx = chapter_hits[i + 1]["outline_idx"]
        else:
            end_page = max(ch["pdf_start_page"], first_backmatter_page - 1)
            next_outline_idx = (
                min(
                    (b["outline_idx"] for b in backmatter_hits if b["outline_idx"] > ch["outline_idx"]),
                    default=len(raw_outline),
                )
            )

        ch["pdf_end_page"] = min(end_page, total_pages)
        ch["page_count"] = ch["pdf_end_page"] - ch["pdf_start_page"] + 1

        # Subheadings inside this chapter's outline slice
        subheadings = []
        for sub in raw_outline[ch["outline_idx"] + 1 : next_outline_idx]:
            if sub["level"] > ch["level"] and ch["pdf_start_page"] <= sub["pdf_page"] <= ch["pdf_end_page"]:
                subheadings.append(
                    {
                        "title": sub["title"],
                        "level": sub["level"] - ch["level"],
                        "pdf_page": sub["pdf_page"],
                    }
                )
        ch["subheadings"] = subheadings

        # Book page numbers
        ch["book_start_page"] = detect_book_page_number(doc, ch["pdf_start_page"])
        ch["book_end_page"] = detect_book_page_number(doc, ch["pdf_end_page"])

        # Remove internal tracking keys
        ch.pop("outline_idx", None)
        ch.pop("level", None)

    # Finalize backmatter end pages
    appendices: list[dict[str, Any]] = []
    backmatter_hits.sort(key=lambda b: b["pdf_start_page"])
    dedup_bm: list[dict[str, Any]] = []
    seen_bm_pages: set[tuple[str, int]] = set()
    for b in backmatter_hits:
        key = (b["title"].lower(), b["pdf_start_page"])
        if key not in seen_bm_pages:
            seen_bm_pages.add(key)
            dedup_bm.append(b)

    for i, b in enumerate(dedup_bm):
        next_p = dedup_bm[i + 1]["pdf_start_page"] - 1 if i + 1 < len(dedup_bm) else total_pages
        appendices.append(
            {
                "title": b["title"],
                "pdf_start_page": b["pdf_start_page"],
                "pdf_end_page": max(b["pdf_start_page"], min(next_p, total_pages)),
            }
        )

    return chapter_hits, appendices, raw_outline


def parse_from_text_fallback(doc: fitz.Document) -> list[dict[str, Any]]:
    """Fallback if PDF has no bookmarks: scan pages for CHAPTER N header patterns."""
    chapters: list[dict[str, Any]] = []
    seen: set[int] = set()
    pat = re.compile(r"(?:^|\n)\s*CHAPTER\s+(\d{1,2})\s*\n+([^\n]{4,120})", re.IGNORECASE)

    for pno in range(len(doc)):
        text = doc[pno].get_text("text")[:1200]
        m = pat.search(text)
        if m:
            num = int(m.group(1))
            title = clean_title(m.group(2))
            if 1 <= num <= 35 and num not in seen:
                seen.add(num)
                chapters.append(
                    {
                        "chapter": num,
                        "code": f"ch{num:02d}",
                        "title_en": title,
                        "pdf_start_page": pno + 1,
                        "subheadings": [],
                    }
                )

    chapters.sort(key=lambda c: c["chapter"])
    total_pages = len(doc)
    for i, ch in enumerate(chapters):
        end_p = chapters[i + 1]["pdf_start_page"] - 1 if i + 1 < len(chapters) else total_pages
        ch["pdf_end_page"] = max(ch["pdf_start_page"], end_p)
        ch["page_count"] = ch["pdf_end_page"] - ch["pdf_start_page"] + 1
        ch["book_start_page"] = detect_book_page_number(doc, ch["pdf_start_page"])
        ch["book_end_page"] = detect_book_page_number(doc, ch["pdf_end_page"])
    return chapters


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract TOC from Abbas Immunology PDF to source-book/toc.json")
    parser.add_argument("--pdf", default="source-book/abbas-original.pdf", help="Path to source PDF")
    parser.add_argument("--out", default="source-book/toc.json", help="Output JSON path")
    parser.add_argument("--dump-outline", action="store_true", help="Print raw PDF outline entries for debugging")
    args = parser.parse_args()

    pdf_path = Path(args.pdf)
    out_path = Path(args.out)

    if not pdf_path.exists():
        print(f"[ERROR] Source PDF not found: {pdf_path}", file=sys.stderr)
        return 1

    doc = fitz.open(pdf_path)
    try:
        chapters, appendices, raw_outline = parse_from_outline(doc)
        method = "pdf_outline"

        if args.dump_outline:
            for item in raw_outline[:120]:
                print(f"L{item['level']} p.{item['pdf_page']:>4}: {item['title']}")

        if len(chapters) < 5:
            print("[WARN] PDF outline yielded fewer than 5 chapters; running page-header fallback scan...")
            chapters = parse_from_text_fallback(doc)
            method = "page_text_fallback"

        meta = doc.metadata or {}
        payload = {
            "book_title": meta.get("title") or "Cellular and Molecular Immunology, 11th Edition (Abbas et al.)",
            "authors": meta.get("author") or "Abul K. Abbas, Andrew H. Lichtman, Shiv Pillai",
            "source_pdf": str(pdf_path),
            "total_pdf_pages": len(doc),
            "extracted_via": method,
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "chapter_count": len(chapters),
            "chapters": chapters,
            "appendices": appendices,
        }

        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

        print(f"[OK] Extracted {len(chapters)} chapters ({method}) from {pdf_path} ({len(doc)} pages) -> {out_path}")
        for ch in chapters:
            bp = (
                f"book pp. {ch['book_start_page']}-{ch['book_end_page']}"
                if ch.get("book_start_page") and ch.get("book_end_page")
                else "book pp. N/A"
            )
            print(
                f"  {ch['code']} | Ch {ch['chapter']:>2} | PDF pp. {ch['pdf_start_page']:>3}-{ch['pdf_end_page']:<3} "
                f"({ch['page_count']:>2}p, {bp}) | {ch['title_en']}"
            )
        return 0
    finally:
        doc.close()


if __name__ == "__main__":
    raise SystemExit(main())
