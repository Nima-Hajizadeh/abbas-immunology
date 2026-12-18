#!/usr/bin/env python3
"""
Unified Single-Source-of-Truth Build Pipeline for Handwritten Immunology Notes.

Reads:
  - project_state/style_config.json
  - project_state/page_map.json
  - source_pages/p*.md (sorted numerically by handwritten page number)
  - assets/diagrams/*.pdf (for LaTeX) & *.png (300 DPI for Word)

Generates synchronously:
  1. Modular LaTeX source: build/latex/immunology_notes.tex + build/latex/sections/*.tex
  2. Print & Digital PDF:  build/pdf/immunology_notes.pdf (via 2-pass XeLaTeX)
  3. Native RTL Word Doc:  build/word/immunology_notes.docx (via python-docx + exact RTL XML)
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from docx import Document
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Cm, Pt, RGBColor

sys.path.insert(0, str(Path(__file__).resolve().parent))
from web_builder import build_web

ROOT = Path("/Users/nimadexrog/abbas-immunology")
STATE_DIR = ROOT / "project_state"
SOURCE_DIR = ROOT / "source_pages"
DIAG_DIR = ROOT / "assets" / "diagrams"
FONTS_DIR = ROOT / "assets" / "fonts"
BUILD_LATEX = ROOT / "build" / "latex"
BUILD_SECTIONS = BUILD_LATEX / "sections"
BUILD_PDF = ROOT / "build" / "pdf"
BUILD_WORD = ROOT / "build" / "word"


# =============================================================================
# 1. DATA MODEL (SHARED AST)
# =============================================================================

@dataclass
class InlineSpan:
    text: str
    bold: bool = False
    italic: bool = False
    color: str | None = None  # 'm' (magenta), 'o' (orange), 'g' (teal), None
    is_ltr: bool = False


@dataclass
class Block:
    kind: str  # h1, h2, h3, hr, p, ul, ol, math, figure, box, page_marker
    data: Any = None
    page: int = 0


@dataclass
class PageDoc:
    page: int
    meta: dict[str, Any]
    blocks: list[Block] = field(default_factory=list)


# =============================================================================
# 2. INLINE & BLOCK PARSER (SINGLE SOURCE OF TRUTH)
# =============================================================================

def parse_frontmatter(text: str) -> tuple[dict[str, Any], str]:
    meta: dict[str, Any] = {}
    if not text.startswith("---"):
        return meta, text
    parts = text.split("---", 2)
    if len(parts) < 3:
        return meta, text
    fm_lines = parts[1].strip().splitlines()
    body = parts[2].lstrip("\n")
    cur_list_key: str | None = None
    for line in fm_lines:
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        if s.startswith("- ") and cur_list_key:
            meta.setdefault(cur_list_key, []).append(s[2:].strip().strip('"'))
            continue
        cur_list_key = None
        if ":" in s:
            k, v = s.split(":", 1)
            k = k.strip()
            v = v.strip()
            if v == "":
                meta[k] = []
                cur_list_key = k
            elif v == "[]":
                meta[k] = []
            elif v.lower() == "true":
                meta[k] = True
            elif v.lower() == "false":
                meta[k] = False
            elif v.isdigit():
                meta[k] = int(v)
            else:
                meta[k] = v.strip('"').strip("'")
    return meta, body


def parse_inlines(
    text: str,
    bold: bool = False,
    italic: bool = False,
    color: str | None = None,
    is_ltr: bool = False,
) -> list[InlineSpan]:
    """Recursive inline parser supporting {m:...}, {o:...}, {g:...}, **...**, *...*, `...`."""
    spans: list[InlineSpan] = []
    buf: list[str] = []
    i = 0
    n = len(text)

    def flush():
        if buf:
            spans.append(InlineSpan("".join(buf), bold=bold, italic=italic, color=color, is_ltr=is_ltr))
            buf.clear()

    while i < n:
        # Color tag: {m:...}, {o:...}, {g:...}
        if text[i] == "{" and i + 2 < n and text[i + 1] in ("m", "o", "g") and text[i + 2] == ":":
            tag_color = text[i + 1]
            depth = 1
            j = i + 3
            while j < n and depth > 0:
                if text[j] == "{":
                    depth += 1
                elif text[j] == "}":
                    depth -= 1
                j += 1
            if depth == 0:
                flush()
                inner = text[i + 3 : j - 1]
                spans.extend(parse_inlines(inner, bold=bold, italic=italic, color=tag_color, is_ltr=is_ltr))
                i = j
                continue

        # Inline LTR code/term: `...`
        if text[i] == "`":
            j = text.find("`", i + 1)
            if j != -1:
                flush()
                inner = text[i + 1 : j]
                spans.append(InlineSpan(inner, bold=bold, italic=italic, color=color, is_ltr=True))
                i = j + 1
                continue

        # Bold: **...**
        if text[i : i + 2] == "**":
            j = text.find("**", i + 2)
            if j != -1:
                flush()
                inner = text[i + 2 : j]
                spans.extend(parse_inlines(inner, bold=True, italic=italic, color=color, is_ltr=is_ltr))
                i = j + 2
                continue

        # Italic: *...* (not ** and not space after opening *)
        if text[i] == "*" and (i + 1 < n and text[i + 1] not in ("*", " ")):
            j = text.find("*", i + 1)
            if j != -1 and j > i + 1:
                flush()
                inner = text[i + 1 : j]
                spans.extend(parse_inlines(inner, bold=bold, italic=True, color=color, is_ltr=is_ltr))
                i = j + 1
                continue

        buf.append(text[i])
        i += 1

    flush()
    return spans


def parse_markdown_table(lines: list[str]) -> tuple[list[list[InlineSpan]], list[list[list[InlineSpan]]]]:
    rows = []
    for ln in lines:
        s = ln.strip()
        if not s.startswith("|"):
            continue
        cells = [c.strip() for c in s.strip("|").split("|")]
        rows.append(cells)
    if len(rows) < 2:
        return [], []
    header = [parse_inlines(c, bold=True) for c in rows[0]]
    body_rows = []
    for r in rows[2:]:
        # pad or trim to match header count
        padded = r + [""] * (len(header) - len(r))
        body_rows.append([parse_inlines(c) for c in padded[: len(header)]])
    return header, body_rows


def parse_blocks(body: str, page_num: int) -> list[Block]:
    lines = body.splitlines()
    blocks: list[Block] = []
    i = 0
    n = len(lines)

    while i < n:
        line = lines[i]
        stripped = line.strip()

        if not stripped:
            i += 1
            continue

        # Horizontal divider
        if stripped == "---":
            blocks.append(Block("hr", None, page_num))
            i += 1
            continue

        # Display math $$ ... $$
        if stripped == "$$":
            math_lines = []
            i += 1
            while i < n and lines[i].strip() != "$$":
                math_lines.append(lines[i])
                i += 1
            i += 1  # consume closing $$
            blocks.append(Block("math", "\n".join(math_lines).strip(), page_num))
            continue

        # Custom Box: :::type [Title] ... :::
        m_box = re.match(r"^:::(\w+)\s*\[(.+?)\]\s*$", stripped)
        if m_box:
            box_type = m_box.group(1)
            box_title = m_box.group(2)
            inner_lines = []
            i += 1
            while i < n and lines[i].strip() != ":::":
                inner_lines.append(lines[i])
                i += 1
            i += 1  # consume :::
            # Check if table inside box
            has_table = any(l.strip().startswith("|") for l in inner_lines)
            if has_table:
                tbl_lines = [l for l in inner_lines if l.strip().startswith("|")]
                header, rows = parse_markdown_table(tbl_lines)
                blocks.append(
                    Block(
                        "box",
                        {
                            "box_type": box_type,
                            "title": parse_inlines(box_title, bold=True),
                            "title_plain": box_title,
                            "is_table": True,
                            "header": header,
                            "rows": rows,
                        },
                        page_num,
                    )
                )
            else:
                inner_blocks = parse_blocks("\n".join(inner_lines), page_num)
                blocks.append(
                    Block(
                        "box",
                        {
                            "box_type": box_type,
                            "title": parse_inlines(box_title, bold=True),
                            "title_plain": box_title,
                            "is_table": False,
                            "blocks": inner_blocks,
                        },
                        page_num,
                    )
                )
            continue

        # Headings
        if stripped.startswith("# "):
            raw = stripped[2:].strip()
            blocks.append(Block("h1", {"spans": parse_inlines(raw, bold=True), "plain": strip_markup(raw)}, page_num))
            i += 1
            continue
        if stripped.startswith("## "):
            raw = stripped[3:].strip()
            blocks.append(Block("h2", {"spans": parse_inlines(raw, bold=True), "plain": strip_markup(raw)}, page_num))
            i += 1
            continue
        if stripped.startswith("### "):
            raw = stripped[4:].strip()
            blocks.append(Block("h3", {"spans": parse_inlines(raw, bold=True), "plain": strip_markup(raw)}, page_num))
            i += 1
            continue

        # Figure: ![caption](path)
        m_fig = re.match(r"^!\[(.*?)\]\((.*?)\)\s*$", stripped)
        if m_fig:
            cap, path = m_fig.group(1), m_fig.group(2)
            blocks.append(Block("figure", {"caption": parse_inlines(cap), "caption_plain": cap, "path": path}, page_num))
            i += 1
            continue

        # Ordered list: 1. item
        if re.match(r"^\d+\.\s+", stripped):
            items: list[dict[str, Any]] = []
            while i < n:
                s = lines[i].strip()
                m_ol = re.match(r"^(\d+)\.\s+(.*)$", s)
                if m_ol:
                    items.append({"num": int(m_ol.group(1)), "spans": parse_inlines(m_ol.group(2)), "subitems": []})
                    i += 1
                elif lines[i].startswith("  - ") and items:
                    items[-1]["subitems"].append(parse_inlines(lines[i].strip()[2:].strip()))
                    i += 1
                else:
                    break
            blocks.append(Block("ol", items, page_num))
            continue

        # Unordered list: - item (with optional 2-space nested - subitem)
        if stripped.startswith("- "):
            items = []
            while i < n:
                ln = lines[i]
                if ln.startswith("- "):
                    items.append({"spans": parse_inlines(ln[2:].strip()), "subitems": []})
                    i += 1
                elif re.match(r"^\s{2,}-\s+", ln) and items:
                    sub = re.sub(r"^\s+-\s+", "", ln).strip()
                    items[-1]["subitems"].append(parse_inlines(sub))
                    i += 1
                else:
                    break
            blocks.append(Block("ul", items, page_num))
            continue

        # Regular paragraph
        para_lines = [stripped]
        i += 1
        while i < n:
            nxt = lines[i].strip()
            if (
                not nxt
                or nxt.startswith("#")
                or nxt.startswith("- ")
                or nxt.startswith(":::")
                or nxt.startswith("![")
                or nxt == "---"
                or nxt == "$$"
                or re.match(r"^\d+\.\s+", nxt)
            ):
                break
            para_lines.append(nxt)
            i += 1
        blocks.append(Block("p", parse_inlines(" ".join(para_lines)), page_num))

    return blocks


def strip_markup(text: str) -> str:
    s = re.sub(r"\{[mog]:([^}]*)\}", r"\1", text)
    s = s.replace("**", "").replace("*", "").replace("`", "")
    return s.strip()


def load_all_pages(page_map: dict[str, Any]) -> list[PageDoc]:
    pages_by_num: dict[int, PageDoc] = {}
    for md_path in sorted(SOURCE_DIR.glob("p*.md")):
        raw = md_path.read_text(encoding="utf-8")
        meta, body = parse_frontmatter(raw)
        pnum = int(meta.get("page", re.sub(r"\D", "", md_path.stem) or "0"))
        blocks = parse_blocks(body, pnum)
        pages_by_num[pnum] = PageDoc(page=pnum, meta=meta, blocks=blocks)

    if not pages_by_num:
        return []

    max_p = max(max(pages_by_num.keys()), int(page_map.get("total_pages_expected", 0)))
    ordered: list[PageDoc] = []
    for p in range(1, max_p + 1):
        if p in pages_by_num:
            ordered.append(pages_by_num[p])
        else:
            # Automatic Gap Detection placeholder
            placeholder = Block(
                "box",
                {
                    "box_type": "missing",
                    "title": parse_inlines(f"جای خالی — صفحه {p} دست‌نویس", bold=True),
                    "title_plain": f"جای خالی — صفحه {p} دست‌نویس",
                    "is_table": False,
                    "blocks": [
                        Block(
                            "p",
                            parse_inlines(f"[جای خالی: صفحه {p} دست‌نویس هنوز ارسال نشده است]"),
                            p,
                        )
                    ],
                },
                p,
            )
            ordered.append(PageDoc(page=p, meta={"page": p, "status": "missing"}, blocks=[placeholder]))
    return ordered


def stitch_pages(pages: list[PageDoc]) -> list[Block]:
    """
    Combine ordered pages into one unified block stream, stitching cross-page
    continuations seamlessly (e.g., merging continuing bullet lists across page breaks)
    while injecting non-intrusive handwritten page markers.
    """
    stream: list[Block] = []
    for idx, pdoc in enumerate(pages):
        cont_from_prev = bool(pdoc.meta.get("continues_from_prev", False))
        pblocks = list(pdoc.blocks)

        # If this page continues directly from the previous page and both end/start with a ul list,
        # merge the lists seamlessly so there's zero artificial break!
        if cont_from_prev and stream and pblocks:
            if stream[-1].kind == "ul" and pblocks[0].kind == "ul":
                # Keep marker as a comment-only metadata item in LaTeX via special sub-marker or right after
                stream.append(Block("page_marker", {"page": pdoc.page, "inline_stitch": True}, pdoc.page))
                # Actually stitch items directly into previous ul so LaTeX/Word don't split the list!
                stream.pop()  # remove marker from between list items
                stream[-1].data.extend(pblocks[0].data)
                pblocks = pblocks[1:]
                # Still emit page marker right after the stitched list
                stream.append(Block("page_marker", {"page": pdoc.page, "stitched": True}, pdoc.page))
                stream.extend(pblocks)
                continue

        stream.append(Block("page_marker", {"page": pdoc.page, "stitched": False}, pdoc.page))
        stream.extend(pblocks)
    return stream


# =============================================================================
# 3. LATEX GENERATOR (XeLaTeX + xepersian)
# =============================================================================

LATEX_SPECIAL = {
    "\\": r"\textbackslash{}",
    "&": r"\&",
    "%": r"\%",
    "$": r"\$",
    "#": r"\#",
    "_": r"\_",
    "{": r"\{",
    "}": r"\}",
    "~": r"\textasciitilde{}",
    "^": r"\textasciicircum{}",
}

UNICODE_TO_LATEX = {
    "⁺": r"\textsuperscript{+}",
    "⁻": r"\textsuperscript{-}",
    "₀": r"\textsubscript{0}",
    "α": r"\ensuremath{\alpha}",
    "β": r"\ensuremath{\beta}",
    "γ": r"\ensuremath{\gamma}",
    "δ": r"\ensuremath{\delta}",
    "ε": r"\ensuremath{\varepsilon}",
    "μ": r"\ensuremath{\mu}",
    "←": r"\textcolor{AccentMagenta}{\ensuremath{\leftarrow}}",
    "⇐": r"\textcolor{AccentMagenta}{\ensuremath{\Leftarrow}}",
    "→": r"\textcolor{AccentMagenta}{\ensuremath{\rightarrow}}",
    "⇒": r"\textcolor{AccentMagenta}{\ensuremath{\Rightarrow}}",
    "↓": r"\textcolor{AccentOrange}{\ensuremath{\downarrow}}",
    "↑": r"\textcolor{AccentOrange}{\ensuremath{\uparrow}}",
    "⊣": r"\textcolor{AccentMagenta}{\ensuremath{\dashv}}",
    "★": r"\textcolor{AccentOrange}{\ensuremath{\star}}",
    "–": "--",
    "—": "---",
    "٬": ",",
}


def escape_latex(text: str) -> str:
    out: list[str] = []
    for ch in text:
        if ch in LATEX_SPECIAL:
            out.append(LATEX_SPECIAL[ch])
        elif ch in UNICODE_TO_LATEX:
            out.append(UNICODE_TO_LATEX[ch])
        else:
            out.append(ch)
    return "".join(out)


COLOR_MAP_TEX = {
    "m": "AccentMagenta",
    "o": "AccentOrange",
    "g": "AccentTeal",
}


def render_inlines_latex(spans: list[InlineSpan], in_heading: bool = False, force_color: str | None = None, force_bold: bool = False) -> str:
    parts: list[str] = []
    for sp in spans:
        txt = escape_latex(sp.text)
        if not txt:
            continue
        cname = force_color or (COLOR_MAP_TEX.get(sp.color) if sp.color else None)
        if (sp.bold or force_bold) and not in_heading:
            txt = rf"\textbf{{{txt}}}"
        elif force_bold:
            txt = rf"\textbf{{{txt}}}"
        if sp.italic:
            txt = rf"\textit{{{txt}}}"
        if cname:
            txt = rf"\textcolor{{{cname}}}{{{txt}}}"
        if sp.is_ltr:
            if len(sp.text) <= 18 and " " not in sp.text:
                txt = rf"\lr{{\mbox{{{txt}}}}}"
            else:
                txt = rf"\lr{{{txt}}}"
        parts.append(txt)
    return "".join(parts)


def render_blocks_latex(blocks: list[Block], fig_counter: list[int], inside_box: bool = False) -> str:
    out: list[str] = []
    for blk in blocks:
        k = blk.kind
        d = blk.data

        if k == "page_marker":
            pnum = d["page"]
            out.append(f"% === Handwritten Page: {pnum} ===")
            if not inside_box and not d.get("stitched"):
                out.append(rf"\hwpage{{{pnum}}}")
            continue

        if k == "h1":
            rendered = render_inlines_latex(d["spans"], in_heading=True)
            plain = escape_latex(d["plain"])
            out.append(rf"\section{{\texorpdfstring{{{rendered}}}{{{plain}}}}}")
            continue

        if k == "h2":
            rendered = render_inlines_latex(d["spans"], in_heading=True)
            plain = escape_latex(d["plain"])
            out.append(rf"\subsection{{\texorpdfstring{{{rendered}}}{{{plain}}}}}")
            continue

        if k == "h3":
            rendered = render_inlines_latex(d["spans"], in_heading=True)
            plain = escape_latex(d["plain"])
            out.append(rf"\subsubsection{{\texorpdfstring{{{rendered}}}{{{plain}}}}}")
            continue

        if k == "hr":
            out.append(r"\vspace{4pt}\noindent{\color{AccentTeal}\rule{\linewidth}{0.9pt}}\vspace{6pt}")
            continue

        if k == "p":
            out.append(render_inlines_latex(d) + "\n")
            continue

        if k == "math":
            out.append(r"\begin{latin}" + "\n" + r"\[" + "\n" + d + "\n" + r"\]" + "\n" + r"\end{latin}")
            continue

        if k == "ul":
            lines = [r"\begin{itemize}[leftmargin=*, rightmargin=0pt, itemsep=3pt, topsep=3pt, label={\color{AccentMagenta}\textbullet}]"]
            for it in d:
                lines.append(r"  \item " + render_inlines_latex(it["spans"]))
                if it["subitems"]:
                    lines.append(r"  \begin{itemize}[leftmargin=*, itemsep=2pt, topsep=2pt, label={\color{AccentOrange}--}]")
                    for sub in it["subitems"]:
                        lines.append(r"    \item " + render_inlines_latex(sub))
                    lines.append(r"  \end{itemize}")
            lines.append(r"\end{itemize}")
            out.append("\n".join(lines))
            continue

        if k == "ol":
            lines = [r"\begin{enumerate}[leftmargin=*, itemsep=3pt, topsep=3pt, label={\color{AccentMagenta}\textbf{\arabic*-}}]"]
            for it in d:
                lines.append(r"  \item " + render_inlines_latex(it["spans"]))
                if it["subitems"]:
                    lines.append(r"  \begin{itemize}[leftmargin=*, itemsep=2pt, topsep=2pt, label={\color{AccentOrange}--}]")
                    for sub in it["subitems"]:
                        lines.append(r"    \item " + render_inlines_latex(sub))
                    lines.append(r"  \end{itemize}")
            lines.append(r"\end{enumerate}")
            out.append("\n".join(lines))
            continue

        if k == "figure":
            fig_counter[0] += 1
            fnum = fig_counter[0]
            rel_base = d["path"]
            pdf_asset = (ROOT / f"{rel_base}.pdf").resolve()
            cap = render_inlines_latex(d["caption"])
            out.append(
                "\n".join(
                    [
                        r"\begin{center}",
                        r"\vspace{4pt}",
                        rf"\includegraphics[width=0.92\linewidth, keepaspectratio]{{{pdf_asset.as_posix()}}}",
                        r"\par\vspace{3pt}",
                        rf"{{\small\color{{MutedText}}\textbf{{شکل {fnum}:}} {cap}}}",
                        r"\vspace{6pt}",
                        r"\end{center}",
                    ]
                )
            )
            continue

        if k == "box":
            btype = d["box_type"]
            title_tex = render_inlines_latex(d["title"], in_heading=True)
            env = f"{btype}box"
            if d["is_table"]:
                header = d["header"]
                rows = d["rows"]
                ncols = len(header)
                col_spec = " ".join([r">{\raggedleft\arraybackslash}X" for _ in range(ncols)])
                tlines = [
                    rf"\begin{{{env}}}{{{title_tex}}}",
                    r"\vspace{2pt}",
                    r"\renewcommand{\arraystretch}{1.35}",
                    rf"\begin{{tabularx}}{{\linewidth}}{{{col_spec}}}",
                    r"\toprule",
                    r"\rowcolor{HeadingMain}"
                    + " & ".join([render_inlines_latex(h, in_heading=True, force_color="white", force_bold=True) for h in header])
                    + r" \\",
                    r"\midrule",
                ]
                for ridx, row in enumerate(rows):
                    prefix = r"\rowcolor{TableRowAlt}" if ridx % 2 == 1 else ""
                    tlines.append(prefix + " & ".join([render_inlines_latex(c) for c in row]) + r" \\")
                tlines.extend([r"\bottomrule", r"\end{tabularx}", rf"\end{{{env}}}"])
                out.append("\n".join(tlines))
            else:
                inner_tex = render_blocks_latex(d["blocks"], fig_counter, inside_box=True)
                out.append(rf"\begin{{{env}}}{{{title_tex}}}" + "\n" + inner_tex + "\n" + rf"\end{{{env}}}")
            continue

    return "\n\n".join(out)


def build_latex_and_pdf(stream: list[Block], style: dict[str, Any], page_map: dict[str, Any]) -> tuple[Path, Path]:
    BUILD_LATEX.mkdir(parents=True, exist_ok=True)
    BUILD_SECTIONS.mkdir(parents=True, exist_ok=True)
    BUILD_PDF.mkdir(parents=True, exist_ok=True)

    pal = style["palette"]
    boxes = style["boxes"]
    lay = style["layout"]

    def hx(val: str) -> str:
        return val.lstrip("#").upper()

    # Split stream into modular section files by h1
    sections: list[tuple[str, list[Block]]] = []
    cur_title = "مقدمه"
    cur_blocks: list[Block] = []
    for blk in stream:
        if blk.kind == "h1" and cur_blocks:
            sections.append((cur_title, cur_blocks))
            cur_title = blk.data["plain"]
            cur_blocks = [blk]
        else:
            if blk.kind == "h1":
                cur_title = blk.data["plain"]
            cur_blocks.append(blk)
    if cur_blocks:
        sections.append((cur_title, cur_blocks))

    fig_counter = [0]
    section_inputs: list[str] = []
    for idx, (stitle, sblocks) in enumerate(sections, 1):
        sec_file = BUILD_SECTIONS / f"sec_{idx:02d}.tex"
        sec_tex = f"% Modular Section {idx:02d}: {stitle}\n\n" + render_blocks_latex(sblocks, fig_counter) + "\n"
        sec_file.write_text(sec_tex, encoding="utf-8")
        section_inputs.append(rf"\input{{sections/sec_{idx:02d}.tex}}")

    pages_done = sorted(int(k) for k, v in page_map.get("pages", {}).items() if v.get("status") == "processed")
    page_range_str = f"صفحات {min(pages_done)} تا {max(pages_done)}" if pages_done else "—"

    # Define tcolorbox environments cleanly with RTL east (right) colored border
    # Keep comparisonbox unbreakable so table titles never detach from their compact tables
    box_defs = []
    for bkey, bcfg in boxes.items():
        b_border = hx(bcfg["border"])
        b_bg = hx(bcfg["bg"])
        b_title = hx(bcfg["title_color"])
        brk = "" if bkey == "comparison" else ", breakable"
        box_defs.append(
            f"""\\definecolor{{Box{bkey.capitalize()}Border}}{{HTML}}{{{b_border}}}
\\definecolor{{Box{bkey.capitalize()}Bg}}{{HTML}}{{{b_bg}}}
\\definecolor{{Box{bkey.capitalize()}Title}}{{HTML}}{{{b_title}}}
\\newtcolorbox{{{bkey}box}}[1]{{
  enhanced{brk},
  colback=Box{bkey.capitalize()}Bg,
  colframe=BorderLight,
  boxrule=0.4pt,
  borderline east={{3pt}}{{0pt}}{{Box{bkey.capitalize()}Border}},
  arc=3pt,
  left=10pt, right=12pt, top=6pt, bottom=6pt,
  before skip=8pt, after skip=8pt,
  title={{#1}},
  coltitle=Box{bkey.capitalize()}Title,
  colbacktitle=Box{bkey.capitalize()}Bg,
  fonttitle=\\bfseries\\small,
  attach title to upper={{\\par\\vspace{{3pt}}}},
}}"""
        )

    master_tex = f"""% !TEX TS-program = xelatex
% Master LaTeX Source — Generated automatically from source_pages/ by scripts/build_all.py
\\documentclass[11pt,a4paper]{{article}}

\\usepackage[
  top={lay['margin_top_mm']}mm,
  bottom={lay['margin_bottom_mm']}mm,
  left={lay['margin_left_mm']}mm,
  right={lay['margin_right_mm']}mm,
  headheight=16pt
]{{geometry}}

\\usepackage{{amsmath,amssymb}}
\\usepackage{{graphicx}}
\\usepackage[table]{{xcolor}}
\\usepackage{{booktabs}}
\\usepackage{{tabularx}}
\\usepackage{{array}}
\\usepackage{{enumitem}}
\\usepackage{{fancyhdr}}
\\usepackage{{titlesec}}
\\usepackage[most]{{tcolorbox}}
\\usepackage[colorlinks=true, linkcolor=HeadingMain, urlcolor=AccentTeal, pdfborder={{0 0 0}}]{{hyperref}}

% === Notebook Color Palette (synced with project_state/style_config.json) ===
\\definecolor{{HeadingMain}}{{HTML}}{{{hx(pal['heading_main']['hex'])}}}
\\definecolor{{BodyText}}{{HTML}}{{{hx(pal['body_text']['hex'])}}}
\\definecolor{{AccentMagenta}}{{HTML}}{{{hx(pal['accent_magenta']['hex'])}}}
\\definecolor{{AccentOrange}}{{HTML}}{{{hx(pal['accent_orange']['hex'])}}}
\\definecolor{{AccentTeal}}{{HTML}}{{{hx(pal['accent_teal']['hex'])}}}
\\definecolor{{MutedText}}{{HTML}}{{{hx(pal['muted_text']['hex'])}}}
\\definecolor{{BorderLight}}{{HTML}}{{{hx(pal['border_light']['hex'])}}}
\\definecolor{{TableRowAlt}}{{HTML}}{{{hx(boxes['comparison']['row_alt_bg'])}}}

% === Custom Permitted Boxes ===
{chr(10).join(box_defs)}

% === Section Styling ===
\\titleformat{{\\section}}
  {{\\Large\\bfseries\\color{{HeadingMain}}}}
  {{\\color{{AccentMagenta}}\\thesection.}}
  {{0.6em}}
  {{}}
  [\\vspace{{2pt}}{{\\color{{BorderLight}}\\titlerule[0.8pt]}}]

\\titleformat{{\\subsection}}
  {{\\large\\bfseries\\color{{HeadingMain}}}}
  {{\\color{{AccentMagenta}}\\thesubsection}}
  {{0.5em}}
  {{}}

\\titleformat{{\\subsubsection}}
  {{\\normalsize\\bfseries\\color{{AccentMagenta}}}}
  {{}}
  {{0pt}}
  {{}}

\\titlespacing*{{\\section}}{{0pt}}{{14pt}}{{6pt}}
\\titlespacing*{{\\subsection}}{{0pt}}{{10pt}}{{4pt}}
\\titlespacing*{{\\subsubsection}}{{0pt}}{{7pt}}{{3pt}}

% === Header & Footer ===
\\pagestyle{{fancy}}
\\fancyhf{{}}
\\fancyhead[R]{{\\footnotesize\\color{{MutedText}}{style['project_title_fa']}}}
\\fancyhead[L]{{\\footnotesize\\color{{MutedText}}\\nouppercase{{\\leftmark}}}}
\\fancyfoot[C]{{\\footnotesize\\color{{MutedText}}صفحه \\thepage}}
\\renewcommand{{\\headrulewidth}}{{0.4pt}}
\\renewcommand{{\\headrule}}{{\\hbox to\\headwidth{{\\color{{BorderLight}}\\leaders\\hrule height \\headrulewidth\\hfill}}}}

% Subtle handwritten page tracker (non-intrusive right-aligned pill)
\\newcommand{{\\hwpage}}[1]{{\\par\\vspace{{-2pt}}\\hfill{{\\scriptsize\\color{{MutedText}}[صفحه دست‌نویس #1]}}\\par\\vspace{{-2pt}}}}

% === XePersian MUST be loaded last ===
\\usepackage{{xepersian}}
\\settextfont[
  Path={FONTS_DIR.as_posix()}/,
  Extension=.ttf,
  UprightFont=Vazirmatn-Regular,
  BoldFont=Vazirmatn-Bold,
  ItalicFont=Vazirmatn-Light,
  BoldItalicFont=Vazirmatn-SemiBold,
  Scale=0.96
]{{Vazirmatn}}
\\setlatintextfont[Scale=0.94]{{{style['fonts']['latin_primary']}}}

\\linespread{{{lay['line_stretch']}}}
\\setlength{{\\parindent}}{{0pt}}
\\setlength{{\\parskip}}{{4pt}}

\\begin{{document}}
\\color{{BodyText}}

% === Clean Academic Cover Header ===
\\begin{{tcolorbox}}[
  enhanced,
  colback=BoxSupplementaryBg,
  colframe=HeadingMain,
  boxrule=0.8pt,
  borderline east={{4pt}}{{0pt}}{{AccentMagenta}},
  arc=4pt,
  left=14pt, right=16pt, top=14pt, bottom=14pt
]
  {{\\LARGE\\bfseries\\color{{HeadingMain}} {style['project_title_fa']}}}\\\\[5pt]
  {{\\normalsize\\color{{BodyText}} {style['project_subtitle_fa']}}}\\\\[6pt]
  {{\\small\\color{{MutedText}} پوشش دست‌نویس: \\textbf{{{page_range_str}}} \\quad|\\quad خروجی همگام \\lr{{LaTeX / PDF / Word}}}}
\\end{{tcolorbox}}

\\vspace{{4pt}}
\\setcounter{{tocdepth}}{{2}}
{{\\setlength{{\\parskip}}{{1.5pt}}\\tableofcontents}}
\\newpage

{chr(10).join(section_inputs)}

\\end{{document}}
"""

    master_path = BUILD_LATEX / "immunology_notes.tex"
    master_path.write_text(master_tex, encoding="utf-8")

    # Compile with 2-pass XeLaTeX
    env = os.environ.copy()
    env["PATH"] = "/Library/TeX/texbin:/opt/homebrew/bin:/usr/local/bin:" + env.get("PATH", "")
    xelatex_bin = shutil.which("xelatex", path=env["PATH"])
    if not xelatex_bin:
        raise RuntimeError("xelatex not found on PATH!")

    for run_no in (1, 2):
        res = subprocess.run(
            [xelatex_bin, "-interaction=nonstopmode", "-halt-on-error", master_path.name],
            cwd=str(BUILD_LATEX),
            env=env,
            capture_output=True,
            text=True,
        )
        if res.returncode != 0:
            print(f"XeLaTeX pass {run_no} FAILED!\n" + res.stdout[-2500:])
            raise RuntimeError(f"XeLaTeX compilation failed on pass {run_no}")

    compiled_pdf = BUILD_LATEX / "immunology_notes.pdf"
    target_pdf = BUILD_PDF / "immunology_notes.pdf"
    shutil.copy2(compiled_pdf, target_pdf)

    # Audit log for severe Overfull hbox or missing chars
    log_text = (BUILD_LATEX / "immunology_notes.log").read_text(encoding="utf-8", errors="ignore")
    overfulls = re.findall(r"Overfull \\hbox \(([0-9.]+)pt too wide\).*", log_text)
    severe = [float(x) for x in overfulls if float(x) > 15.0]
    missing_chars = re.findall(r"Missing character:.*", log_text)
    print(
        f"[LaTeX/PDF] Compiled successfully -> {target_pdf} "
        f"({target_pdf.stat().st_size // 1024} KB) | "
        f"severe Overfull hbox (>15pt): {len(severe)} | missing chars: {len(missing_chars)}"
    )
    if missing_chars:
        for mc in missing_chars[:10]:
            print("  WARN:", mc)

    return master_path, target_pdf


# =============================================================================
# 4. NATIVE RTL WORD GENERATOR (python-docx + exact OOXML RTL)
# =============================================================================

def hex_to_rgb(hex_str: str) -> RGBColor:
    h = hex_str.lstrip("#")
    return RGBColor(int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def set_paragraph_rtl(paragraph, align=WD_ALIGN_PARAGRAPH.RIGHT):
    paragraph.alignment = align
    pPr = paragraph._p.get_or_add_pPr()
    bidi = pPr.find(qn("w:bidi"))
    if bidi is None:
        bidi = OxmlElement("w:bidi")
        pPr.append(bidi)
    bidi.set(qn("w:val"), "1")


def set_table_rtl(table):
    tblPr = table._tbl.tblPr
    bidi = tblPr.find(qn("w:bidiVisual"))
    if bidi is None:
        bidi = OxmlElement("w:bidiVisual")
        tblPr.append(bidi)
    bidi.set(qn("w:val"), "1")


def set_cell_shading(cell, hex_color: str):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{hex_color.lstrip("#")}"/>')
    tcPr.append(shd)


def set_cell_margins(cell, top=90, bottom=90, left=140, right=160):
    tcPr = cell._tc.get_or_add_tcPr()
    tcMar = OxmlElement("w:tcMar")
    for side, val in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        node = OxmlElement(f"w:{side}")
        node.set(qn("w:w"), str(val))
        node.set(qn("w:type"), "dxa")
        tcMar.append(node)
    tcPr.append(tcMar)


def set_cell_borders(cell, right_color: str, right_sz: int = 24, other_color: str = "D0D7E5", other_sz: int = 4):
    tcPr = cell._tc.get_or_add_tcPr()
    tcBorders = parse_xml(
        f'<w:tcBorders {nsdecls("w")}>'
        f'  <w:top w:val="single" w:sz="{other_sz}" w:space="0" w:color="{other_color.lstrip("#")}"/>'
        f'  <w:bottom w:val="single" w:sz="{other_sz}" w:space="0" w:color="{other_color.lstrip("#")}"/>'
        f'  <w:left w:val="single" w:sz="{other_sz}" w:space="0" w:color="{other_color.lstrip("#")}"/>'
        f'  <w:right w:val="single" w:sz="{right_sz}" w:space="0" w:color="{right_color.lstrip("#")}"/>'
        f"</w:tcBorders>"
    )
    tcPr.append(tcBorders)


def set_table_horizontal_borders(table, color: str = "D0D7E5"):
    tblPr = table._tbl.tblPr
    c = color.lstrip("#")
    borders = parse_xml(
        f'<w:tblBorders {nsdecls("w")}>'
        f'  <w:top w:val="single" w:sz="8" w:space="0" w:color="162454"/>'
        f'  <w:bottom w:val="single" w:sz="8" w:space="0" w:color="162454"/>'
        f'  <w:insideH w:val="single" w:sz="4" w:space="0" w:color="{c}"/>'
        f'  <w:left w:val="none"/>'
        f'  <w:right w:val="none"/>'
        f'  <w:insideV w:val="none"/>'
        f"</w:tblBorders>"
    )
    tblPr.append(borders)


def add_formatted_run(
    paragraph,
    text: str,
    style: dict[str, Any],
    bold: bool = False,
    italic: bool = False,
    color_hex: str | None = None,
    is_ltr: bool = False,
    size_pt: float = 10.5,
):
    """Add a single Word run with exact w:rtl, w:rFonts (w:cs), and clean superscripts/subscripts."""
    # Split out superscripts/subscripts (⁺, ⁻, ₀) so Word renders them natively
    tokens = re.split(r"([⁺⁻₀])", text)
    fa_font = style["fonts"]["persian_primary"]
    en_font = style["fonts"]["latin_primary"]
    default_hex = style["palette"]["body_text"]["hex"]

    for tok in tokens:
        if not tok:
            continue
        is_sup = tok in ("⁺", "⁻")
        is_sub = tok == "₀"
        actual = "+" if tok == "⁺" else ("-" if tok == "⁻" else ("0" if tok == "₀" else tok))
        run = paragraph.add_run(actual)
        run.bold = bold
        run.italic = italic
        run.font.size = Pt(size_pt)
        run.font.color.rgb = hex_to_rgb(color_hex or default_hex)
        if is_sup:
            run.font.superscript = True
        if is_sub:
            run.font.subscript = True

        rPr = run._r.get_or_add_rPr()
        rFonts = rPr.find(qn("w:rFonts"))
        if rFonts is None:
            rFonts = OxmlElement("w:rFonts")
            rPr.append(rFonts)
        if is_ltr or is_sup or is_sub:
            run.font.name = en_font
            rFonts.set(qn("w:ascii"), en_font)
            rFonts.set(qn("w:hAnsi"), en_font)
            rFonts.set(qn("w:cs"), fa_font)
            rtl_el = OxmlElement("w:rtl")
            rtl_el.set(qn("w:val"), "0")
            rPr.append(rtl_el)
        else:
            run.font.name = fa_font
            rFonts.set(qn("w:ascii"), en_font)
            rFonts.set(qn("w:hAnsi"), en_font)
            rFonts.set(qn("w:cs"), fa_font)
            rtl_el = OxmlElement("w:rtl")
            rtl_el.set(qn("w:val"), "1")
            rPr.append(rtl_el)
            # Ensure bold also applies to complex script (bCs) & size to szCs
            if bold:
                bCs = OxmlElement("w:bCs")
                bCs.set(qn("w:val"), "1")
                rPr.append(bCs)
            szCs = OxmlElement("w:szCs")
            szCs.set(qn("w:val"), str(int(size_pt * 2)))
            rPr.append(szCs)


def add_inlines_word(
    paragraph,
    spans: list[InlineSpan],
    style: dict[str, Any],
    base_color: str | None = None,
    size_pt: float = 10.5,
    force_bold: bool = False,
):
    pal = style["palette"]
    cmap = {
        "m": pal["accent_magenta"]["hex"],
        "o": pal["accent_orange"]["hex"],
        "g": pal["accent_teal"]["hex"],
    }
    for sp in spans:
        col = cmap.get(sp.color, base_color or pal["body_text"]["hex"])
        # Highlight standalone arrows/stars cleanly
        if not sp.is_ltr and any(ch in sp.text for ch in ("←", "⇐", "→", "⇒", "↓", "↑", "★")):
            parts = re.split(r"([←⇐→⇒↓↑★])", sp.text)
            for part in parts:
                if not part:
                    continue
                if part in ("←", "⇐", "→", "⇒"):
                    add_formatted_run(paragraph, part, style, bold=True, color_hex=pal["accent_magenta"]["hex"], is_ltr=False, size_pt=size_pt)
                elif part in ("↓", "↑", "★"):
                    add_formatted_run(paragraph, part, style, bold=True, color_hex=pal["accent_orange"]["hex"], is_ltr=False, size_pt=size_pt)
                else:
                    add_formatted_run(
                        paragraph, part, style, bold=(sp.bold or force_bold), italic=sp.italic, color_hex=col, is_ltr=False, size_pt=size_pt
                    )
        else:
            add_formatted_run(
                paragraph,
                sp.text,
                style,
                bold=(sp.bold or force_bold),
                italic=sp.italic,
                color_hex=col,
                is_ltr=sp.is_ltr,
                size_pt=size_pt,
            )


def add_page_number_field(paragraph, style: dict[str, Any]):
    add_formatted_run(paragraph, "صفحه ", style, color_hex=style["palette"]["muted_text"]["hex"], size_pt=9)
    fldSimple = OxmlElement("w:fldSimple")
    fldSimple.set(qn("w:instr"), "PAGE")
    paragraph._p.append(fldSimple)


def render_blocks_word(container, blocks: list[Block], style: dict[str, Any], fig_counter: list[int], inside_box: bool = False):
    pal = style["palette"]
    boxes = style["boxes"]

    for blk in blocks:
        k = blk.kind
        d = blk.data

        if k == "page_marker":
            if not inside_box and not d.get("stitched"):
                p = container.add_paragraph()
                set_paragraph_rtl(p, WD_ALIGN_PARAGRAPH.LEFT)
                p.paragraph_format.space_before = Pt(2)
                p.paragraph_format.space_after = Pt(0)
                add_formatted_run(p, f"[صفحه دست‌نویس {d['page']}]", style, color_hex=pal["muted_text"]["hex"], size_pt=8.0)
            continue

        if k == "h1":
            p = container.add_paragraph()
            p.style = "Heading 1"
            set_paragraph_rtl(p)
            p.paragraph_format.space_before = Pt(14)
            p.paragraph_format.space_after = Pt(5)
            p.paragraph_format.keep_with_next = True
            # Bottom border under H1
            pPr = p._p.get_or_add_pPr()
            pBdr = parse_xml(f'<w:pBdr {nsdecls("w")}><w:bottom w:val="single" w:sz="6" w:space="3" w:color="D0D7E5"/></w:pBdr>')
            pPr.append(pBdr)
            add_inlines_word(p, d["spans"], style, base_color=pal["heading_main"]["hex"], size_pt=14.5, force_bold=True)
            continue

        if k == "h2":
            p = container.add_paragraph()
            p.style = "Heading 2"
            set_paragraph_rtl(p)
            p.paragraph_format.space_before = Pt(10)
            p.paragraph_format.space_after = Pt(4)
            p.paragraph_format.keep_with_next = True
            add_inlines_word(p, d["spans"], style, base_color=pal["heading_main"]["hex"], size_pt=12.5, force_bold=True)
            continue

        if k == "h3":
            p = container.add_paragraph()
            p.style = "Heading 3"
            set_paragraph_rtl(p)
            p.paragraph_format.space_before = Pt(7)
            p.paragraph_format.space_after = Pt(3)
            p.paragraph_format.keep_with_next = True
            add_inlines_word(p, d["spans"], style, base_color=pal["accent_magenta"]["hex"], size_pt=11.0, force_bold=True)
            continue

        if k == "hr":
            p = container.add_paragraph()
            set_paragraph_rtl(p)
            p.paragraph_format.space_before = Pt(4)
            p.paragraph_format.space_after = Pt(6)
            pPr = p._p.get_or_add_pPr()
            pBdr = parse_xml(
                f'<w:pBdr {nsdecls("w")}><w:bottom w:val="single" w:sz="8" w:space="2" w:color="{pal["accent_teal"]["hex"].lstrip("#")}"/></w:pBdr>'
            )
            pPr.append(pBdr)
            continue

        if k == "p":
            p = container.add_paragraph()
            set_paragraph_rtl(p)
            p.paragraph_format.space_before = Pt(2)
            p.paragraph_format.space_after = Pt(4)
            p.paragraph_format.line_spacing = 1.35
            add_inlines_word(p, d, style, size_pt=10.5)
            continue

        if k == "math":
            p = container.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.space_before = Pt(6)
            p.paragraph_format.space_after = Pt(6)
            # Clean readable formula representation
            clean_eq = d.replace(r"\frac{\text{CD4}^+}{\text{CD8}^+}\ \text{Ratio} = \frac{2}{1}", "CD4⁺ / CD8⁺  Ratio  =  2 / 1")
            add_formatted_run(p, clean_eq, style, bold=True, color_hex=pal["accent_magenta"]["hex"], is_ltr=True, size_pt=12.0)
            continue

        if k == "ul":
            for it in d:
                p = container.add_paragraph()
                set_paragraph_rtl(p)
                p.paragraph_format.right_indent = Cm(0.6)
                p.paragraph_format.first_line_indent = Cm(-0.4)
                p.paragraph_format.space_before = Pt(1.5)
                p.paragraph_format.space_after = Pt(2.5)
                p.paragraph_format.line_spacing = 1.35
                add_formatted_run(p, "• ", style, bold=True, color_hex=pal["accent_magenta"]["hex"], size_pt=10.5)
                add_inlines_word(p, it["spans"], style, size_pt=10.5)
                for sub in it["subitems"]:
                    sp = container.add_paragraph()
                    set_paragraph_rtl(sp)
                    sp.paragraph_format.right_indent = Cm(1.3)
                    sp.paragraph_format.first_line_indent = Cm(-0.4)
                    sp.paragraph_format.space_before = Pt(1)
                    sp.paragraph_format.space_after = Pt(2)
                    sp.paragraph_format.line_spacing = 1.3
                    add_formatted_run(sp, "– ", style, bold=True, color_hex=pal["accent_orange"]["hex"], size_pt=10.0)
                    add_inlines_word(sp, sub, style, size_pt=10.0)
            continue

        if k == "ol":
            for it in d:
                p = container.add_paragraph()
                set_paragraph_rtl(p)
                p.paragraph_format.right_indent = Cm(0.7)
                p.paragraph_format.first_line_indent = Cm(-0.5)
                p.paragraph_format.space_before = Pt(1.5)
                p.paragraph_format.space_after = Pt(2.5)
                p.paragraph_format.line_spacing = 1.35
                add_formatted_run(p, f"{it['num']}- ", style, bold=True, color_hex=pal["accent_magenta"]["hex"], size_pt=10.5)
                add_inlines_word(p, it["spans"], style, size_pt=10.5)
                for sub in it["subitems"]:
                    sp = container.add_paragraph()
                    set_paragraph_rtl(sp)
                    sp.paragraph_format.right_indent = Cm(1.3)
                    sp.paragraph_format.first_line_indent = Cm(-0.4)
                    sp.paragraph_format.space_before = Pt(1)
                    sp.paragraph_format.space_after = Pt(2)
                    add_formatted_run(sp, "– ", style, bold=True, color_hex=pal["accent_orange"]["hex"], size_pt=10.0)
                    add_inlines_word(sp, sub, style, size_pt=10.0)
            continue

        if k == "figure":
            fig_counter[0] += 1
            fnum = fig_counter[0]
            png_asset = (ROOT / f"{d['path']}.png").resolve()
            p_img = container.add_paragraph()
            p_img.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_img.paragraph_format.space_before = Pt(6)
            p_img.paragraph_format.space_after = Pt(2)
            p_img.paragraph_format.keep_with_next = True
            run_img = p_img.add_run()
            run_img.add_picture(str(png_asset), width=Cm(15.2))

            p_cap = container.add_paragraph()
            set_paragraph_rtl(p_cap, WD_ALIGN_PARAGRAPH.CENTER)
            p_cap.paragraph_format.space_before = Pt(1)
            p_cap.paragraph_format.space_after = Pt(8)
            add_formatted_run(p_cap, f"شکل {fnum}: ", style, bold=True, color_hex=pal["muted_text"]["hex"], size_pt=9.0)
            add_inlines_word(p_cap, d["caption"], style, base_color=pal["muted_text"]["hex"], size_pt=9.0)
            continue

        if k == "box":
            btype = d["box_type"]
            bcfg = boxes.get(btype, boxes["supplementary"])
            if d["is_table"]:
                # Title above table
                pt = container.add_paragraph()
                set_paragraph_rtl(pt)
                pt.paragraph_format.space_before = Pt(8)
                pt.paragraph_format.space_after = Pt(3)
                pt.paragraph_format.keep_with_next = True
                add_inlines_word(pt, d["title"], style, base_color=bcfg["title_color"], size_pt=10.5, force_bold=True)

                header = d["header"]
                rows = d["rows"]
                tbl = container.add_table(rows=1 + len(rows), cols=len(header))
                tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
                tbl.autofit = True
                set_table_rtl(tbl)
                set_table_horizontal_borders(tbl, pal["border_light"]["hex"])

                # Header row
                hdr_cells = tbl.rows[0].cells
                trPr = tbl.rows[0]._tr.get_or_add_trPr()
                trPr.append(OxmlElement("w:tblHeader"))
                for cidx, h_spans in enumerate(header):
                    cell = hdr_cells[cidx]
                    cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
                    set_cell_shading(cell, bcfg["header_bg"])
                    set_cell_margins(cell, top=80, bottom=80, left=100, right=100)
                    cp = cell.paragraphs[0]
                    set_paragraph_rtl(cp)
                    cp.paragraph_format.space_before = Pt(1)
                    cp.paragraph_format.space_after = Pt(1)
                    add_inlines_word(cp, h_spans, style, base_color="#FFFFFF", size_pt=9.5, force_bold=True)

                # Data rows
                for ridx, rdata in enumerate(rows):
                    rcells = tbl.rows[ridx + 1].cells
                    trPr = tbl.rows[ridx + 1]._tr.get_or_add_trPr()
                    trPr.append(OxmlElement("w:cantSplit"))
                    bg = bcfg["row_alt_bg"] if ridx % 2 == 1 else "#FFFFFF"
                    for cidx, c_spans in enumerate(rdata):
                        cell = rcells[cidx]
                        cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
                        set_cell_shading(cell, bg)
                        set_cell_margins(cell, top=70, bottom=70, left=100, right=100)
                        cp = cell.paragraphs[0]
                        set_paragraph_rtl(cp)
                        cp.paragraph_format.space_before = Pt(1)
                        cp.paragraph_format.space_after = Pt(1)
                        cp.paragraph_format.line_spacing = 1.25
                        add_inlines_word(cp, c_spans, style, size_pt=9.5)

                sp_after = container.add_paragraph()
                sp_after.paragraph_format.space_before = Pt(0)
                sp_after.paragraph_format.space_after = Pt(4)
            else:
                # Single-cell shaded RTL callout box with colored right border
                tbl = container.add_table(rows=1, cols=1)
                tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
                tbl.autofit = False
                set_table_rtl(tbl)
                cell = tbl.cell(0, 0)
                cell.width = Cm(17.0)
                set_cell_shading(cell, bcfg["bg"])
                set_cell_borders(cell, right_color=bcfg["border"], right_sz=24, other_color=pal["border_light"]["hex"], other_sz=4)
                set_cell_margins(cell, top=100, bottom=100, left=140, right=180)

                p0 = cell.paragraphs[0]
                set_paragraph_rtl(p0)
                p0.paragraph_format.space_before = Pt(0)
                p0.paragraph_format.space_after = Pt(4)
                add_inlines_word(p0, d["title"], style, base_color=bcfg["title_color"], size_pt=10.5, force_bold=True)

                render_blocks_word(cell, d["blocks"], style, fig_counter, inside_box=True)

                sp_after = container.add_paragraph()
                sp_after.paragraph_format.space_before = Pt(0)
                sp_after.paragraph_format.space_after = Pt(4)
            continue


def build_word(stream: list[Block], style: dict[str, Any], page_map: dict[str, Any]) -> Path:
    BUILD_WORD.mkdir(parents=True, exist_ok=True)
    doc = Document()

    lay = style["layout"]
    pal = style["palette"]
    boxes = style["boxes"]

    # Page setup: A4 + exact margins matching LaTeX
    section = doc.sections[0]
    section.page_width = Cm(21.0)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(lay["margin_top_mm"] / 10.0)
    section.bottom_margin = Cm(lay["margin_bottom_mm"] / 10.0)
    section.left_margin = Cm(lay["margin_left_mm"] / 10.0)
    section.right_margin = Cm(lay["margin_right_mm"] / 10.0)
    # Set section bidi for RTL Word layout
    sectPr = section._sectPr
    sectPr.append(OxmlElement("w:bidi"))

    # Default Normal style
    normal_style = doc.styles["Normal"]
    normal_style.font.name = style["fonts"]["persian_primary"]
    normal_style.font.size = Pt(10.5)
    normal_style.font.color.rgb = hex_to_rgb(pal["body_text"]["hex"])

    # Header & Footer
    hdr_p = section.header.paragraphs[0]
    set_paragraph_rtl(hdr_p, WD_ALIGN_PARAGRAPH.RIGHT)
    add_formatted_run(hdr_p, style["project_title_fa"], style, color_hex=pal["muted_text"]["hex"], size_pt=9.0)

    ftr_p = section.footer.paragraphs[0]
    set_paragraph_rtl(ftr_p, WD_ALIGN_PARAGRAPH.CENTER)
    add_page_number_field(ftr_p, style)

    # Cover Header Box (matching LaTeX)
    pages_done = sorted(int(k) for k, v in page_map.get("pages", {}).items() if v.get("status") == "processed")
    page_range_str = f"صفحات {min(pages_done)} تا {max(pages_done)}" if pages_done else "—"

    cover_tbl = doc.add_table(rows=1, cols=1)
    cover_tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    set_table_rtl(cover_tbl)
    c0 = cover_tbl.cell(0, 0)
    c0.width = Cm(17.0)
    set_cell_shading(c0, boxes["supplementary"]["bg"])
    set_cell_borders(c0, right_color=pal["accent_magenta"]["hex"], right_sz=32, other_color=pal["heading_main"]["hex"], other_sz=6)
    set_cell_margins(c0, top=160, bottom=160, left=180, right=200)

    cp1 = c0.paragraphs[0]
    set_paragraph_rtl(cp1)
    cp1.paragraph_format.space_after = Pt(4)
    add_formatted_run(cp1, style["project_title_fa"], style, bold=True, color_hex=pal["heading_main"]["hex"], size_pt=18.0)

    cp2 = c0.add_paragraph()
    set_paragraph_rtl(cp2)
    cp2.paragraph_format.space_after = Pt(4)
    add_formatted_run(cp2, style["project_subtitle_fa"], style, color_hex=pal["body_text"]["hex"], size_pt=10.5)

    cp3 = c0.add_paragraph()
    set_paragraph_rtl(cp3)
    cp3.paragraph_format.space_after = Pt(0)
    add_formatted_run(cp3, f"پوشش دست‌نویس: {page_range_str}   |   خروجی همگام ", style, color_hex=pal["muted_text"]["hex"], size_pt=9.0)
    add_formatted_run(cp3, "LaTeX / PDF / Word", style, bold=True, color_hex=pal["muted_text"]["hex"], is_ltr=True, size_pt=9.0)

    # Dynamic Word Table of Contents field + quick readable outline
    p_toc_hdr = doc.add_paragraph()
    set_paragraph_rtl(p_toc_hdr)
    p_toc_hdr.paragraph_format.space_before = Pt(10)
    p_toc_hdr.paragraph_format.space_after = Pt(4)
    add_formatted_run(p_toc_hdr, "فهرست مطالب", style, bold=True, color_hex=pal["heading_main"]["hex"], size_pt=12.0)

    # Render static clean section index (immediately visible without needing Word field refresh)
    sec_num = 0
    for blk in stream:
        if blk.kind == "h1":
            sec_num += 1
            pt = doc.add_paragraph()
            set_paragraph_rtl(pt)
            pt.paragraph_format.right_indent = Cm(0.4)
            pt.paragraph_format.space_before = Pt(1)
            pt.paragraph_format.space_after = Pt(1.5)
            add_formatted_run(pt, f"{sec_num}. ", style, bold=True, color_hex=pal["accent_magenta"]["hex"], size_pt=10.0)
            add_inlines_word(pt, blk.data["spans"], style, base_color=pal["heading_main"]["hex"], size_pt=10.0, force_bold=True)

    # Main content
    fig_counter = [0]
    render_blocks_word(doc, stream, style, fig_counter)

    out_docx = BUILD_WORD / "immunology_notes.docx"
    doc.save(str(out_docx))
    print(f"[Word] Built successfully -> {out_docx} ({out_docx.stat().st_size // 1024} KB)")
    return out_docx


# =============================================================================
# 5. MAIN ENTRYPOINT
# =============================================================================

def main():
    style = json.loads((STATE_DIR / "style_config.json").read_text(encoding="utf-8"))
    page_map = json.loads((STATE_DIR / "page_map.json").read_text(encoding="utf-8"))

    pages = load_all_pages(page_map)
    print(f"[SSOT] Loaded {len(pages)} pages from {SOURCE_DIR}")

    stream = stitch_pages(pages)
    tex_path, pdf_path = build_latex_and_pdf(stream, style, page_map)
    docx_path = build_word(stream, style, page_map)
    web_path = build_web(stream, style, page_map, pdf_path, docx_path)

    print("\n=== ALL FOUR OUTPUTS SYNCHRONIZED ===")
    print(f"  LaTeX: {tex_path}")
    print(f"  PDF:   {pdf_path}")
    print(f"  Word:  {docx_path}")
    print(f"  Web:   {web_path}")


if __name__ == "__main__":
    main()
