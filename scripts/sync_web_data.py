#!/usr/bin/env python3
"""
sync_web_data.py — Sync Single Source of Truth (content/, data/, assets/,
source-book/toc.json) into web/public/synced-data/ and web/public/fonts/.

Usage:
    .venv/bin/python scripts/sync_web_data.py
"""

from __future__ import annotations

import csv
import json
import re
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import yaml


ROOT = Path(__file__).resolve().parent.parent
WEB_PUBLIC = ROOT / "web" / "public"
SYNC_DIR = WEB_PUBLIC / "synced-data"
WEB_FONTS_DIR = WEB_PUBLIC / "fonts"


def parse_frontmatter(md_text: str) -> tuple[dict[str, Any], str]:
    if md_text.startswith("---"):
        m = re.match(r"^---\s*\n(.*?)\n---\s*\n?", md_text, re.DOTALL)
        if m:
            try:
                meta = yaml.safe_load(m.group(1)) or {}
            except Exception:
                meta = {}
            return meta, md_text[m.end() :]
    return {}, md_text


def read_json_safe(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def count_anki_cards(csv_path: Path) -> int:
    if not csv_path.exists():
        return 0
    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        return sum(1 for row in reader if (row.get("id") or "").strip())


def sync_tree(src: Path, dst: Path) -> int:
    if dst.exists():
        shutil.rmtree(dst)
    if not src.exists():
        dst.mkdir(parents=True, exist_ok=True)
        return 0
    shutil.copytree(src, dst)
    return sum(1 for p in dst.rglob("*") if p.is_file())


def main() -> int:
    SYNC_DIR.mkdir(parents=True, exist_ok=True)
    chapters_out = SYNC_DIR / "chapters"
    qbank_out = SYNC_DIR / "qbank"
    chapters_out.mkdir(parents=True, exist_ok=True)
    qbank_out.mkdir(parents=True, exist_ok=True)

    # Clean stale chapter/qbank JSONs
    for p in chapters_out.glob("*.json"):
        p.unlink()
    for p in qbank_out.glob("*.json"):
        p.unlink()

    # 1. Sync TOC
    toc_src = ROOT / "source-book" / "toc.json"
    toc_data = read_json_safe(toc_src, {"chapters": [], "book_title": "Cellular and Molecular Immunology 11e"})
    (SYNC_DIR / "toc.json").write_text(json.dumps(toc_data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # 2. Sync Molecules DB (normalize to array)
    mol_raw = read_json_safe(ROOT / "data" / "molecules-db.json", [])
    molecules = mol_raw if isinstance(mol_raw, list) else mol_raw.get("molecules", [])
    (SYNC_DIR / "molecules-db.json").write_text(
        json.dumps(molecules, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    # 3. Sync Anki CSV
    anki_src = ROOT / "data" / "anki-deck.csv"
    anki_count = count_anki_cards(anki_src)
    if anki_src.exists():
        shutil.copy2(anki_src, SYNC_DIR / "anki-deck.csv")

    # 4. Sync Assets (book-figures, diagrams, fonts, PDFs)
    fig_files = sync_tree(ROOT / "assets" / "book-figures", SYNC_DIR / "assets" / "book-figures")
    diag_files = sync_tree(ROOT / "assets" / "diagrams", SYNC_DIR / "assets" / "diagrams")
    font_files = sync_tree(ROOT / "assets" / "fonts", WEB_FONTS_DIR)
    pdf_files = sync_tree(ROOT / "dist-pdf", SYNC_DIR / "pdfs")

    # 5. Build Chapter bundles + QBank bundles + Manifest
    toc_chapters = toc_data.get("chapters", [])
    toc_by_num = {int(c["chapter"]): c for c in toc_chapters if "chapter" in c}

    # Include any chapter directory present even if TOC wasn't populated yet
    all_ch_nums = set(toc_by_num.keys())
    for d in (ROOT / "content" / "chapters").glob("ch*"):
        m = re.match(r"^ch(\d{2})$", d.name)
        if m:
            all_ch_nums.add(int(m.group(1)))
    for f in (ROOT / "data" / "qbank").glob("ch*.json"):
        m = re.match(r"^ch(\d{2})\.json$", f.name)
        if m:
            all_ch_nums.add(int(m.group(1)))

    manifest_chapters: list[dict[str, Any]] = []
    qbank_index: list[dict[str, Any]] = []
    total_questions = 0
    processed_count = 0

    for ch_num in sorted(all_ch_nums):
        code = f"ch{ch_num:02d}"
        toc_ch = toc_by_num.get(ch_num, {})
        ch_dir = ROOT / "content" / "chapters" / code

        layers_content: dict[str, str | None] = {}
        chapter_meta: dict[str, Any] = {}
        for layer in ("full", "quick", "exam-sheet"):
            md_path = ch_dir / f"{layer}.md"
            if md_path.exists():
                meta, body = parse_frontmatter(md_path.read_text(encoding="utf-8"))
                if layer == "full" or not chapter_meta:
                    chapter_meta = {**chapter_meta, **meta}
                layers_content[layer] = body.strip()
            else:
                layers_content[layer] = None

        has_notes = any(layers_content.values())

        # QBank
        qbank_src = ROOT / "data" / "qbank" / f"{code}.json"
        q_list = read_json_safe(qbank_src, [])
        if not isinstance(q_list, list):
            q_list = []
        q_count = len(q_list)
        total_questions += q_count

        if q_count > 0:
            (qbank_out / f"{code}.json").write_text(
                json.dumps(q_list, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
            )
            subtopics = sorted({str(q.get("subtopic", "")).strip() for q in q_list if q.get("subtopic")})
            types_dist: dict[str, int] = {}
            for q in q_list:
                t = str(q.get("type", "other"))
                types_dist[t] = types_dist.get(t, 0) + 1
            qbank_index.append(
                {
                    "chapter": ch_num,
                    "code": code,
                    "title_fa": chapter_meta.get("title_fa") or toc_ch.get("title_en") or f"فصل {ch_num}",
                    "title_en": chapter_meta.get("title_en") or toc_ch.get("title_en") or f"Chapter {ch_num}",
                    "count": q_count,
                    "subtopics": subtopics,
                    "types": types_dist,
                }
            )

        # Figures & diagrams counts
        ch_fig_dir = ROOT / "assets" / "book-figures" / code
        ch_diag_dir = ROOT / "assets" / "diagrams" / code
        fig_count = len(list(ch_fig_dir.glob("*.png"))) if ch_fig_dir.exists() else 0
        diag_count = len(list(ch_diag_dir.glob("*.svg"))) if ch_diag_dir.exists() else 0

        # PDF availability, file sizes, page counts & relative synced-data paths
        pdf_dir = ROOT / "dist-pdf" / code
        pdf_outputs = {
            name: (pdf_dir / f"{name}.pdf").exists()
            for name in ("full", "quick", "exam-sheet", "qbank")
        }
        pdf_paths = {
            name: f"pdfs/{code}/{name}.pdf"
            for name, exists in pdf_outputs.items()
            if exists
        }
        pdf_sizes: dict[str, int] = {}
        pdf_pages: dict[str, int] = {}
        for name, exists in pdf_outputs.items():
            if exists:
                p = pdf_dir / f"{name}.pdf"
                pdf_sizes[name] = p.stat().st_size
                try:
                    import pymupdf  # type: ignore

                    with pymupdf.open(p) as doc:
                        pdf_pages[name] = len(doc)
                except Exception:
                    pass

        is_processed = has_notes or q_count > 0
        if is_processed:
            processed_count += 1
            bundle = {
                "chapter": ch_num,
                "code": code,
                "title_fa": chapter_meta.get("title_fa") or toc_ch.get("title_en") or f"فصل {ch_num}",
                "title_en": chapter_meta.get("title_en") or toc_ch.get("title_en") or f"Chapter {ch_num}",
                "abbas_pages": chapter_meta.get("abbas_pages")
                or (
                    f"{toc_ch.get('book_start_page', '?')}-{toc_ch.get('book_end_page', '?')}"
                    if toc_ch.get("book_start_page")
                    else f"PDF {toc_ch.get('pdf_start_page', '?')}-{toc_ch.get('pdf_end_page', '?')}"
                ),
                "updated_at": str(chapter_meta.get("updated_at") or ""),
                "layers": layers_content,
                "qbank_count": q_count,
                "figure_count": fig_count,
                "diagram_count": diag_count,
                "pdf_paths": pdf_paths,
                "pdf_sizes": pdf_sizes,
                "pdf_pages": pdf_pages,
            }
            (chapters_out / f"{code}.json").write_text(
                json.dumps(bundle, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
            )

        manifest_chapters.append(
            {
                "chapter": ch_num,
                "code": code,
                "title_fa": chapter_meta.get("title_fa") or "",
                "title_en": chapter_meta.get("title_en") or toc_ch.get("title_en") or f"Chapter {ch_num}",
                "pdf_start_page": toc_ch.get("pdf_start_page"),
                "pdf_end_page": toc_ch.get("pdf_end_page"),
                "book_start_page": toc_ch.get("book_start_page"),
                "book_end_page": toc_ch.get("book_end_page"),
                "page_count": toc_ch.get("page_count"),
                "processed": is_processed,
                "has_full": bool(layers_content["full"]),
                "has_quick": bool(layers_content["quick"]),
                "has_exam_sheet": bool(layers_content["exam-sheet"]),
                "qbank_count": q_count,
                "figure_count": fig_count,
                "diagram_count": diag_count,
                "pdf_outputs": pdf_outputs,
                "pdf_paths": pdf_paths,
                "pdf_sizes": pdf_sizes,
                "pdf_pages": pdf_pages,
                "updated_at": str(chapter_meta.get("updated_at") or ""),
            }
        )

    manifest = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "book_title": toc_data.get("book_title", "Cellular and Molecular Immunology, 11th Edition"),
        "total_chapters": len(manifest_chapters),
        "processed_chapters": processed_count,
        "total_questions": total_questions,
        "total_molecules": len(molecules),
        "total_anki_cards": anki_count,
        "chapters": manifest_chapters,
    }

    (SYNC_DIR / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    (qbank_out / "index.json").write_text(
        json.dumps(qbank_index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    print(
        f"[OK] Synced web data -> {SYNC_DIR.relative_to(ROOT)} | "
        f"Chapters: {processed_count}/{len(manifest_chapters)} processed | "
        f"Questions: {total_questions} | Molecules: {len(molecules)} | Anki: {anki_count} | "
        f"Assets copied: {fig_files} figures, {diag_files} diagrams, {font_files} fonts, {pdf_files} PDFs"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
