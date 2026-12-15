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
import html
import json
import os
import re
import sys
from datetime import date
from pathlib import Path
from typing import Any

import pymupdf as fitz  # PyMuPDF (used for combining PDFs cleanly)
import yaml
from bs4 import BeautifulSoup
from markdown_it import MarkdownIt


ROOT = Path(__file__).resolve().parent.parent
TEMPLATES_DIR = ROOT / "templates"
FONTS_DIR = ROOT / "assets" / "fonts"
DIST_DIR = ROOT / "dist-pdf"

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


LTR_IMMUNO_TERM_RE = re.compile(
    r"(?<![A-Za-z0-9_αβγδεκμλζ])("
    # 1) Scientific notation: 5 × 10^11 or 10^11/day
    r"(?:\d+(?:\.\d+)?\s*[×x]\s*)?10\^\d+(?:/[A-Za-z]+)?"
    # 2) Balanced internal paren formulas like V(D)J or F(ab')2
    r"|[A-Za-zαβγδεκμλζ]+\([A-Za-z0-9']+\)[A-Za-z0-9αβγδεκμλζ+\-\u2212]*"
    # 3) Compound terms connected by -, −, –, +, /, : (never swallowing outer parens)
    r"|[A-Za-z][A-Za-z0-9αβγδεκμλζ]*(?:[\-\u2212\u2013+/:][A-Za-z0-9αβγδεκμλζ]+)+(?:[+\-\u2212]/[+\-\u2212]|[+\u2212]+|-(?![A-Za-z0-9_\u0600-\u06FF]))*"
    # 4) Alphanumeric markers/cytokines with digits: CD4+, CD11b+, CCR7−/−, LTα1β2, cDC1
    r"|[A-Za-zαβγδεκμλζ]{1,8}\d+[A-Za-z0-9αβγδεκμλζ]*(?:[+\-\u2212]/[+\-\u2212]|[+\u2212]+|-(?![A-Za-z0-9_\u0600-\u06FF]))*"
    # 5) Single English/Greek token with trailing sign: FcεRI+, Podoplanin+, Lin−
    r"|[A-Za-z][A-Za-z0-9αβγδεκμλζ]*(?:[+\-\u2212]/[+\-\u2212]|[+\u2212]+|-(?![A-Za-z0-9_\u0600-\u06FF]))"
    r")(?![A-Za-z0-9_αβγδεκμλζ])"
)

INLINE_BACKTICK_RE = re.compile(r"`([^`]+)`")


def _wrap_ltr_tokens_unescaped(raw_text: str) -> str:
    """Safely isolate LTR immunology tokens on UNESCAPED text (prevents double-escaping &#x27;)."""
    parts: list[str] = []
    last = 0
    for m in LTR_IMMUNO_TERM_RE.finditer(raw_text):
        if m.start() > last:
            parts.append(html.escape(raw_text[last : m.start()], quote=False))
        tok = html.escape(m.group(1), quote=False)
        tok = re.sub(r"10\^(\d+)", r"10<sup>\1</sup>", tok)
        parts.append(f'<span class="ltr-term" dir="ltr">{tok}</span>')
        last = m.end()
    if last < len(raw_text):
        parts.append(html.escape(raw_text[last:], quote=False))
    return "".join(parts)


def isolate_ltr_in_plain_text(text: str, preserve_newlines: bool = False) -> str:
    """Escape plain text, convert inline `...` code spans to LTR spans, and isolate technical tokens."""
    parts: list[str] = []
    last = 0
    for m in INLINE_BACKTICK_RE.finditer(text):
        before = text[last : m.start()]
        if before:
            parts.append(_wrap_ltr_tokens_unescaped(before))
        inner = html.escape(m.group(1), quote=False)
        inner = re.sub(r"10\^(\d+)", r"10<sup>\1</sup>", inner)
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
    """Safely isolate bare English terms with numbers/symbols inside HTML text nodes (skipping code/svg/ltr)."""
    from bs4 import NavigableString

    skip_tags = {"script", "style", "code", "pre", "svg"}
    for text_node in list(soup.find_all(string=True)):
        if not isinstance(text_node, NavigableString) or not str(text_node).strip():
            continue
        # Skip if already inside code/pre/svg or explicit dir="ltr"
        ancestor_skip = False
        for parent in text_node.parents:
            if parent.name in skip_tags or parent.get("dir") == "ltr":
                ancestor_skip = True
                break
        if ancestor_skip:
            continue
        raw = str(text_node)
        if not LTR_IMMUNO_TERM_RE.search(raw):
            continue
        replaced = _wrap_ltr_tokens_unescaped(raw)
        frag = BeautifulSoup(replaced, "html.parser")
        text_node.replace_with(frag)


def postprocess_html(raw_html: str) -> str:
    """
    Upgrade standalone <img> paragraphs into academic <figure> elements,
    inline referenced SVG files for sharp vector printing, isolate LTR symbols,
    and highlight any optional OCR flags.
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

        img["src"] = resolve_asset_uri(src)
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
    # Style [نیاز به بررسی دست‌خط] tags clearly in monochrome (for optional inbox handwritten notes)
    rendered = rendered.replace(
        "[نیاز به بررسی دست‌خط]",
        '<span class="ocr-flag">[نیاز به بررسی دست‌خط]</span>',
    )
    return rendered


def render_note_html(md_path: Path, chapter_num: int, layer: str, toc_entry: dict[str, Any] | None) -> tuple[str, str]:
    raw_md = md_path.read_text(encoding="utf-8")
    meta, body_md = parse_frontmatter(raw_md)
    md_renderer = create_markdown_renderer()

    processed_md, case_answers = preprocess_custom_blocks(body_md, md_renderer)
    content_html = postprocess_html(md_renderer.render(processed_md))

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
        case_answers_html = (
            '<section class="case-answers-section">\n'
            '  <h1>پاسخنامه تشریحی کیس‌های بالینی و پرسش‌های تحلیلی فصل</h1>\n'
            + "\n".join(items)
            + "\n</section>"
        )

    title_en = str(meta.get("title_en") or (toc_entry.get("title_en") if toc_entry else f"Chapter {chapter_num}"))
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
            return engine_used
        except Exception as exc:
            last_error = exc

        # Fallback: WeasyPrint
        try:
            import weasyprint  # type: ignore

            weasyprint.HTML(filename=str(tmp_html), base_url=str(ROOT)).write_pdf(str(out_pdf))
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

    for layer in layers:
        md_path = ch_dir / f"{layer}.md"
        if not md_path.exists():
            print(f"[SKIP] {md_path} does not exist.")
            continue
        html_str, doc_title = render_note_html(md_path, chapter_num, layer, toc_entry)
        out_pdf = out_dir / f"{layer}.pdf"
        engine = html_to_pdf(html_str, out_pdf, doc_title, compact_margins=(layer == "exam-sheet"))
        print(f"[OK] {out_pdf.relative_to(ROOT)} (engine: {engine})")
        built.append(out_pdf)

    if only in (None, "qbank"):
        qbank_path = ROOT / "data" / "qbank" / f"{code}.json"
        if qbank_path.exists():
            html_str, doc_title = render_qbank_html(qbank_path, chapter_num, toc_entry, chapter_meta)
            out_pdf = out_dir / "qbank.pdf"
            engine = html_to_pdf(html_str, out_pdf, doc_title, compact_margins=False)
            print(f"[OK] {out_pdf.relative_to(ROOT)} (engine: {engine})")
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
        merged.save(out_path)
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
