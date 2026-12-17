#!/usr/bin/env python3
"""
build_pdf.py — Generate minimal academic monochrome PDFs (with full-color
Abbas book figures and vector SVG diagrams) from Single Source of Truth files.

Outputs per chapter in dist-pdf/chNN/:
  - full.pdf       (Full lecture notes + end-of-chapter clinical case answers)
  - quick.pdf      (10-minute high-yield review)
  - exam-sheet.pdf (Dense 1-2 page exam cheat sheet)
  - qbank.pdf      (Part 1: 200 questions | Quick Key | Part 2: Detailed explanations)

Combined book outputs in dist-pdf/combined/ (with --combined).

PDF Engine Auto-Fallback Chain:
  1. Playwright bundled Chromium
  2. Playwright with system Google Chrome / Microsoft Edge / Brave / Chromium
  3. WeasyPrint (if installed)

Usage:
    .venv/bin/python scripts/build_pdf.py --chapter 1
    .venv/bin/python scripts/build_pdf.py --chapter 1 --only full
    .venv/bin/python scripts/build_pdf.py --all --combined
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import html
import json
import os
import re
import shutil
import sys
import tempfile
from datetime import date
from pathlib import Path
from typing import Any

import pymupdf as fitz  # PyMuPDF (used for combining & compressing PDFs cleanly)
import yaml
from bs4 import BeautifulSoup
from markdown_it import MarkdownIt
from PIL import Image


ROOT = Path(__file__).resolve().parent.parent
TEMPLATES_DIR = ROOT / "templates"
FONTS_DIR = ROOT / "assets" / "fonts"
DIST_DIR = ROOT / "dist-pdf"

# Optimal A4 print image target (~200 DPI across 170mm printable width)
# Keeps all book figure text razor-sharp in full color while cutting PDF size ~85%
PDF_IMAGE_MAX_WIDTH = 1350
PDF_JPEG_QUALITY = 85

PERSIAN_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")

LAYER_LABELS = {
    "full": "لایه ۱ — جزوه کامل دانشگاهی",
    "quick": "لایه ۲ — مرور سریع ۱۰ دقیقه‌ای",
    "exam-sheet": "لایه ۳ — برگه شب امتحان",
}

QTYPE_LABELS = {
    "clinical": "سناریوی بالینی",
    "experimental": "آزمایش فکری / تجربی",
    "conceptual": "مفهومی / مقایسه‌ای",
    "data_analysis": "تحلیل شکل و داده",
}

DIFF_LABELS = {
    "hard": "سخت",
    "very_hard": "بسیار سخت",
}

SYSTEM_BROWSER_CANDIDATES = [
    # macOS
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    # Linux
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge",
    # Windows
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
]


def to_fa_digits(value: Any) -> str:
    return str(value).translate(PERSIAN_DIGITS)


def build_font_faces_css() -> str:
    """Generate @font-face rules pointing to local assets/fonts/ files (with system fallback)."""
    font_weights = [
        ("Vazirmatn-Light.ttf", 300),
        ("Vazirmatn-Regular.ttf", 400),
        ("Vazirmatn-Medium.ttf", 500),
        ("Vazirmatn-SemiBold.ttf", 600),
        ("Vazirmatn-Bold.ttf", 700),
        ("Vazirmatn-ExtraBold.ttf", 800),
    ]
    rules: list[str] = []
    for filename, weight in font_weights:
        fpath = FONTS_DIR / filename
        if fpath.exists():
            uri = fpath.resolve().as_uri()
            rules.append(
                f"@font-face {{\n"
                f"  font-family: 'Vazirmatn';\n"
                f"  src: url('{uri}') format('truetype');\n"
                f"  font-weight: {weight};\n"
                f"  font-style: normal;\n"
                f"  font-display: swap;\n"
                f"}}"
            )
    bnaz = FONTS_DIR / "BNazanin.ttf"
    if bnaz.exists():
        rules.append(
            f"@font-face {{\n"
            f"  font-family: 'B Nazanin';\n"
            f"  src: url('{bnaz.resolve().as_uri()}') format('truetype');\n"
            f"  font-weight: 400;\n"
            f"  font-style: normal;\n"
            f"}}"
        )
    return "\n".join(rules)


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


def create_markdown_renderer() -> MarkdownIt:
    md = MarkdownIt("commonmark", {"html": True, "typographer": False, "breaks": False})
    md.enable(["table", "strikethrough"])
    return md


def load_inline_svg(src_rel: str) -> str | None:
    p = Path(src_rel)
    if not p.is_absolute():
        p = ROOT / src_rel
    if not p.exists() or p.suffix.lower() != ".svg":
        return None
    svg_text = p.read_text(encoding="utf-8").strip()
    # Remove XML declaration if present
    svg_text = re.sub(r"^<\?xml[^>]*\?>\s*", "", svg_text)
    return svg_text


def resolve_asset_uri(src_rel: str) -> str:
    if src_rel.startswith(("http://", "https://", "data:", "file://")):
        return src_rel
    p = Path(src_rel)
    if not p.is_absolute():
        p = ROOT / src_rel
    if p.exists():
        return p.resolve().as_uri()
    return src_rel


def resolve_optimized_pdf_image_uri(src_rel: str, img_cache_dir: Path | None) -> str:
    """
    Convert heavy 300 DPI PNG figures into crisp ~200 DPI full-color JPEGs inside a
    temporary build directory so Chromium embeds compact streams (original 300 DPI PNGs
    in assets/book-figures/ are NEVER modified). SVGs remain untouched as vectors.
    """
    if img_cache_dir is None or src_rel.startswith(("http://", "https://", "data:", "file://")):
        return resolve_asset_uri(src_rel)
    p = Path(src_rel)
    if not p.is_absolute():
        p = ROOT / src_rel
    if not p.exists() or p.suffix.lower() not in (".png", ".jpg", ".jpeg"):
        return resolve_asset_uri(src_rel)

    digest = hashlib.sha1(str(p.resolve()).encode("utf-8")).hexdigest()[:12]
    out_jpg = img_cache_dir / f"{p.stem}_{digest}.jpg"
    if out_jpg.exists():
        return out_jpg.resolve().as_uri()

    try:
        with Image.open(p) as im:
            # Composite transparency cleanly onto pure white for print
            if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
                rgba = im.convert("RGBA")
                bg = Image.new("RGB", rgba.size, (255, 255, 255))
                bg.paste(rgba, mask=rgba.split()[-1])
                rgb = bg
            elif im.mode != "RGB":
                rgb = im.convert("RGB")
            else:
                rgb = im

            w, h = rgb.size
            if w > PDF_IMAGE_MAX_WIDTH:
                new_h = max(1, round(h * (PDF_IMAGE_MAX_WIDTH / w)))
                rgb = rgb.resize((PDF_IMAGE_MAX_WIDTH, new_h), Image.Resampling.LANCZOS)

            rgb.save(
                out_jpg,
                format="JPEG",
                quality=PDF_JPEG_QUALITY,
                optimize=True,
                progressive=False,
                subsampling=1,
            )
        return out_jpg.resolve().as_uri()
    except Exception as exc:
        print(f"[WARN] Falling back to raw image for {p.name}: {exc}")
        return p.resolve().as_uri()


def optimize_pdf_file(pdf_path: Path) -> None:
    """Losslessly compact PDF structure, object streams, and embedded streams with PyMuPDF."""
    if not pdf_path.exists():
        return
    tmp_opt = pdf_path.with_suffix(".opt.pdf")
    try:
        with fitz.open(pdf_path) as doc:
            doc.save(
                str(tmp_opt),
                garbage=4,
                deflate=True,
                clean=True,
                deflate_images=True,
                deflate_fonts=True,
            )
        if tmp_opt.exists() and tmp_opt.stat().st_size > 0:
            if tmp_opt.stat().st_size < pdf_path.stat().st_size:
                tmp_opt.replace(pdf_path)
            else:
                tmp_opt.unlink()
    except Exception as exc:
        print(f"[WARN] PyMuPDF compression skipped for {pdf_path.name}: {exc}")
        if tmp_opt.exists():
            tmp_opt.unlink()


def preprocess_custom_blocks(md_text: str, md_renderer: MarkdownIt) -> tuple[str, list[dict[str, str]]]:
    """
    Convert project-specific directive blocks into semantic HTML before main Markdown render:
      - :::exam-trap [title] ... :::
      - :::clinical-pearl [title] ... :::
      - :::case [title] ... ---answer--- ... :::
      - :::diagram [title] src="..." ... :::
    Returns (processed_markdown, extracted_case_answers).
    """
    case_answers: list[dict[str, str]] = []
    case_counter = 0

    block_re = re.compile(
        r"^:::(at-a-glance|exam-trap|clinical-pearl|clinical-note|case|diagram)\s*([^\n]*)\n(.*?)\n:::\s*$",
        re.MULTILINE | re.DOTALL,
    )

    def render_inner(text: str) -> str:
        return md_renderer.render(text.strip())

    def replacer(match: re.Match[str]) -> str:
        nonlocal case_counter
        kind = match.group(1)
        header_raw = match.group(2).strip()
        body = match.group(3).strip()

        # Extract optional [Title]
        title_match = re.search(r"\[([^\]]+)\]", header_raw)
        title = title_match.group(1).strip() if title_match else ""

        if kind in ("at-a-glance", "exam-trap", "clinical-pearl", "clinical-note"):
            normalized_kind = "clinical-pearl" if kind == "clinical-note" else kind
            defaults = {
                "at-a-glance": ("در یک نگاه", ""),
                "exam-trap": ("تله امتحانی و تمایز کلیدی", "تله امتحانی"),
                "clinical-pearl": ("نکته بالینی (Clinical Pearl)", "Clinical Pearl"),
            }
            default_title, tag_text = defaults[normalized_kind]
            final_title = title or default_title
            title_html = md_renderer.renderInline(final_title)
            inner_html = render_inner(body)
            tag_html = f'<span class="callout-tag">{html.escape(tag_text)}</span>' if tag_text else ""
            return (
                f'\n<div class="callout-box callout-{normalized_kind}">\n'
                f'  <div class="callout-title"><span>{title_html}</span>{tag_html}</div>\n'
                f'  <div class="callout-body">{inner_html}</div>\n'
                f"</div>\n"
            )

        if kind == "case":
            case_counter += 1
            case_num_fa = to_fa_digits(case_counter)
            final_title = title or f"کیس بالینی و پرسش تحلیلی {case_num_fa}"
            title_html = md_renderer.renderInline(final_title)
            if "---answer---" in body:
                stem_md, answer_md = body.split("---answer---", 1)
            else:
                stem_md, answer_md = body, ""

            stem_html = render_inner(stem_md)
            if answer_md.strip():
                case_answers.append(
                    {
                        "num": str(case_counter),
                        "num_fa": case_num_fa,
                        "title_html": title_html,
                        "answer_html": render_inner(answer_md),
                    }
                )
            ref_line = (
                f'<div class="case-ref-note">← پاسخ تشریحی در بخش پاسخنامه کیس‌های انتهای فصل (شماره {case_num_fa})</div>'
                if answer_md.strip()
                else ""
            )
            return (
                f'\n<div class="case-box">\n'
                f'  <div class="case-header"><span>{title_html}</span>'
                f'<span>کیس شماره {case_num_fa}</span></div>\n'
                f'  <div class="case-stem">{stem_html}</div>\n'
                f"  {ref_line}\n"
                f"</div>\n"
            )

        if kind == "diagram":
            src_match = re.search(r'src=["\']([^"\']+)["\']', header_raw)
            src = src_match.group(1).strip() if src_match else ""
            if src:
                media_html = (
                    f'<img class="vector-svg-img" src="{html.escape(resolve_asset_uri(src))}" '
                    f'alt="{html.escape(title)}" />'
                )
            else:
                media_html = "<p>[مسیر دیاگرام تعریف نشده است]</p>"

            caption_parts = []
            if title:
                caption_parts.append(f'<span class="fig-label">{md_renderer.renderInline(title)}:</span>')
            if body:
                caption_parts.append(md_renderer.renderInline(re.sub(r"\s+", " ", body)))
            caption_html = f"<figcaption>{' '.join(caption_parts)}</figcaption>" if caption_parts else ""

            return (
                f'\n<figure class="diagram-figure">\n'
                f"  {media_html}\n"
                f"  {caption_html}\n"
                f"</figure>\n"
            )

        return match.group(0)

    processed = block_re.sub(replacer, md_text)
    return processed, case_answers


_GREEK_CHARS = r"αβγδεζηθικλμνξοπρστυφχψωΔΦΩ"
_LATIN_LET = rf"A-Za-z{_GREEK_CHARS}"
_LATIN_ALNUM = rf"A-Za-z0-9{_GREEK_CHARS}"

# Trailing immunological signs (only when NOT immediately followed by another alphanumeric/Greek char)
_LTR_TRAIL_SIGN = (
    rf"(?:[+\-\u2212]/[+\-\u2212]"
    rf"|[+\u2212↑↓%]+(?![{_LATIN_ALNUM}])"
    rf"|-(?![A-Za-z0-9_\u0600-\u06FF]))"
)

# Balanced inline parenthetical alias/formula (no Persian, commas, semicolons, or newlines)
# Examples: V(D)J, F(ab')2, CXCL8(IL-8), P-selectin (CD62P), 5-hydroxyindoleacetic acid (5-HIAA)
_LTR_PAREN_CONTENT = (
    rf"[{_LATIN_ALNUM}'](?:[{_LATIN_ALNUM}'+\-\u2212\u2013/.: ~≈×→↔↑↓&%]*[{_LATIN_ALNUM}'+\u2212↑↓%])?"
)
_LTR_ATTACHED_PAREN = rf"\({_LTR_PAREN_CONTENT}\)(?:[{_LATIN_ALNUM}]+{_LTR_TRAIL_SIGN}*|{_LTR_TRAIL_SIGN}+)?"

# Single compact Latin/numeric/immunology token (unambiguous, linear-time)
_LTR_BASE_TOK = (
    rf"(?:(?:Fig|pp?|No|Vol|Ch)\.(?=[ \t]+[0-9])"
    rf"|10\^[0-9]+"
    rf"|[{_LATIN_ALNUM}]+(?:(?:\.[0-9]+|,[0-9]{{3}}|[\-\u2212+:^'][{_LATIN_ALNUM}]+))*)"
    rf"(?:{_LTR_ATTACHED_PAREN})*{_LTR_TRAIL_SIGN}*"
)

# Inter-token connectors inside ONE contiguous English/Latin phrase
# Never crosses newlines, Persian chars/punctuation, RTL arrow (←), bullet (•), em-dash (—), pipe (|), or colon-space (: )
_LTR_PHRASE_CONN = (
    r"(?:"
    r"[ \t]*(?:→|↔|[&·~≈≠×=]|/(?![ \t]*[\u0600-\u06FF])|\u2013)[ \t]*"
    r"|[ \t]+\+[ \t]*"
    r"|,[ \t]+"
    r"|[ \t]+"
    r")"
)

LTR_IMMUNO_TERM_RE = re.compile(
    rf"(?<![A-Za-z0-9_{_GREEK_CHARS}])"
    rf"({_LTR_BASE_TOK}(?:{_LTR_PHRASE_CONN}{_LTR_BASE_TOK}|[ \t]+{_LTR_ATTACHED_PAREN})*)"
    rf"(?![A-Za-z0-9_{_GREEK_CHARS}])"
)

_SPECIAL_IMMUNO_SYMBOL_RE = re.compile(rf"[\-\u2212\u2013+/:^×→↔↑↓=~≈≠%({_GREEK_CHARS}]")
_ASCII_DIGIT_RE = re.compile(r"[0-9]")
_LATIN_LETTER_RE = re.compile(rf"[{_LATIN_LET}]")
SCI_EXP_RE = re.compile(r"10\^([0-9]+)")

INLINE_BACKTICK_RE = re.compile(r"`([^`]+)`")


def _is_special_immuno_phrase(phrase: str) -> bool:
    """Return True if a contiguous Latin phrase contains a special immunology/scientific marker."""
    if _SPECIAL_IMMUNO_SYMBOL_RE.search(phrase):
        return True
    if _ASCII_DIGIT_RE.search(phrase) and _LATIN_LETTER_RE.search(phrase):
        return True
    return False


def _format_sci_exponents(escaped_text: str) -> str:
    """Convert scientific powers like 10^9 (including inside 25×10^9 or 25 × 10^9) into 10<sup>9</sup>."""
    return SCI_EXP_RE.sub(r"10<sup>\1</sup>", escaped_text)


def _wrap_ltr_tokens_unescaped(raw_text: str) -> str:
    """Safely isolate contiguous LTR immunology phrases on UNESCAPED text (prevents double-escaping &#x27;)."""
    parts: list[str] = []
    last = 0
    for m in LTR_IMMUNO_TERM_RE.finditer(raw_text):
        phrase = m.group(1)
        if not _is_special_immuno_phrase(phrase):
            continue
        if m.start() > last:
            parts.append(html.escape(raw_text[last : m.start()], quote=False))
        tok = _format_sci_exponents(html.escape(phrase, quote=False))
        parts.append(f'<span class="ltr-term" dir="ltr">{tok}</span>')
        last = m.end()
    if last < len(raw_text):
        parts.append(html.escape(raw_text[last:], quote=False))
    return "".join(parts)


def isolate_ltr_in_plain_text(text: str, preserve_newlines: bool = False) -> str:
    """Escape plain text, convert inline `...` code spans to LTR spans, and isolate technical phrases."""
    parts: list[str] = []
    last = 0
    for m in INLINE_BACKTICK_RE.finditer(text):
        before = text[last : m.start()]
        if before:
            parts.append(_wrap_ltr_tokens_unescaped(before))
        inner = _format_sci_exponents(html.escape(m.group(1), quote=False))
        parts.append(f'<span class="ltr-term" dir="ltr">{inner}</span>')
        last = m.end()
    tail = text[last:]
    if tail:
        parts.append(_wrap_ltr_tokens_unescaped(tail))
    out = "".join(parts)
    if preserve_newlines:
        out = out.replace("\n", "<br/>")
    return out


def auto_isolate_ltr_in_soup(soup: BeautifulSoup) -> None:
    """
    Safely isolate contiguous English immunology phrases inside HTML text nodes
    (skipping script/style/pre/svg), and still convert scientific exponents (e.g., 25×10^9)
    to 10<sup>9</sup> even when already inside an explicit dir="ltr" or <code> element.
    """
    from bs4 import NavigableString

    hard_skip_tags = {"script", "style", "pre", "svg"}
    for text_node in list(soup.find_all(string=True)):
        if type(text_node) is not NavigableString or not str(text_node).strip():
            continue
        hard_skip = False
        already_ltr = False
        for parent in text_node.parents:
            if parent.name in hard_skip_tags:
                hard_skip = True
                break
            if parent.name == "code" or parent.get("dir") == "ltr":
                already_ltr = True
        if hard_skip:
            continue
        raw = str(text_node)
        if already_ltr:
            if not SCI_EXP_RE.search(raw):
                continue
            replaced = _format_sci_exponents(html.escape(raw, quote=False))
            frag = BeautifulSoup(replaced, "html.parser")
            text_node.replace_with(frag)
            continue
        if not any(_is_special_immuno_phrase(m.group(1)) for m in LTR_IMMUNO_TERM_RE.finditer(raw)):
            continue
        replaced = _wrap_ltr_tokens_unescaped(raw)
        frag = BeautifulSoup(replaced, "html.parser")
        text_node.replace_with(frag)


def postprocess_html(raw_html: str, img_cache_dir: Path | None = None) -> str:
    """
    Upgrade standalone <img> paragraphs into academic <figure> elements,
    inline referenced SVG files for sharp vector printing, optimize raster figures
    for compact A4 PDFs, isolate LTR symbols, and highlight any optional OCR flags.
    """
    soup = BeautifulSoup(raw_html, "html.parser")

    # Convert standalone image paragraphs <p><img ...></p> into <figure>
    for img in list(soup.find_all("img")):
        src = img.get("src", "")
        alt = img.get("alt", "").strip()
        parent = img.parent

        if src.lower().endswith(".svg"):
            img["src"] = resolve_asset_uri(src)
            img["class"] = "vector-svg-img"
            if parent and parent.name == "p" and len([c for c in parent.contents if str(c).strip()]) == 1:
                fig = soup.new_tag("figure", attrs={"class": "diagram-figure"})
                img_copy = img.extract()
                fig.append(img_copy)
                if alt:
                    cap = soup.new_tag("figcaption")
                    cap.string = alt
                    fig.append(cap)
                parent.replace_with(fig)
            continue

        img["src"] = resolve_optimized_pdf_image_uri(src, img_cache_dir)
        if parent and parent.name == "p" and len([c for c in parent.contents if str(c).strip()]) == 1:
            fig = soup.new_tag("figure", attrs={"class": "academic-figure"})
            img_copy = img.extract()
            fig.append(img_copy)
            if alt:
                cap = soup.new_tag("figcaption")
                cap.string = alt
                fig.append(cap)
            parent.replace_with(fig)

    auto_isolate_ltr_in_soup(soup)
    rendered = str(soup)
    # Anchor Persian comma between adjacent LTR spans with RLM so print layout stays crisp
    rendered = re.sub(
        r'(</span>)\s*،\s*(<span\b[^>]*dir=["\']ltr["\'])',
        lambda m: f"{m.group(1)}\u200f،\u200f {m.group(2)}",
        rendered,
    )
    # Style [نیاز به بررسی دست‌خط] tags clearly in monochrome (for optional inbox handwritten notes)
    rendered = rendered.replace(
        "[نیاز به بررسی دست‌خط]",
        '<span class="ocr-flag">[نیاز به بررسی دست‌خط]</span>',
    )
    return rendered


def render_note_html(
    md_path: Path,
    chapter_num: int,
    layer: str,
    toc_entry: dict[str, Any] | None,
    img_cache_dir: Path | None = None,
) -> tuple[str, str]:
    raw_md = md_path.read_text(encoding="utf-8")
    meta, body_md = parse_frontmatter(raw_md)
    md_renderer = create_markdown_renderer()

    processed_md, case_answers = preprocess_custom_blocks(body_md, md_renderer)
    content_html = postprocess_html(md_renderer.render(processed_md), img_cache_dir=img_cache_dir)

    # Build end-of-chapter clinical case answers section (for full.pdf)
    case_answers_html = ""
    if case_answers:
        items = []
        for c in case_answers:
            items.append(
                f'<div class="case-answer-item">'
                f'  <div class="case-answer-title">پاسخ کیس شماره {c["num_fa"]} — {c["title_html"]}</div>'
                f'  <div class="case-answer-body">{c["answer_html"]}</div>'
                f"</div>"
            )
        case_answers_html = postprocess_html(
            '<section class="case-answers-section">\n'
            '  <h1>پاسخنامه تشریحی کیس‌های بالینی و پرسش‌های تحلیلی فصل</h1>\n'
            + "\n".join(items)
            + "\n</section>"
        )

    title_en = str(meta.get("title_en") or (toc_entry.get("title_en") if toc_entry else f"Chapter {chapter_num}"))
    title_en = re.sub(rf"^Chapter\s+{chapter_num}\s*:\s*", "", title_en, flags=re.IGNORECASE)
    title_fa = str(meta.get("title_fa") or title_en)
    abbas_pages = str(meta.get("abbas_pages") or (
        f"{toc_entry.get('book_start_page', '?')}-{toc_entry.get('book_end_page', '?')}" if toc_entry else "N/A"
    ))
    updated_at = str(meta.get("updated_at") or date.today().isoformat())
    layer_label = LAYER_LABELS.get(layer, layer)
    doc_title = f"فصل {to_fa_digits(chapter_num)} ({title_fa}) — {layer_label}"

    template = (TEMPLATES_DIR / "academic-note.html").read_text(encoding="utf-8")
    print_css = (TEMPLATES_DIR / "print.css").read_text(encoding="utf-8")

    final_html = (
        template.replace("{{DOC_TITLE}}", html.escape(doc_title))
        .replace("{{FONT_FACES}}", build_font_faces_css())
        .replace("{{PRINT_CSS}}", print_css)
        .replace("{{LAYER}}", html.escape(layer))
        .replace("{{LAYER_LABEL}}", html.escape(layer_label))
        .replace("{{CHAPTER_NUM}}", str(chapter_num))
        .replace("{{CHAPTER_NUM_FA}}", to_fa_digits(chapter_num))
        .replace("{{TITLE_FA}}", html.escape(title_fa))
        .replace("{{TITLE_EN}}", html.escape(title_en))
        .replace("{{ABBAS_PAGES}}", html.escape(abbas_pages))
        .replace("{{UPDATED_AT}}", html.escape(updated_at))
        .replace("{{CONTENT_HTML}}", content_html)
        .replace("{{CASE_ANSWERS_HTML}}", case_answers_html)
    )
    return final_html, doc_title


def render_qbank_html(qbank_path: Path, chapter_num: int, toc_entry: dict[str, Any] | None, chapter_meta: dict[str, Any]) -> tuple[str, str]:
    questions = json.loads(qbank_path.read_text(encoding="utf-8"))
    if not isinstance(questions, list):
        raise ValueError(f"Expected JSON list in {qbank_path}")

    title_en = str(chapter_meta.get("title_en") or (toc_entry.get("title_en") if toc_entry else f"Chapter {chapter_num}"))
    title_en = re.sub(rf"^Chapter\s+{chapter_num}\s*:\s*", "", title_en, flags=re.IGNORECASE)
    title_fa = str(chapter_meta.get("title_fa") or title_en)
    abbas_pages = str(chapter_meta.get("abbas_pages") or (
        f"{toc_entry.get('book_start_page', '?')}-{toc_entry.get('book_end_page', '?')}" if toc_entry else "N/A"
    ))

    # Distribution summary
    counts: dict[str, int] = {}
    for q in questions:
        t = q.get("type", "other")
        counts[t] = counts.get(t, 0) + 1
    dist_summary = " | ".join(f"{QTYPE_LABELS.get(k, k)}: {to_fa_digits(v)}" for k, v in counts.items())

    # Part 1: Clean exam booklet
    q_blocks: list[str] = []
    for idx, q in enumerate(questions, start=1):
        opts_html = []
        opts = q.get("options", {})
        for letter in ("A", "B", "C", "D"):
            opts_html.append(
                f'<li><span class="q-opt-letter" dir="ltr">{letter})</span> {isolate_ltr_in_plain_text(str(opts.get(letter, "")))}</li>'
            )
        qtype_fa = QTYPE_LABELS.get(q.get("type", ""), q.get("type", ""))
        diff_fa = DIFF_LABELS.get(q.get("difficulty", ""), q.get("difficulty", ""))
        subtopic = isolate_ltr_in_plain_text(str(q.get("subtopic", "")))
        q_blocks.append(
            f'<article class="q-item">\n'
            f'  <div class="q-meta-row">\n'
            f'    <span class="q-num">تست {to_fa_digits(idx)}</span>\n'
            f'    <span class="q-badges">'
            f'<span class="q-badge">{subtopic}</span>'
            f'<span class="q-badge">{html.escape(qtype_fa)}</span>'
            f'<span class="q-badge">{html.escape(diff_fa)}</span>'
            f"</span>\n"
            f"  </div>\n"
            f'  <div class="q-stem">{isolate_ltr_in_plain_text(str(q.get("stem", "")), preserve_newlines=True)}</div>\n'
            f'  <ul class="q-options">{"".join(opts_html)}</ul>\n'
            f"</article>"
        )

    # Quick Key Grid (10 columns x N rows)
    cols = 10
    rows_count = (len(questions) + cols - 1) // cols
    key_rows = ['<table class="quick-key-table"><thead><tr>']
    for c in range(cols):
        key_rows.append(f"<th>#</th><th>Key</th>")
    key_rows.append("</tr></thead><tbody>")
    for r in range(rows_count):
        key_rows.append("<tr>")
        for c in range(cols):
            q_idx = c * rows_count + r
            if q_idx < len(questions):
                ans = html.escape(str(questions[q_idx].get("correct", "-")))
                key_rows.append(f"<td>{q_idx + 1}</td><td><strong>{ans}</strong></td>")
            else:
                key_rows.append("<td></td><td></td>")
        key_rows.append("</tr>")
    key_rows.append("</tbody></table>")

    # Part 2: Detailed Answer Key
    a_blocks: list[str] = []
    for idx, q in enumerate(questions, start=1):
        correct = html.escape(str(q.get("correct", "")))
        ref = html.escape(str(q.get("abbas_ref", "")))
        expl = isolate_ltr_in_plain_text(str(q.get("explanation", "")))
        dnotes = q.get("distractor_notes", {}) or {}
        d_items = []
        for letter in ("A", "B", "C", "D"):
            if letter in dnotes:
                d_items.append(
                    f'<li><strong>گزینه <span dir="ltr">{letter}</span>:</strong> {isolate_ltr_in_plain_text(str(dnotes[letter]))}</li>'
                )
        a_blocks.append(
            f'<article class="ans-item">\n'
            f'  <div class="ans-header">\n'
            f'    <span class="ans-correct">تست {to_fa_digits(idx)} — پاسخ صحیح: گزینه <span dir="ltr">{correct}</span></span>\n'
            f'    <span class="ans-ref ltr-term" dir="ltr">{ref}</span>\n'
            f"  </div>\n"
            f'  <div class="ans-explanation">{expl}</div>\n'
            f'  <ul class="ans-distractors">{"".join(d_items)}</ul>\n'
            f"</article>"
        )

    doc_title = f"بانک تست فصل {to_fa_digits(chapter_num)} — {title_fa}"
    template = (TEMPLATES_DIR / "academic-qbank.html").read_text(encoding="utf-8")
    print_css = (TEMPLATES_DIR / "print.css").read_text(encoding="utf-8")

    final_html = (
        template.replace("{{DOC_TITLE}}", html.escape(doc_title))
        .replace("{{FONT_FACES}}", build_font_faces_css())
        .replace("{{PRINT_CSS}}", print_css)
        .replace("{{CHAPTER_NUM}}", str(chapter_num))
        .replace("{{CHAPTER_NUM_FA}}", to_fa_digits(chapter_num))
        .replace("{{TITLE_FA}}", html.escape(title_fa))
        .replace("{{TITLE_EN}}", html.escape(title_en))
        .replace("{{ABBAS_PAGES}}", html.escape(abbas_pages))
        .replace("{{TOTAL_QUESTIONS_FA}}", to_fa_digits(len(questions)))
        .replace("{{DIST_SUMMARY}}", html.escape(dist_summary))
        .replace("{{QUESTIONS_HTML}}", "\n".join(q_blocks))
        .replace("{{QUICK_KEY_HTML}}", "".join(key_rows))
        .replace("{{ANSWERS_HTML}}", "\n".join(a_blocks))
    )
    return final_html, doc_title


def find_system_browser() -> str | None:
    env_path = os.environ.get("ABBAS_CHROME_PATH")
    if env_path and Path(env_path).exists():
        return env_path
    for candidate in SYSTEM_BROWSER_CANDIDATES:
        if Path(candidate).exists():
            return candidate
    return None


def html_to_pdf(html_content: str, out_pdf: Path, header_title: str, compact_margins: bool = False) -> str:
    """
    Render HTML to PDF using Playwright (bundled Chromium -> system Chrome/Edge -> WeasyPrint).
    Returns the engine name used.
    """
    out_pdf.parent.mkdir(parents=True, exist_ok=True)
    tmp_html = out_pdf.with_suffix(".tmp.html")
    tmp_html.write_text(html_content, encoding="utf-8")

    margins = (
        {"top": "13mm", "right": "14mm", "bottom": "14mm", "left": "14mm"}
        if compact_margins
        else {"top": "22mm", "right": "20mm", "bottom": "22mm", "left": "20mm"}
    )

    header_tpl = (
        '<div style="width:100%;font-family:Vazirmatn,Tahoma,sans-serif;font-size:7.5pt;'
        'color:#555555;direction:rtl;padding:0 20mm 4px 20mm;border-bottom:0.5pt solid #d0d0d0;'
        'display:flex;justify-content:space-between;align-items:center;">'
        f"<span>{html.escape(header_title)}</span>"
        "<span>ایمونولوژی سلولی و مولکولی ابولعباس (ویرایش ۱۱)</span>"
        "</div>"
    )
    footer_tpl = (
        '<div style="width:100%;font-family:Vazirmatn,Tahoma,sans-serif;font-size:7.5pt;'
        'color:#555555;direction:rtl;padding:4px 20mm 0 20mm;border-top:0.5pt solid #d0d0d0;'
        'display:flex;justify-content:space-between;align-items:center;">'
        '<span>صفحه <span class="pageNumber"></span> از <span class="totalPages"></span></span>'
        '<span dir="ltr">Abbas Cellular &amp; Molecular Immunology 11e</span>'
        "</div>"
    )

    last_error: Exception | None = None
    try:
        try:
            from playwright.sync_api import sync_playwright

            with sync_playwright() as p:
                browser = None
                engine_used = "playwright-chromium"
                try:
                    browser = p.chromium.launch(headless=True)
                except Exception as bundled_err:
                    sys_browser = find_system_browser()
                    if not sys_browser:
                        raise bundled_err
                    engine_used = f"playwright-system ({Path(sys_browser).name})"
                    browser = p.chromium.launch(headless=True, executable_path=sys_browser)

                try:
                    page = browser.new_page()
                    page.goto(tmp_html.resolve().as_uri(), wait_until="networkidle")
                    page.emulate_media(media="print")
                    page.pdf(
                        path=str(out_pdf),
                        format="A4",
                        print_background=True,
                        display_header_footer=not compact_margins,
                        header_template=header_tpl,
                        footer_template=footer_tpl,
                        margin=margins,
                        prefer_css_page_size=False,
                    )
                finally:
                    browser.close()
            optimize_pdf_file(out_pdf)
            return engine_used
        except Exception as exc:
            last_error = exc

        # Fallback: WeasyPrint
        try:
            import weasyprint  # type: ignore

            weasyprint.HTML(filename=str(tmp_html), base_url=str(ROOT)).write_pdf(str(out_pdf))
            optimize_pdf_file(out_pdf)
            return "weasyprint-fallback"
        except Exception as wp_exc:
            raise RuntimeError(
                f"PDF rendering failed.\nPlaywright error: {last_error}\nWeasyPrint fallback error: {wp_exc}"
            ) from wp_exc
    finally:
        if tmp_html.exists():
            tmp_html.unlink()


def load_toc_map() -> dict[int, dict[str, Any]]:
    toc_path = ROOT / "source-book" / "toc.json"
    if not toc_path.exists():
        return {}
    data = json.loads(toc_path.read_text(encoding="utf-8"))
    return {int(c["chapter"]): c for c in data.get("chapters", [])}


def build_chapter(chapter_num: int, only: str | None = None) -> list[Path]:
    code = f"ch{chapter_num:02d}"
    toc_map = load_toc_map()
    toc_entry = toc_map.get(chapter_num)
    ch_dir = ROOT / "content" / "chapters" / code
    out_dir = DIST_DIR / code
    out_dir.mkdir(parents=True, exist_ok=True)

    built: list[Path] = []
    chapter_meta: dict[str, Any] = {}

    full_md_path = ch_dir / "full.md"
    if full_md_path.exists():
        chapter_meta, _ = parse_frontmatter(full_md_path.read_text(encoding="utf-8"))

    layers = [only] if only in ("full", "quick", "exam-sheet") else ([] if only == "qbank" else ["full", "quick", "exam-sheet"])

    with tempfile.TemporaryDirectory(prefix=f"abbas_pdf_img_{code}_") as tmp_img_str:
        tmp_img_dir = Path(tmp_img_str)
        for layer in layers:
            md_path = ch_dir / f"{layer}.md"
            if not md_path.exists():
                print(f"[SKIP] {md_path} does not exist.")
                continue
            html_str, doc_title = render_note_html(
                md_path, chapter_num, layer, toc_entry, img_cache_dir=tmp_img_dir
            )
            out_pdf = out_dir / f"{layer}.pdf"
            engine = html_to_pdf(html_str, out_pdf, doc_title, compact_margins=(layer == "exam-sheet"))
            size_mb = out_pdf.stat().st_size / (1024 * 1024)
            print(f"[OK] {out_pdf.relative_to(ROOT)} ({size_mb:.2f} MB | engine: {engine})")
            built.append(out_pdf)

    if only in (None, "qbank"):
        qbank_path = ROOT / "data" / "qbank" / f"{code}.json"
        if qbank_path.exists():
            html_str, doc_title = render_qbank_html(qbank_path, chapter_num, toc_entry, chapter_meta)
            out_pdf = out_dir / "qbank.pdf"
            engine = html_to_pdf(html_str, out_pdf, doc_title, compact_margins=False)
            size_mb = out_pdf.stat().st_size / (1024 * 1024)
            print(f"[OK] {out_pdf.relative_to(ROOT)} ({size_mb:.2f} MB | engine: {engine})")
            built.append(out_pdf)
        else:
            print(f"[SKIP] {qbank_path} does not exist.")

    return built


def build_combined_pdfs() -> list[Path]:
    """Merge per-chapter PDFs into combined full-book volumes in dist-pdf/combined/."""
    combined_dir = DIST_DIR / "combined"
    combined_dir.mkdir(parents=True, exist_ok=True)
    outputs: list[Path] = []

    for artifact in ("full", "quick", "exam-sheet", "qbank"):
        parts = sorted(DIST_DIR.glob(f"ch*/{artifact}.pdf"))
        if not parts:
            continue
        merged = fitz.open()
        for part in parts:
            src_doc = fitz.open(part)
            merged.insert_pdf(src_doc)
            src_doc.close()
        out_path = combined_dir / f"abbas-{artifact}-all.pdf"
        merged.save(
            str(out_path),
            garbage=4,
            deflate=True,
            clean=True,
            deflate_images=True,
            deflate_fonts=True,
        )
        merged.close()
        print(f"[OK] Combined ({len(parts)} chapters) -> {out_path.relative_to(ROOT)}")
        outputs.append(out_path)
    return outputs


def discover_available_chapters() -> list[int]:
    found: set[int] = set()
    for p in (ROOT / "content" / "chapters").glob("ch*"):
        m = re.match(r"^ch(\d{2})$", p.name)
        if m:
            found.add(int(m.group(1)))
    for p in (ROOT / "data" / "qbank").glob("ch*.json"):
        m = re.match(r"^ch(\d{2})\.json$", p.name)
        if m:
            found.add(int(m.group(1)))
    return sorted(found)


def main() -> int:
    parser = argparse.ArgumentParser(description="Build academic PDFs for Abbas Immunology chapters")
    parser.add_argument("--chapter", type=int, default=None, help="Chapter number to build (e.g., 1)")
    parser.add_argument("--all", action="store_true", help="Build all processed chapters")
    parser.add_argument(
        "--only",
        choices=["full", "quick", "exam-sheet", "qbank"],
        default=None,
        help="Build only one output type",
    )
    parser.add_argument("--combined", action="store_true", help="Also build merged book-wide PDFs")
    parser.add_argument("--smoke-test", action="store_true", help="Run a quick PDF engine self-test")
    args = parser.parse_args()

    if args.smoke_test:
        test_pdf = DIST_DIR / "_engine-smoke-test.pdf"
        sample_html = (
            '<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="utf-8">'
            f"<style>{build_font_faces_css()} body{{font-family:Vazirmatn,sans-serif;background:#fff;color:#000;}}</style>"
            "</head><body><h1>تست موتور تولید PDF ایمونولوژی ابولعباس</h1>"
            '<p>متن فارسی و <span dir="ltr">MHC Class II / Costimulation</span> با موفقیت رندر شد.</p></body></html>'
        )
        engine = html_to_pdf(sample_html, test_pdf, "تست موتور PDF")
        size = test_pdf.stat().st_size if test_pdf.exists() else 0
        if test_pdf.exists():
            test_pdf.unlink()
        print(f"[OK] PDF engine smoke-test passed! Engine: {engine} | Generated {size} bytes.")
        return 0

    if not args.chapter and not args.all and not args.combined:
        parser.print_help()
        return 1

    chapters = [args.chapter] if args.chapter else (discover_available_chapters() if args.all else [])
    for ch in chapters:
        build_chapter(ch, only=args.only)

    if args.combined:
        build_combined_pdfs()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
