#!/usr/bin/env python3
"""
extract_chapter.py — Extract clean reading-order text and publication-grade
300 DPI cropped figures (preserving all vector text labels, arrows, and axes)
for a single chapter of Abbas Cellular and Molecular Immunology (11e).

Outputs:
  - source-book/extracted/chNN-text.md
  - assets/book-figures/chNN/fig_NN_XX.png (300 DPI full figures with labels)
  - assets/book-figures/chNN/figures-index.json
  - assets/book-figures/figures-index.json (merged global index)

Usage:
    .venv/bin/python scripts/extract_chapter.py --chapter 1
    .venv/bin/python scripts/extract_chapter.py --chapter 1 --start 14 --end 25 --dpi 300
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


FIG_CAPTION_START_RE = re.compile(
    r"^(?:Fig\.?|FIGURE)\s+(\d{1,2}[\-.]\d{1,2}[A-Za-z]?)\b",
    re.IGNORECASE,
)


def load_chapter_info(toc_path: Path, chapter_num: int) -> dict[str, Any]:
    if not toc_path.exists():
        raise FileNotFoundError(f"TOC file not found: {toc_path}. Run parse_toc.py first.")
    data = json.loads(toc_path.read_text(encoding="utf-8"))
    for ch in data.get("chapters", []):
        if int(ch["chapter"]) == chapter_num:
            return ch
    raise ValueError(f"Chapter {chapter_num} not found in {toc_path}")


def cluster_rects(rects: list[fitz.Rect], tolerance: float = 12.0) -> list[fitz.Rect]:
    """Merge rectangles that intersect or lie within `tolerance` points of each other."""
    clusters = [fitz.Rect(r) for r in rects]
    changed = True
    while changed:
        changed = False
        merged_list: list[fitz.Rect] = []
        for rect in clusters:
            was_merged = False
            for idx, existing in enumerate(merged_list):
                expanded = fitz.Rect(
                    existing.x0 - tolerance,
                    existing.y0 - tolerance,
                    existing.x1 + tolerance,
                    existing.y1 + tolerance,
                )
                if expanded.intersects(rect):
                    merged_list[idx] = existing | rect
                    was_merged = True
                    changed = True
                    break
            if not was_merged:
                merged_list.append(fitz.Rect(rect))
        clusters = merged_list
    return clusters


def is_likely_body_paragraph(block: tuple[float, float, float, float, str], page_w: float) -> bool:
    """Heuristic to avoid swallowing regular two-column body text when expanding figure bounds."""
    x0, y0, x1, y1, txt = block
    clean = re.sub(r"\s+", " ", txt).strip()
    if len(clean) >= 160:
        return True
    # Running body paragraph typically spans near full column width (~240pt) with >= 3 lines and punctuation
    lines = [ln for ln in txt.splitlines() if ln.strip()]
    if (x1 - x0) > page_w * 0.36 and len(lines) >= 3 and clean.endswith((".", "?", "!")):
        return True
    return False


def find_figure_captions(
    text_blocks: list[tuple[float, float, float, float, str]]
) -> list[dict[str, Any]]:
    """Detect all numbered `Fig. X.Y` / `FIGURE X.Y` caption blocks on a page."""
    captions: list[dict[str, Any]] = []
    for x0, y0, x1, y1, txt in text_blocks:
        clean = re.sub(r"\s+", " ", txt).strip()
        m = FIG_CAPTION_START_RE.match(clean)
        if m:
            raw_num = m.group(1).replace("-", ".")
            captions.append(
                {
                    "label": f"Fig. {raw_num}",
                    "num_str": raw_num,
                    "rect": fitz.Rect(x0, y0, x1, y1),
                    "caption_text": clean,
                }
            )
    captions.sort(key=lambda c: (c["rect"].y0, c["rect"].x0))
    return captions


def extract_page_figures_rendered(
    page: fitz.Page,
    text_blocks: list[tuple[float, float, float, float, str]],
    chapter_num: int,
    code: str,
    pdf_page_1based: int,
    book_page_str: str,
    fig_dir: Path,
    dpi: int = 300,
    min_size: int = 150,
) -> list[dict[str, Any]]:
    """
    Detect every numbered figure (`Fig. X.Y`) on the page, compute its exact composite
    bounding box (tiled raster art + overlying vector labels/arrows/axes), and render
    it cleanly at `dpi` (default 300 DPI) so zero vector text labels are ever lost.
    """
    page_w, page_h = page.rect.width, page.rect.height
    # Detect whether this page has a top running header (full-page figures omit it and start near y=20)
    header_floor = 12.0
    for bx0, by0, bx1, by1, btxt in text_blocks:
        clean_hdr = re.sub(r"\s+", " ", btxt).strip()
        if by1 < 46.0 and (
            clean_hdr.isdigit()
            or clean_hdr.upper().startswith(f"CHAPTER {chapter_num}")
            or clean_hdr.upper().startswith("APPENDIX")
        ):
            header_floor = max(header_floor, by1 + 3.0)
    footer_ceil = page_h - 32.0

    captions = find_figure_captions(text_blocks)
    if not captions:
        return []

    # 1. Gather and cluster embedded raster image tiles on this page
    raw_img_rects: list[fitz.Rect] = []
    for im in page.get_images(full=True):
        xref = im[0]
        for r in page.get_image_rects(xref):
            if r.width > 8 and r.height > 8 and r.y1 > header_floor:
                raw_img_rects.append(fitz.Rect(r))
    img_clusters = cluster_rects(raw_img_rects, tolerance=12.0)

    # 2. Gather vector drawings (for label leader lines, arrows, or pure-vector diagrams)
    drawing_rects: list[fitz.Rect] = []
    for d in page.get_drawings():
        r = d.get("rect")
        if r and r.width > 2 and r.height > 2 and r.y0 >= header_floor and r.y1 <= footer_ceil:
            # Skip full-page decorative borders
            if r.width < page_w * 0.96 and r.height < page_h * 0.92:
                drawing_rects.append(fitz.Rect(r))

    used_cluster_indices: set[int] = set()
    results: list[dict[str, Any]] = []

    for cap_idx, cap in enumerate(captions):
        cap_rect: fitz.Rect = cap["rect"]

        # Vertical ceiling: do not cross into a previous caption positioned directly above this figure
        y_ceiling = header_floor
        for prev in captions[:cap_idx]:
            pr = prev["rect"]
            # Previous caption overlaps horizontally and lies above current caption
            horiz_overlap = min(pr.x1, cap_rect.x1) - max(pr.x0, cap_rect.x0)
            if pr.y1 < cap_rect.y0 and horiz_overlap > 30:
                y_ceiling = max(y_ceiling, pr.y1 + 6.0)

        # Match the best image cluster directly above this caption
        best_cluster_idx: int | None = None
        best_score = float("inf")
        for idx, cl in enumerate(img_clusters):
            if idx in used_cluster_indices:
                continue
            # Cluster must be primarily above caption and below y_ceiling (allow full-page top bleed)
            if cl.y1 > cap_rect.y0 + 14.0 or (y_ceiling > header_floor and cl.y0 < y_ceiling - 12.0):
                continue
            # Require horizontal alignment with caption
            horiz_overlap = min(cl.x1, cap_rect.x1) - max(cl.x0, cap_rect.x0)
            if horiz_overlap < 20.0:
                continue
            v_gap = max(0.0, cap_rect.y0 - cl.y1)
            if v_gap > 110.0:
                continue
            if v_gap < best_score:
                best_score = v_gap
                best_cluster_idx = idx

        fig_rect: fitz.Rect | None = None
        if best_cluster_idx is not None:
            fig_rect = fitz.Rect(img_clusters[best_cluster_idx])
            used_cluster_indices.add(best_cluster_idx)
        else:
            # Pure-vector figure fallback: cluster vector drawings strictly above caption & aligned horizontally
            cand_drawings = [
                r
                for r in drawing_rects
                if r.y0 >= y_ceiling
                and r.y1 <= cap_rect.y0 + 2.0
                and min(r.x1, cap_rect.x1 + 25) - max(r.x0, cap_rect.x0 - 25) > 5
            ]
            if cand_drawings:
                vec_clusters = cluster_rects(cand_drawings, tolerance=18.0)
                # Pick the cluster closest above the caption with meaningful size
                valid_vc = [
                    c
                    for c in vec_clusters
                    if c.width >= 60 and c.height >= 45 and (cap_rect.y0 - c.y1) <= 80
                ]
                if valid_vc:
                    valid_vc.sort(key=lambda c: max(0.0, cap_rect.y0 - c.y1))
                    fig_rect = fitz.Rect(valid_vc[0])

        if fig_rect is None:
            continue

        # 3. Expand fig_rect to capture vector text labels (e.g. "Microbe", "Plasma cells", "β2m", axis titles)
        #    that sit slightly outside the tiled raster boundaries without swallowing column body text.
        is_single_col_fig = cap_rect.width < page_w * 0.50
        horiz_min_bound = (cap_rect.x0 - 18.0) if is_single_col_fig else max(24.0, min(fig_rect.x0, cap_rect.x0) - 36.0)
        horiz_max_bound = (cap_rect.x1 + 18.0) if is_single_col_fig else min(page_w - 24.0, max(fig_rect.x1, cap_rect.x1) + 36.0)

        label_search_rect = fitz.Rect(
            horiz_min_bound,
            max(y_ceiling, fig_rect.y0 - 26.0),
            horiz_max_bound,
            cap_rect.y0 - 1.5,
        )

        for blk in text_blocks:
            bx0, by0, bx1, by1, _ = blk
            brect = fitz.Rect(bx0, by0, bx1, by1)
            # Never absorb captions or running headers or body paragraphs
            if brect.intersects(cap_rect) or by0 < y_ceiling or by1 > cap_rect.y0 - 0.5:
                continue
            if is_likely_body_paragraph(blk, page_w):
                continue
            if label_search_rect.contains(brect) or (
                brect.intersects(fitz.Rect(fig_rect.x0 - 24, fig_rect.y0 - 20, fig_rect.x1 + 24, fig_rect.y1 + 6))
                and bx0 >= horiz_min_bound
                and bx1 <= horiz_max_bound
            ):
                fig_rect |= brect

        # Expand for nearby vector arrows/brackets belonging to the figure
        vec_pad_rect = fitz.Rect(
            max(horiz_min_bound, fig_rect.x0 - 14.0),
            max(y_ceiling, fig_rect.y0 - 14.0),
            min(horiz_max_bound, fig_rect.x1 + 14.0),
            cap_rect.y0 - 1.5,
        )
        for dr in drawing_rects:
            if dr.y0 >= y_ceiling and dr.y1 <= cap_rect.y0 - 1.5 and dr.intersects(vec_pad_rect):
                if dr.x0 >= horiz_min_bound and dr.x1 <= horiz_max_bound:
                    fig_rect |= dr

        # Clean visual padding (clamped tightly above caption and below running header)
        clip = fitz.Rect(
            max(12.0, fig_rect.x0 - 6.0),
            max(y_ceiling, fig_rect.y0 - 6.0),
            min(page_w - 12.0, fig_rect.x1 + 6.0),
            min(cap_rect.y0 - 2.0, fig_rect.y1 + 5.0),
        )

        if clip.width <= 30 or clip.height <= 30:
            continue

        # Render full figure region at 300 DPI (with all vector text labels & arrows baked in crisply!)
        pix = page.get_pixmap(clip=clip, dpi=dpi, alpha=False)
        if pix.width < min_size or pix.height < min_size:
            continue

        parts = re.split(r"[.\-]", cap["num_str"])
        if len(parts) >= 2 and parts[0].isdigit():
            fig_slug = f"fig_{int(parts[0]):02d}_{parts[1].zfill(2) if parts[1].isdigit() else parts[1]}"
        else:
            fig_slug = "fig_" + re.sub(r"[^a-z0-9]+", "_", cap["num_str"].lower()).strip("_")

        filename = f"{fig_slug}.png"
        out_path = fig_dir / filename
        # Guard against rare duplicate labels on same chapter (e.g. Fig 1.1 continued)
        if out_path.exists():
            suffix = 2
            while (fig_dir / f"{fig_slug}_p{suffix}.png").exists():
                suffix += 1
            filename = f"{fig_slug}_p{suffix}.png"
            out_path = fig_dir / filename

        pix.save(str(out_path))

        results.append(
            {
                "id": filename.removesuffix(".png"),
                "filename": filename,
                "rel_path": f"assets/book-figures/{code}/{filename}",
                "chapter": chapter_num,
                "pdf_page": pdf_page_1based,
                "book_page": book_page_str,
                "width": pix.width,
                "height": pix.height,
                "dpi": dpi,
                "render_mode": "300dpi_cropped_region",
                "figure_label": cap["label"],
                "caption": cap["caption_text"],
                "bbox_pt": [round(clip.x0, 1), round(clip.y0, 1), round(clip.x1, 1), round(clip.y1, 1)],
            }
        )

    return results


def sort_blocks_reading_order(page: fitz.Page) -> list[tuple[float, float, float, float, str]]:
    """
    Sort text blocks respecting single-column headers/captions and two-column
    academic body layout typical of Elsevier textbooks.
    """
    page_w = page.rect.width
    mid_x = page_w * 0.5
    raw_blocks = page.get_text("blocks")

    text_blocks = []
    for b in raw_blocks:
        if len(b) >= 7 and b[6] != 0:
            continue
        x0, y0, x1, y1, text = b[0], b[1], b[2], b[3], b[4].strip()
        if not text:
            continue
        text_blocks.append((x0, y0, x1, y1, text))

    if not text_blocks:
        return []

    wide = []
    left = []
    right = []
    for blk in text_blocks:
        x0, y0, x1, y1, _ = blk
        w = x1 - x0
        if w > page_w * 0.60 or (x0 < mid_x * 0.85 and x1 > mid_x * 1.15):
            wide.append(blk)
        elif (x0 + x1) / 2 < mid_x:
            left.append(blk)
        else:
            right.append(blk)

    if len(right) < 2 or len(left) < 2:
        return sorted(text_blocks, key=lambda b: (round(b[1] / 6), b[0]))

    wide.sort(key=lambda b: b[1])
    bands: list[tuple[float, float, tuple | None]] = []
    prev_y = -1.0
    for wb in wide:
        bands.append((prev_y, wb[1], wb))
        prev_y = wb[3]
    bands.append((prev_y, page.rect.height + 100.0, None))

    ordered: list[tuple[float, float, float, float, str]] = []
    for y_start, y_end, wide_blk in bands:
        band_left = sorted(
            [b for b in left if y_start <= (b[1] + b[3]) / 2 < y_end],
            key=lambda b: (b[1], b[0]),
        )
        band_right = sorted(
            [b for b in right if y_start <= (b[1] + b[3]) / 2 < y_end],
            key=lambda b: (b[1], b[0]),
        )
        ordered.extend(band_left)
        ordered.extend(band_right)
        if wide_blk is not None:
            ordered.append(wide_blk)

    seen = set(id(b) for b in ordered)
    for b in text_blocks:
        if id(b) not in seen:
            ordered.append(b)
    return ordered


def clean_extracted_block(text: str) -> str:
    text = text.replace("\u00ad", "").replace("\u200b", "")
    text = re.sub(r"-\n([a-z])", r"\1", text)
    lines = [ln.rstrip() for ln in text.splitlines()]
    out_lines: list[str] = []
    for ln in lines:
        s = ln.strip()
        if not s:
            continue
        if out_lines and not re.match(r"^(?:•|Ñ|-|\*|\d+[.)]|FIGURE|FIG\.|TABLE|BOX)\b", s, re.IGNORECASE):
            if not out_lines[-1].endswith((":", ".", "?", "!")):
                out_lines[-1] = out_lines[-1] + " " + s
                continue
        out_lines.append(s)
    return "\n".join(out_lines)


def extract_chapter(
    pdf_path: Path,
    toc_path: Path,
    chapter_num: int,
    start_override: int | None = None,
    end_override: int | None = None,
    min_size: int = 150,
    dpi: int = 300,
) -> dict[str, Any]:
    code = f"ch{chapter_num:02d}"
    title_en = f"Chapter {chapter_num}"
    book_start_page: int | None = None
    subheadings: list[dict[str, Any]] = []

    ch_info: dict[str, Any] = {}
    try:
        ch_info = load_chapter_info(toc_path, chapter_num)
        title_en = ch_info.get("title_en", title_en)
        book_start_page = ch_info.get("book_start_page")
        subheadings = ch_info.get("subheadings", [])
    except Exception:
        if not (start_override and end_override):
            raise

    pdf_start = start_override or int(ch_info["pdf_start_page"])
    pdf_end = end_override or int(ch_info["pdf_end_page"])

    doc = fitz.open(pdf_path)
    total_pages = len(doc)
    pdf_start = max(1, pdf_start)
    pdf_end = min(total_pages, pdf_end)

    text_out_path = Path("source-book/extracted") / f"{code}-text.md"
    fig_dir = Path("assets/book-figures") / code
    fig_dir.mkdir(parents=True, exist_ok=True)
    text_out_path.parent.mkdir(parents=True, exist_ok=True)

    # Clean stale PNGs in chapter figure directory so re-runs stay deterministic
    for old_png in fig_dir.glob("*.png"):
        old_png.unlink()

    book_pages_label = (
        f"{book_start_page}-{book_start_page + (pdf_end - pdf_start)}"
        if isinstance(book_start_page, int)
        else "N/A"
    )

    md_parts: list[str] = [
        "---",
        f"chapter: {chapter_num}",
        f"code: {code}",
        f'title_en: "{title_en.replace(chr(34), chr(39))}"',
        f'pdf_pages: "{pdf_start}-{pdf_end}"',
        f'book_pages: "{book_pages_label}"',
        f"page_count: {pdf_end - pdf_start + 1}",
        f'extracted_at: "{datetime.now(timezone.utc).isoformat()}"',
        "---",
        "",
        f"# Chapter {chapter_num}: {title_en}",
        "",
    ]

    if subheadings:
        md_parts.append("## Chapter Outline (Headings Checklist)")
        for sh in subheadings:
            indent = "  " * max(0, int(sh.get("level", 1)) - 1)
            bp_hint = (
                f"Book p.{book_start_page + (int(sh['pdf_page']) - pdf_start)}"
                if isinstance(book_start_page, int)
                else f"PDF p.{sh['pdf_page']}"
            )
            md_parts.append(f"{indent}- {sh['title']} ({bp_hint})")
        md_parts.append("")

    extracted_figures: list[dict[str, Any]] = []

    try:
        for pno_1based in range(pdf_start, pdf_end + 1):
            page = doc[pno_1based - 1]
            if isinstance(book_start_page, int):
                book_page_str = str(book_start_page + (pno_1based - pdf_start))
            else:
                lbl = (page.get_label() or "").strip()
                book_page_str = lbl if lbl else "N/A"

            ordered_blocks = sort_blocks_reading_order(page)

            # Extract 300 DPI cropped full figures (with vector labels intact)
            page_figs = extract_page_figures_rendered(
                page=page,
                text_blocks=ordered_blocks,
                chapter_num=chapter_num,
                code=code,
                pdf_page_1based=pno_1based,
                book_page_str=book_page_str,
                fig_dir=fig_dir,
                dpi=dpi,
                min_size=min_size,
            )
            extracted_figures.extend(page_figs)

            # Record figure bounding boxes so internal figure-label noise isn't dumped randomly in body text
            fig_rects = [fitz.Rect(*f["bbox_pt"]) for f in page_figs]

            md_parts.append(f"\n<!-- PDF Page {pno_1based} | Book Page {book_page_str} -->")
            md_parts.append(f"## [Book p.{book_page_str} | PDF p.{pno_1based}]\n")

            for x0, y0, x1, y1, raw_txt in ordered_blocks:
                # Skip top running header line (page number + "CHAPTER N ...")
                if y1 < 44.0 and (
                    raw_txt.strip().isdigit() or raw_txt.strip().upper().startswith(f"CHAPTER {chapter_num}")
                ):
                    continue
                brect = fitz.Rect(x0, y0, x1, y1)
                # Keep figure captions in text, skip isolated tiny labels sitting strictly inside rendered figures
                if not FIG_CAPTION_START_RE.match(raw_txt.strip()):
                    if any(fr.contains(brect) for fr in fig_rects):
                        continue

                cleaned = clean_extracted_block(raw_txt)
                if cleaned:
                    md_parts.append(cleaned)
                    md_parts.append("")
    finally:
        doc.close()

    text_out_path.write_text("\n".join(md_parts).strip() + "\n", encoding="utf-8")

    chapter_fig_index = {
        "chapter": chapter_num,
        "code": code,
        "title_en": title_en,
        "pdf_pages": f"{pdf_start}-{pdf_end}",
        "book_pages": book_pages_label,
        "dpi": dpi,
        "min_size_px": min_size,
        "figure_count": len(extracted_figures),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "figures": extracted_figures,
    }
    (fig_dir / "figures-index.json").write_text(
        json.dumps(chapter_fig_index, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    master_index_path = Path("assets/book-figures/figures-index.json")
    master_index: dict[str, Any] = {}
    if master_index_path.exists():
        try:
            loaded = json.loads(master_index_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                master_index = loaded
        except Exception:
            master_index = {}
    master_index[code] = chapter_fig_index
    master_index_path.write_text(
        json.dumps(master_index, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    return {
        "code": code,
        "text_path": str(text_out_path),
        "pages_extracted": pdf_end - pdf_start + 1,
        "figures_extracted": len(extracted_figures),
        "figures_dir": str(fig_dir),
        "figures": extracted_figures,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract chapter text and 300 DPI figures from Abbas PDF")
    parser.add_argument("--chapter", type=int, required=True, help="Chapter number (e.g., 1)")
    parser.add_argument("--start", type=int, default=None, help="Optional override for 1-based PDF start page")
    parser.add_argument("--end", type=int, default=None, help="Optional override for 1-based PDF end page")
    parser.add_argument("--min-size", type=int, default=150, help="Minimum image width/height in pixels (default: 150)")
    parser.add_argument("--dpi", type=int, default=300, help="Render DPI for cropped figures (default: 300)")
    parser.add_argument("--pdf", default="source-book/abbas-original.pdf", help="Path to Abbas PDF")
    parser.add_argument("--toc", default="source-book/toc.json", help="Path to toc.json")
    args = parser.parse_args()

    try:
        res = extract_chapter(
            pdf_path=Path(args.pdf),
            toc_path=Path(args.toc),
            chapter_num=args.chapter,
            start_override=args.start,
            end_override=args.end,
            min_size=args.min_size,
            dpi=args.dpi,
        )
        print(
            f"[OK] Chapter {args.chapter} ({res['code']}): extracted {res['pages_extracted']} pages -> "
            f"{res['text_path']} | {res['figures_extracted']} full 300 DPI figures -> {res['figures_dir']}"
        )
        for f in res["figures"]:
            print(
                f"  - {f['filename']:<16} | {f['figure_label']:<10} | Book p.{f['book_page']:<3} | "
                f"{f['width']}x{f['height']}px"
            )
        return 0
    except Exception as exc:
        print(f"[ERROR] {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
