#!/usr/bin/env python3
"""
sync_web_data.py — Build-Time Compiler & Web Asset Optimizer for Abbas Immunology PWA.

Reads Single Source of Truth (content/, data/, assets/, dist-pdf/, source-book/toc.json)
WITHOUT modifying any print/source assets, and emits optimized web-ready artifacts into:
  - web/public/synced-data/manifest.json
  - web/public/synced-data/toc.json
  - web/public/synced-data/molecules-db.json
  - web/public/synced-data/anki-deck.csv & anki-cards.json
  - web/public/synced-data/search-index.json
  - web/public/synced-data/chapters/chXX.json (pre-compiled HTML blocks, TOC, smart molecule links)
  - web/public/synced-data/qbank/chXX.json & index.json
  - web/public/synced-data/assets/book-figures/chXX/*.webp (quality 82, width/height recorded)
  - web/public/synced-data/assets/diagrams/chXX/*.svg
  - web/public/synced-data/pdfs/chXX/*.pdf
  - web/public/fonts/*.woff2 (optimized web fonts with font-display: swap)

Usage:
    .venv/bin/python scripts/sync_web_data.py
"""

from __future__ import annotations

import csv
import html
import json
import re
import shutil
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import yaml
from bs4 import BeautifulSoup, NavigableString, Tag
from markdown_it import MarkdownIt
from PIL import Image


ROOT = Path(__file__).resolve().parent.parent
WEB_PUBLIC = ROOT / "web" / "public"
SYNC_DIR = WEB_PUBLIC / "synced-data"
WEB_FONTS_DIR = WEB_PUBLIC / "fonts"

WEBP_QUALITY = 82
WEBP_MAX_WIDTH = 1600


# =============================================================================
# LTR Immunology Term Isolation Engine (Zero Gray Code Pills)
# =============================================================================
_GREEK_CHARS = r"αβγδεζηθικλμνξοπρστυφχψωΔΦΩ"
_LATIN_LET = rf"A-Za-z{_GREEK_CHARS}"
_LATIN_ALNUM = rf"A-Za-z0-9{_GREEK_CHARS}"

_LTR_TRAIL_SIGN = (
    rf"(?:[+\-\u2212]/[+\-\u2212]"
    rf"|[+\u2212↑↓%]+(?![{_LATIN_ALNUM}])"
    rf"|-(?![A-Za-z0-9_\u0600-\u06FF]))"
)

_LTR_PAREN_CONTENT = (
    rf"[{_LATIN_ALNUM}'](?:[{_LATIN_ALNUM}'+\-\u2212\u2013/.: ~≈×→↔↑↓&%]*[{_LATIN_ALNUM}'+\u2212↑↓%])?"
)
_LTR_ATTACHED_PAREN = rf"\({_LTR_PAREN_CONTENT}\)(?:[{_LATIN_ALNUM}]+{_LTR_TRAIL_SIGN}*|{_LTR_TRAIL_SIGN}+)?"

_LTR_BASE_TOK = (
    rf"(?:(?:Fig|pp?|No|Vol|Ch)\.(?=[ \t]+[0-9])"
    rf"|10\^[0-9]+"
    rf"|[{_LATIN_ALNUM}]+(?:(?:\.[0-9]+|,[0-9]{{3}}|[\-\u2212+:^'][{_LATIN_ALNUM}]+))*)"
    rf"(?:{_LTR_ATTACHED_PAREN})*{_LTR_TRAIL_SIGN}*"
)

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
_PLAIN_ENGLISH_WORD_RE = re.compile(rf"(?<![A-Za-z0-9_{_GREEK_CHARS}])([A-Za-z][A-Za-z0-9\-\u2013+/_'α-ωΑ-Ω]{{1,}}(?:[ \t]+[A-Za-z][A-Za-z0-9\-\u2013+/_'α-ωΑ-Ω]*)*)(?![A-Za-z0-9_{_GREEK_CHARS}])")
SCI_EXP_RE = re.compile(r"(?<![0-9])10\^([0-9]+)")


def _is_special_immuno_phrase(phrase: str) -> bool:
    if _SPECIAL_IMMUNO_SYMBOL_RE.search(phrase):
        return True
    if _ASCII_DIGIT_RE.search(phrase) and _LATIN_LETTER_RE.search(phrase):
        return True
    if _LATIN_LETTER_RE.search(phrase) and len(phrase) >= 2:
        return True
    return False


def _format_sci_exponents(escaped_text: str) -> str:
    return SCI_EXP_RE.sub(r"10<sup>\1</sup>", escaped_text)


def _has_balanced_parens(text: str) -> bool:
    depth = 0
    for ch in text:
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
            if depth < 0:
                return False
    return depth == 0


_NOWRAP_HYPHEN_RE = re.compile(rf"^[A-Za-z0-9{_GREEK_CHARS}()'+/.]+[-\u2013\u2212/][A-Za-z0-9{_GREEK_CHARS}()'+/.]+$")
_NOWRAP_NUM_UNIT_RE = re.compile(
    rf"^(?:~|≈|≤|≥|<|>)?\d+(?:[.,]\d+)?(?:\s*[×x]\s*10\^\d+)?\s*(?:[μµmkncdp]?[mMgGLlMs]|kDa?|µm/min|μm/min|mm/h|DPI|%|cells?/min|cells?/day|h|hr|min|sec|ms)(?:/[A-Za-z]+)?$"
)
_SHORT_PAREN_TOKEN_RE = re.compile(rf"^\([A-Za-z0-9{_GREEK_CHARS}\-\u2013+/. ]{{2,18}}\)$")


def _should_nowrap_en_term(phrase: str) -> bool:
    """Return True for short hyphenated/slashed identifiers and number+unit pairs that must not line-break."""
    s = phrase.strip()
    if not s or len(s) > 24:
        return False
    if _NOWRAP_NUM_UNIT_RE.match(s):
        return True
    if _SHORT_PAREN_TOKEN_RE.match(s) and len(s.split()) <= 2:
        return True
    if " " not in s and ("\t" not in s):
        if _NOWRAP_HYPHEN_RE.match(s):
            return True
        if len(s) <= 14 and re.search(rf"[0-9+\-\u2212/{_GREEK_CHARS}]", s):
            return True
    return False


_INLINE_HYPHEN_ATOM_RE = re.compile(rf"(?<![A-Za-z0-9_{_GREEK_CHARS}])([A-Za-z0-9{_GREEK_CHARS}]+[-\u2013\u2212][A-Za-z0-9{_GREEK_CHARS}]+)(?![A-Za-z0-9_{_GREEK_CHARS}])")


def _wrap_ltr_tokens_unescaped(raw_text: str) -> str:
    parts: list[str] = []
    last = 0
    for m in LTR_IMMUNO_TERM_RE.finditer(raw_text):
        phrase = m.group(1)
        if not _is_special_immuno_phrase(phrase):
            continue
        if not _has_balanced_parens(phrase):
            continue
        if m.start() > last:
            parts.append(html.escape(raw_text[last : m.start()], quote=False))
        tok = _format_sci_exponents(html.escape(phrase, quote=False))
        is_nw = _should_nowrap_en_term(phrase)
        if not is_nw and "-" in phrase:
            # Keep short hyphenated sub-tokens (e.g., E-selectin, P-selectin, ICAM-1) intact inside longer phrases
            tok = _INLINE_HYPHEN_ATOM_RE.sub(
                lambda hm: f'<span class="en-nowrap">{hm.group(1)}</span>' if len(hm.group(1)) <= 18 else hm.group(1),
                tok,
            )
        cls = "en-term en-nowrap" if is_nw else "en-term"
        parts.append(f'<span class="{cls}" dir="ltr">{tok}</span>')
        last = m.end()
    if last < len(raw_text):
        parts.append(html.escape(raw_text[last:], quote=False))
    return "".join(parts)


# =============================================================================
# Smart Molecule Cross-Linking Dictionary Builder
# =============================================================================
GENERIC_STOP_ALIASES = {
    "type", "cell", "cells", "signal", "chain", "receptor", "receptors",
    "ligand", "factor", "protein", "complex", "integrin", "antigen",
    "chemokine", "chemokines", "cytokine", "cytokines", "membrane", "common",
    "high-affinity", "endosomal", "toll-like", "leukocyte", "associated",
    "alpha", "beta", "gamma", "delta", "p35", "p40", "p19", "p150", "95",
    "α-chain", "β-chain", "slc", "elc", "blc", "mig", "ip-10",
}

CASE_INSENSITIVE_PREFIXES = (
    "selectin", "cadherin", "podoplanin", "langerin", "lymphotoxin",
    "sphingosine", "interleukin", "interferon", "integrin", "stem cell factor",
    "tumor necrosis", "peripheral node", "mucosal addressin",
)


def build_molecule_matcher(molecules: list[dict[str, Any]]) -> tuple[re.Pattern[str] | None, dict[str, tuple[str, bool]]]:
    """
    Build a longest-first regex & lookup map from molecules-db.json.
    Returns (compiled_pattern, alias_lookup[lower_or_exact] -> (mol_id, case_sensitive)).
    """
    alias_entries: dict[str, tuple[str, bool]] = {}

    def register(alias: str, mol_id: str, case_sensitive: bool = True) -> None:
        cleaned = alias.strip().strip("'\".,;:")
        if len(cleaned) < 3:
            return
        low = cleaned.lower()
        if low in GENERIC_STOP_ALIASES:
            return
        # Avoid pure numbers or generic phrases with too many words
        if cleaned.isdigit() or len(cleaned.split()) > 3:
            return
        # Require at least one Latin or Greek letter
        if not re.search(rf"[{_LATIN_LET}]", cleaned):
            return
        # Skip descriptive multi-word English phrases unless explicitly scientific
        words = cleaned.split()
        if len(words) >= 2 and not any(k in low for k in CASE_INSENSITIVE_PREFIXES) and not re.search(r"[0-9αβγδεμ]|IFN|Type I", cleaned):
            return
        # Don't overwrite if already registered with a shorter/exact primary
        key = cleaned if case_sensitive else low
        if key not in alias_entries:
            alias_entries[key] = (mol_id, case_sensitive)

    for mol in molecules:
        mol_id = str(mol.get("id") or "").strip()
        name = str(mol.get("name") or "").strip()
        if not mol_id or not name:
            continue

        # 1. Primary token before '('
        primary = name.split("(", 1)[0].strip()
        # Handle '&' combined names like "CD141 (BDCA-3) & CLEC9A" or "TLR7 & TLR9"
        for part in re.split(r"\s*&\s*", primary):
            part = re.sub(r"\s+Complex$", "", part).strip()
            ci = any(k in part.lower() for k in CASE_INSENSITIVE_PREFIXES)
            register(part, mol_id, case_sensitive=not ci)

        # 2. Aliases inside parentheses
        for paren_body in re.findall(r"\(([^)]+)\)", name):
            for seg in re.split(r"\s*(?:/|;|,|—|–|\band\b|&)\s*", paren_body):
                seg = seg.strip()
                if not seg:
                    continue
                # Also strip leading "Integrin " if present
                if seg.lower().startswith("integrin "):
                    sub = seg[len("integrin "):].strip()
                    register(sub, mol_id, case_sensitive=True)
                ci = any(k in seg.lower() for k in CASE_INSENSITIVE_PREFIXES)
                register(seg, mol_id, case_sensitive=not ci)

        # 3. Handle trailing "& Token" after parentheses (e.g. "CD141 (BDCA-3) & CLEC9A")
        after_paren = re.sub(r"\([^)]*\)", "", name)
        for part in re.split(r"\s*&\s*", after_paren):
            part = part.strip()
            if part and part != primary:
                ci = any(k in part.lower() for k in CASE_INSENSITIVE_PREFIXES)
                register(part, mol_id, case_sensitive=not ci)

    # Extra well-known spelling variants present in Abbas notes
    known_variants = {
        "L-selectin": ("cd62l", False),
        "P-selectin": ("p-selectin", False),
        "E-selectin": ("e-selectin", False),
        "VE-cadherin": ("ve-cadherin", False),
        "Type I IFN": ("ifn-type1", False),
        "CD11a/CD18": ("lfa-1", True),
        "CD11b/CD18": ("cd11b", True),
        "CD49d/CD29": ("vla-4", True),
        "MAC-1": ("cd11b", True),
        "CD4+": ("cd4", True),
        "CD8+": ("cd8", True),
        "IL-8": ("cxcl8", True),
        "MCP-1": ("ccl2", True),
        "SDF-1": ("cxcl12", True),
        "TECK": ("ccl25", True),
        "CTACK": ("ccl27", True),
        "PECAM-1": ("cd31", True),
        "IP-10": ("cxcl9-cxcl10", True),
        "BDCA-1": ("cd11c", True),
        "BDCA-2": ("cd303", True),
        "BDCA-3": ("cd141", True),
        "c-KIT": ("c-kit", True),
        "LTα1β2": ("lt-a1b2", True),
    }
    valid_ids = {str(m.get("id")) for m in molecules}
    for alias, (mid, cs) in known_variants.items():
        if mid in valid_ids:
            key = alias if cs else alias.lower()
            alias_entries[key] = (mid, cs)

    if not alias_entries:
        return None, {}

    # Sort longest aliases first so S1PR1 beats S1P, CD40L beats CD40, CD45RA beats CD45, etc.
    sorted_keys = sorted(alias_entries.keys(), key=len, reverse=True)
    # Build pattern where case-insensitive aliases use inline (?i:...)
    pattern_parts: list[str] = []
    for key in sorted_keys:
        _, cs = alias_entries[key]
        esc = re.escape(key)
        if not cs:
            pattern_parts.append(f"(?i:{esc})")
        else:
            pattern_parts.append(esc)

    boundary_l = rf"(?<![A-Za-z0-9_{_GREEK_CHARS}])"
    boundary_r = rf"(?![A-Za-z0-9_{_GREEK_CHARS}])"
    compiled = re.compile(f"{boundary_l}({'|'.join(pattern_parts)}){boundary_r}")
    return compiled, alias_entries


# =============================================================================
# Helper Functions
# =============================================================================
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


def create_markdown_renderer() -> MarkdownIt:
    md = MarkdownIt("commonmark", {"html": True, "typographer": False, "breaks": False})
    md.enable(["table", "strikethrough"])
    return md


def strip_html_to_text(html_str: str) -> str:
    if not html_str:
        return ""
    soup = BeautifulSoup(html_str, "html.parser")
    text = soup.get_text(" ", strip=True)
    return re.sub(r"\s+", " ", text).strip()


def extract_svg_node_ids(svg_path: Path) -> list[str]:
    if not svg_path.exists():
        return []
    try:
        text = svg_path.read_text(encoding="utf-8")
        # Fast & safe regex extraction preserving order
        seen: set[str] = set()
        out: list[str] = []
        for m in re.finditer(r'\bdata-node=["\']([^"\']+)["\']', text):
            nid = m.group(1).strip()
            if nid and nid not in seen:
                seen.add(nid)
                out.append(nid)
        return out
    except Exception:
        return []


# =============================================================================
# WebP Book Figures & WOFF2 Fonts Optimization (Print Assets Left Untouched!)
# =============================================================================
def optimize_book_figures_to_webp() -> tuple[dict[str, dict[str, Any]], dict[str, Any]]:
    """
    Convert 300 DPI print figures in assets/book-figures/ to lightweight WebP
    files inside web/public/synced-data/assets/book-figures/ WITHOUT touching originals.
    """
    src_root = ROOT / "assets" / "book-figures"
    dst_root = SYNC_DIR / "assets" / "book-figures"

    if dst_root.exists():
        shutil.rmtree(dst_root)
    dst_root.mkdir(parents=True, exist_ok=True)

    image_meta: dict[str, dict[str, Any]] = {}
    total_orig = 0
    total_webp = 0
    count = 0

    if not src_root.exists():
        return image_meta, {
            "files": 0,
            "original_bytes": 0,
            "webp_bytes": 0,
            "saved_bytes": 0,
            "reduction_pct": 0.0,
        }

    for src_file in sorted(src_root.rglob("*")):
        if not src_file.is_file():
            continue
        if src_file.name.startswith("."):
            continue
        rel = src_file.relative_to(src_root)
        suffix = src_file.suffix.lower()

        if suffix in (".png", ".jpg", ".jpeg"):
            dst_rel = rel.with_suffix(".webp")
            dst_file = dst_root / dst_rel
            dst_file.parent.mkdir(parents=True, exist_ok=True)

            orig_size = src_file.stat().st_size
            with Image.open(src_file) as im:
                if im.mode not in ("RGB", "RGBA"):
                    im = im.convert("RGB")
                w, h = im.size
                if w > WEBP_MAX_WIDTH:
                    new_h = max(1, round(h * (WEBP_MAX_WIDTH / w)))
                    im = im.resize((WEBP_MAX_WIDTH, new_h), Image.Resampling.LANCZOS)
                    w, h = im.size
                im.save(dst_file, format="WEBP", quality=WEBP_QUALITY, method=6)

            webp_size = dst_file.stat().st_size
            total_orig += orig_size
            total_webp += webp_size
            count += 1

            orig_asset_key = f"assets/book-figures/{rel.as_posix()}"
            webp_asset_rel = f"assets/book-figures/{dst_rel.as_posix()}"
            image_meta[orig_asset_key] = {
                "webp_rel": webp_asset_rel,
                "width": w,
                "height": h,
                "orig_bytes": orig_size,
                "webp_bytes": webp_size,
            }
        elif suffix == ".json":
            # Keep figures-index.json metadata synced if helpful
            dst_file = dst_root / rel
            dst_file.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src_file, dst_file)

    saved = max(0, total_orig - total_webp)
    pct = round((saved / total_orig) * 100, 1) if total_orig > 0 else 0.0
    stats = {
        "files": count,
        "original_bytes": total_orig,
        "webp_bytes": total_webp,
        "saved_bytes": saved,
        "reduction_pct": pct,
    }
    return image_meta, stats


def optimize_fonts_to_woff2() -> dict[str, Any]:
    """
    Convert assets/fonts/*.ttf to WOFF2 in web/public/fonts/ without touching print TTFs.
    """
    from fontTools.ttLib import TTFont

    src_root = ROOT / "assets" / "fonts"
    if WEB_FONTS_DIR.exists():
        shutil.rmtree(WEB_FONTS_DIR)
    WEB_FONTS_DIR.mkdir(parents=True, exist_ok=True)

    total_ttf = 0
    total_woff2 = 0
    files: list[str] = []

    if src_root.exists():
        for src_font in sorted(src_root.glob("*.ttf")):
            ttf_size = src_font.stat().st_size
            dst_woff2 = WEB_FONTS_DIR / f"{src_font.stem}.woff2"
            font = TTFont(str(src_font))
            font.flavor = "woff2"
            font.save(str(dst_woff2))
            font.close()
            woff2_size = dst_woff2.stat().st_size
            total_ttf += ttf_size
            total_woff2 += woff2_size
            files.append(dst_woff2.name)

    saved = max(0, total_ttf - total_woff2)
    pct = round((saved / total_ttf) * 100, 1) if total_ttf > 0 else 0.0
    return {
        "files": files,
        "count": len(files),
        "ttf_bytes": total_ttf,
        "woff2_bytes": total_woff2,
        "saved_bytes": saved,
        "reduction_pct": pct,
    }


def sync_clean_tree(src: Path, dst: Path) -> int:
    if dst.exists():
        shutil.rmtree(dst)
    dst.mkdir(parents=True, exist_ok=True)
    if not src.exists():
        return 0
    count = 0
    for p in sorted(src.rglob("*")):
        if p.is_file() and not p.name.startswith("."):
            rel = p.relative_to(src)
            target = dst / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(p, target)
            count += 1
    return count


# =============================================================================
# HTML Post-Processing Pipeline (LTR Isolation, Molecule Linking, Figures, Tables)
# =============================================================================
def convert_inline_code_to_en_term(soup: BeautifulSoup) -> None:
    """Replace inline <code> (outside <pre>) with borderless <span class="en-term" dir="ltr">."""
    for code_el in list(soup.find_all("code")):
        if code_el.find_parent("pre") is not None:
            continue
        inner_text = code_el.get_text()
        span = soup.new_tag("span")
        classes = ["en-term"]
        if _should_nowrap_en_term(inner_text):
            classes.append("en-nowrap")
        span["class"] = classes
        span["dir"] = "ltr"
        if SCI_EXP_RE.search(inner_text):
            frag = BeautifulSoup(_format_sci_exponents(html.escape(inner_text, quote=False)), "html.parser")
            span.append(frag)
        else:
            span.string = inner_text
        code_el.replace_with(span)


def normalize_existing_ltr_spans(soup: BeautifulSoup) -> None:
    """Ensure any manual <span dir="ltr"> carries class="en-term" (+ en-nowrap when appropriate)."""
    for sp in list(soup.find_all("span")):
        if str(sp.get("dir", "")).lower() == "ltr":
            classes = list(sp.get("class") or [])
            if "heading-en-sub" in classes:
                continue
            if "en-term" not in classes:
                classes.append("en-term")
            if "en-nowrap" not in classes and _should_nowrap_en_term(sp.get_text()):
                classes.append("en-nowrap")
            sp["class"] = classes


def auto_isolate_ltr_in_soup(soup: BeautifulSoup) -> None:
    hard_skip_tags = {"script", "style", "pre", "svg", "code"}
    for text_node in list(soup.find_all(string=True)):
        if type(text_node) is not NavigableString or not str(text_node).strip():
            continue
        hard_skip = False
        already_ltr = False
        for parent in text_node.parents:
            if not isinstance(parent, Tag):
                continue
            if parent.name in hard_skip_tags:
                hard_skip = True
                break
            if str(parent.get("dir", "")).lower() == "ltr":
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
        if not any(
            _is_special_immuno_phrase(m.group(1)) and _has_balanced_parens(m.group(1))
            for m in LTR_IMMUNO_TERM_RE.finditer(raw)
        ):
            continue
        replaced = _wrap_ltr_tokens_unescaped(raw)
        frag = BeautifulSoup(replaced, "html.parser")
        text_node.replace_with(frag)


def auto_link_molecules_in_soup(
    soup: BeautifulSoup,
    mol_pattern: re.Pattern[str] | None,
    mol_aliases: dict[str, tuple[str, bool]],
    mentioned_out: set[str],
    enable_linking: bool = True,
) -> int:
    """
    Subtly link immunology molecule mentions inside safe prose nodes using
    <span class="mol-link en-term" role="button" tabindex="0" data-molecule-id="..." dir="ltr">.
    Never touches <pre>, <a>, <svg>, headings (h1-h4), figcaptions, or nested links.
    """
    if not enable_linking or mol_pattern is None:
        return 0

    skip_tags = {"script", "style", "pre", "svg", "a", "h1", "h2", "h3", "h4", "figcaption", "button"}
    links_created = 0

    for text_node in list(soup.find_all(string=True)):
        if type(text_node) is not NavigableString:
            continue
        raw = str(text_node)
        if not raw.strip():
            continue

        skip = False
        inside_ltr = False
        for parent in text_node.parents:
            if not isinstance(parent, Tag):
                continue
            if parent.name in skip_tags or parent.has_attr("data-molecule-id"):
                skip = True
                break
            if str(parent.get("dir", "")).lower() == "ltr":
                inside_ltr = True
        if skip:
            continue

        if not mol_pattern.search(raw):
            continue

        parts: list[str] = []
        last = 0
        matched_any = False

        for m in mol_pattern.finditer(raw):
            token = m.group(1)
            entry = mol_aliases.get(token) or mol_aliases.get(token.lower())
            if not entry:
                continue
            mol_id, case_sensitive = entry
            if case_sensitive and token not in mol_aliases:
                continue

            if m.start() > last:
                parts.append(html.escape(raw[last : m.start()], quote=False))

            dir_attr = "" if inside_ltr else ' dir="ltr"'
            nowrap_cls = " en-nowrap" if len(token) <= 22 else ""
            cls_attr = f"mol-link{nowrap_cls}" if inside_ltr else f"mol-link en-term{nowrap_cls}"
            escaped_tok = html.escape(token, quote=False)
            parts.append(
                f'<span class="{cls_attr}" role="button" tabindex="0" '
                f'data-molecule-id="{html.escape(mol_id, quote=True)}"{dir_attr}>{escaped_tok}</span>'
            )
            mentioned_out.add(mol_id)
            links_created += 1
            matched_any = True
            last = m.end()

        if not matched_any:
            continue

        if last < len(raw):
            parts.append(html.escape(raw[last:], quote=False))

        frag = BeautifulSoup("".join(parts), "html.parser")
        text_node.replace_with(frag)

    return links_created


def transform_figures_and_tables(
    soup: BeautifulSoup,
    image_meta: dict[str, dict[str, Any]],
    chapter_assets_out: set[str],
) -> None:
    """
    1. Rewrite book figure <img> paths from PNG to WebP with width/height/loading="lazy",
       wrapping standalone figures in .book-figure-card.
    2. Wrap <table> elements in <div class="table-scroll"> for responsive mobile scrolling.
    """
    # Rewrite standalone <p><img ...></p>
    for p_el in list(soup.find_all("p")):
        children = [c for c in p_el.contents if not (isinstance(c, NavigableString) and not str(c).strip())]
        if len(children) == 1 and isinstance(children[0], Tag) and children[0].name == "img":
            img = children[0]
            raw_src = str(img.get("src") or "").strip().lstrip("./")
            alt_text = str(img.get("alt") or "").strip()

            meta = image_meta.get(raw_src)
            if meta:
                webp_rel = meta["webp_rel"]
                img["src"] = f"synced-data/{webp_rel}"
                img["data-synced-path"] = webp_rel
                img["width"] = str(meta["width"])
                img["height"] = str(meta["height"])
                chapter_assets_out.add(webp_rel)
            elif raw_src.startswith("assets/"):
                img["src"] = f"synced-data/{raw_src}"
                img["data-synced-path"] = raw_src
                chapter_assets_out.add(raw_src)

            img["loading"] = "lazy"
            img["decoding"] = "async"

            fig = soup.new_tag("figure", attrs={"class": "book-figure-card"})
            media = soup.new_tag("div", attrs={"class": "book-figure-media"})
            media.append(img.extract())
            fig.append(media)

            if alt_text:
                fc = soup.new_tag("figcaption", attrs={"class": "book-figure-caption"})
                badge = soup.new_tag("span", attrs={"class": "book-figure-badge"})
                badge.string = "شکل مرجع ابولعباس · کلیک برای بزرگ‌نمایی"
                cap = soup.new_tag("span", attrs={"class": "book-figure-caption-text"})
                cap.string = alt_text
                fc.append(badge)
                fc.append(cap)
                fig.append(fc)

            p_el.replace_with(fig)

    # Rewrite any remaining inline <img>
    for img in soup.find_all("img"):
        raw_src = str(img.get("src") or "").strip().lstrip("./")
        if raw_src.startswith("synced-data/") or raw_src.startswith(("http://", "https://", "data:")):
            continue
        meta = image_meta.get(raw_src)
        if meta:
            webp_rel = meta["webp_rel"]
            img["src"] = f"synced-data/{webp_rel}"
            img["data-synced-path"] = webp_rel
            img["width"] = str(meta["width"])
            img["height"] = str(meta["height"])
            chapter_assets_out.add(webp_rel)
        elif raw_src.startswith("assets/"):
            img["src"] = f"synced-data/{raw_src}"
            img["data-synced-path"] = raw_src
            chapter_assets_out.add(raw_src)
        img["loading"] = "lazy"
        img["decoding"] = "async"

    # Wrap tables in .table-scroll and annotate cells with data-label for mobile stacked cards (<768px)
    for tbl in list(soup.find_all("table")):
        headers: list[str] = []
        thead = tbl.find("thead")
        header_row = thead.find("tr") if thead else tbl.find("tr")
        if header_row:
            for th in header_row.find_all(["th", "td"]):
                headers.append(re.sub(r"\s+", " ", th.get_text(" ", strip=True)).strip())

        if headers:
            tbl_classes = list(tbl.get("class") or [])
            if "mobile-card-table" not in tbl_classes:
                tbl_classes.append("mobile-card-table")
                tbl["class"] = tbl_classes
            tbody = tbl.find("tbody") or tbl
            for tr in tbody.find_all("tr", recursive=False):
                cells = tr.find_all("td", recursive=False)
                for idx, td in enumerate(cells):
                    td["data-col-idx"] = str(idx)
                    if idx < len(headers) and headers[idx]:
                        td["data-label"] = headers[idx]

        if tbl.parent and isinstance(tbl.parent, Tag) and "table-scroll" in (tbl.parent.get("class") or []):
            continue
        wrapper = soup.new_tag("div", attrs={"class": "table-scroll"})
        tbl.wrap(wrapper)


_LONG_EN_SUBTITLE_RE = re.compile(
    r"^(.*?)\s*\(([A-Za-z][A-Za-z0-9\s:&/\-–—,+.'α-ωΑ-Ω]{10,})\)\s*$"
)
_SHORT_EN_PAREN_RE = re.compile(
    r"\(([A-Za-z0-9][A-Za-z0-9\s\-–/+.,&α-ωΑ-Ω]{1,22})\)"
)
_BOOKMARK_ICON_SVG = (
    '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" '
    'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" '
    'aria-hidden="true"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>'
)


def enhance_headings_in_soup(
    soup: BeautifulSoup,
    heading_counter: list[int] | None,
    headings_out: list[dict[str, Any]] | None,
) -> None:
    """
    1. Assign sequential IDs to h2/h3 for Mini TOC and smart bookmarks.
    2. Split long trailing English parenthetical subtitles onto a clean LTR sub-line
       so RTL/LTR parentheses never split or mirror on narrow mobile viewports.
    3. Isolate short English parenthetical acronyms like (HEVs) or (Table 3.1) with
       parentheses inside an LTR nowrap span.
    4. Attach a clean inline bookmark button on every h2/h3 heading.
    """
    for h_el in soup.find_all(["h2", "h3", "h4"]):
        clean_title = re.sub(r"\s+", " ", h_el.get_text(" ", strip=True)).strip()
        hid: str | None = None
        if h_el.name in ("h2", "h3") and heading_counter is not None and headings_out is not None:
            heading_counter[0] += 1
            hid = f"heading-{heading_counter[0]}"
            h_el["id"] = hid
            headings_out.append({
                "id": hid,
                "level": int(h_el.name[1]),
                "title": clean_title,
            })

        # Split long trailing English parenthetical subtitle (2+ words, non-Table/Fig) onto clean sub-line
        en_subtitle: str | None = None
        if len(list(h_el.children)) == 1 and isinstance(h_el.contents[0], NavigableString):
            raw_h = str(h_el.contents[0]).strip()
            m_sub = _LONG_EN_SUBTITLE_RE.match(raw_h)
            if m_sub:
                fa_part = m_sub.group(1).strip()
                en_part = m_sub.group(2).strip()
                if (
                    fa_part
                    and " " in en_part
                    and not re.match(r"^(?:Table|Fig\.?)\s+\d", en_part, re.IGNORECASE)
                    and not re.search(r"[\u0600-\u06FF]", en_part)
                ):
                    en_subtitle = en_part
                    h_el.clear()
                    h_el.append(NavigableString(fa_part))

        # Wrap short inline English parentheticals like (HEVs), (DCs), (Table 3.1) WITH their parens in LTR
        for tnode in list(h_el.find_all(string=True)):
            if type(tnode) is not NavigableString:
                continue
            if any(isinstance(p, Tag) and str(p.get("dir", "")).lower() == "ltr" for p in tnode.parents):
                continue
            raw_t = str(tnode)
            if not _SHORT_EN_PAREN_RE.search(raw_t):
                continue
            parts: list[str] = []
            last = 0
            for pm in _SHORT_EN_PAREN_RE.finditer(raw_t):
                inner = pm.group(1).strip()
                if re.search(r"[\u0600-\u06FF]", inner):
                    continue
                if pm.start() > last:
                    parts.append(html.escape(raw_t[last : pm.start()], quote=False))
                nowrap = " en-nowrap" if len(inner) <= 18 else ""
                parts.append(
                    f'<span class="en-term{nowrap}" dir="ltr">({html.escape(inner, quote=False)})</span>'
                )
                last = pm.end()
            if last > 0:
                if last < len(raw_t):
                    parts.append(html.escape(raw_t[last:], quote=False))
                tnode.replace_with(BeautifulSoup("".join(parts), "html.parser"))

        if en_subtitle:
            sub_span = soup.new_tag("span", attrs={"class": "heading-en-sub", "dir": "ltr"})
            sub_span.string = en_subtitle
            h_el.append(sub_span)

        # Wrap heading content and attach bookmark button for h2/h3
        if hid is not None:
            existing_children = list(h_el.contents)
            main_div = soup.new_tag("span", attrs={"class": "heading-main"})
            for child in existing_children:
                main_div.append(child.extract())
            bm_btn = soup.new_tag(
                "button",
                attrs={
                    "type": "button",
                    "class": "heading-bookmark-btn",
                    "data-bookmark-heading": hid,
                    "data-bookmark-title": clean_title,
                    "title": "بوکمارک این بخش",
                    "aria-label": f"بوکمارک بخش {clean_title}",
                    "aria-pressed": "false",
                },
            )
            bm_btn.append(BeautifulSoup(_BOOKMARK_ICON_SVG, "html.parser"))
            h_el.clear()
            h_classes = list(h_el.get("class") or [])
            if "has-bookmark-ctl" not in h_classes:
                h_classes.append("has-bookmark-ctl")
            h_el["class"] = h_classes
            h_el.append(main_div)
            h_el.append(bm_btn)


def render_md_fragment(
    md_renderer: MarkdownIt,
    md_text: str,
    image_meta: dict[str, dict[str, Any]],
    mol_pattern: re.Pattern[str] | None,
    mol_aliases: dict[str, tuple[str, bool]],
    mentioned_out: set[str],
    chapter_assets_out: set[str],
    *,
    heading_counter: list[int] | None = None,
    headings_out: list[dict[str, Any]] | None = None,
    block_prefix: str | None = None,
    para_counter: list[int] | None = None,
    inline: bool = False,
    enable_mol_links: bool = True,
) -> str:
    if not md_text or not md_text.strip():
        return ""

    raw_html = md_renderer.renderInline(md_text.strip()) if inline else md_renderer.render(md_text.strip())
    soup = BeautifulSoup(raw_html, "html.parser")

    # 1. Enhance headings: sequential IDs for TOC, split long English subtitles, isolate short parens, attach bookmark control
    if not inline:
        enhance_headings_in_soup(soup, heading_counter, headings_out)

    # 2. Assign stable data-block-id on prose paragraphs, blockquotes, and list items for highlights & notes
    if block_prefix and para_counter is not None and not inline:
        for el in soup.find_all(["p", "blockquote", "li"]):
            if el.find_parent(["table", "figure", "figcaption", "button"]) is not None:
                continue
            # Don't tag standalone image paragraphs (they become figures)
            if el.name == "p":
                children = [c for c in el.contents if not (isinstance(c, NavigableString) and not str(c).strip())]
                if len(children) == 1 and isinstance(children[0], Tag) and children[0].name == "img":
                    continue
                if el.find_parent("li") is not None:
                    continue
            para_counter[0] += 1
            el["data-block-id"] = f"{block_prefix}-p{para_counter[0]:03d}"

    # 3. Figures (WebP + dimensions) & responsive table wrappers
    if not inline:
        transform_figures_and_tables(soup, image_meta, chapter_assets_out)

    # 4. Zero gray pills + automatic LTR isolation
    convert_inline_code_to_en_term(soup)
    normalize_existing_ltr_spans(soup)
    auto_isolate_ltr_in_soup(soup)

    # 5. Smart Molecule Cross-Linking
    auto_link_molecules_in_soup(
        soup, mol_pattern, mol_aliases, mentioned_out, enable_linking=enable_mol_links
    )

    out_html = str(soup)

    # 6. Anchor Persian commas adjacent to LTR spans with RLM (\u200f) so iOS WebKit never reverses comma + space
    out_html = re.sub(
        r'(</span>)\s*،\s*(<span\b[^>]*dir=["\']ltr["\'])',
        lambda m: f"{m.group(1)}\u200f،\u200f {m.group(2)}",
        out_html,
    )
    out_html = re.sub(
        r'(</span>)\s*،(\s)',
        lambda m: f"{m.group(1)}\u200f،\u200f{m.group(2)}",
        out_html,
    )

    # 7. OCR handwritten review chip
    out_html = out_html.replace(
        "[نیاز به بررسی دست‌خط]",
        '<span class="ocr-review-chip">⚠ نیاز به بررسی دست‌خط</span>',
    )
    return out_html


# =============================================================================
# Block Parser & Layer Compiler
# =============================================================================
BLOCK_TOKEN_RE = re.compile(
    r"(^:::(at-a-glance|exam-trap|clinical-pearl|clinical-note|case|diagram)[^\n]*\n[\s\S]*?\n:::[ \t]*$)"
    r"|(^```mermaid[ \t]*\n[\s\S]*?\n```[ \t]*$)"
    r"|(^!\[([^\]]*)\]\(([^)]+\.svg)\)[ \t]*$)",
    re.MULTILINE,
)

CALLOUT_DEFAULT_TITLES = {
    "at-a-glance": "در یک نگاه",
    "exam-trap": "تله امتحانی و تمایز کلیدی",
    "clinical-pearl": "نکته بالینی (Clinical Pearl)",
}


def compile_layer_markdown(
    md_text: str,
    code: str,
    layer: str,
    md_renderer: MarkdownIt,
    image_meta: dict[str, dict[str, Any]],
    svg_nodes_map: dict[str, list[str]],
    mol_pattern: re.Pattern[str] | None,
    mol_aliases: dict[str, tuple[str, bool]],
    mentioned_out: set[str],
    chapter_assets_out: set[str],
) -> dict[str, Any]:
    """
    Compile one markdown layer into pre-rendered blocks, headings TOC, and plain-text sections
    for the bilingual search index.
    """
    blocks: list[dict[str, Any]] = []
    headings: list[dict[str, Any]] = []
    heading_counter = [0]
    para_counter = [0]
    block_idx = 0
    case_counter = 0
    block_prefix = f"{code}-{layer}"

    def next_block_id() -> str:
        nonlocal block_idx
        block_idx += 1
        return f"{block_prefix}-b{block_idx:03d}"

    last_index = 0
    for match in BLOCK_TOKEN_RE.finditer(md_text):
        if match.start() > last_index:
            before = md_text[last_index : match.start()].strip()
            if before:
                rendered_html = render_md_fragment(
                    md_renderer, before, image_meta, mol_pattern, mol_aliases,
                    mentioned_out, chapter_assets_out,
                    heading_counter=heading_counter,
                    headings_out=headings,
                    block_prefix=block_prefix,
                    para_counter=para_counter,
                )
                blocks.append({
                    "type": "markdown",
                    "id": next_block_id(),
                    "html": rendered_html,
                })

        full_match = match.group(0)

        if match.group(1):
            first_nl = full_match.index("\n")
            header_line = full_match[3:first_nl].strip()
            body = full_match[first_nl + 1 : full_match.rfind("\n:::")].strip()

            km = re.match(r"^(at-a-glance|exam-trap|clinical-pearl|clinical-note|case|diagram)\b(.*)$", header_line)
            raw_kind = km.group(1) if km else "markdown"
            kind = "clinical-pearl" if raw_kind == "clinical-note" else raw_kind
            rest = km.group(2).strip() if km else ""
            tm = re.search(r"\[([^\]]+)\]", rest)
            title = tm.group(1).strip() if tm else ""

            if kind == "case":
                case_counter += 1
                stem_md = body
                answer_md = ""
                if "---answer---" in body:
                    parts = body.split("---answer---", 1)
                    stem_md = parts[0].strip()
                    answer_md = parts[1].strip()
                final_title = title or f"کیس بالینی و پرسش تحلیلی {case_counter}"
                blocks.append({
                    "type": "case",
                    "id": next_block_id(),
                    "caseNumber": case_counter,
                    "titleHtml": render_md_fragment(
                        md_renderer, final_title, image_meta, mol_pattern, mol_aliases,
                        mentioned_out, chapter_assets_out, inline=True, enable_mol_links=False,
                    ),
                    "stemHtml": render_md_fragment(
                        md_renderer, stem_md, image_meta, mol_pattern, mol_aliases,
                        mentioned_out, chapter_assets_out,
                    ),
                    "answerHtml": render_md_fragment(
                        md_renderer, answer_md, image_meta, mol_pattern, mol_aliases,
                        mentioned_out, chapter_assets_out,
                    ),
                })
            elif kind == "diagram":
                sm = re.search(r'src=["\']([^"\']+)["\']', rest)
                src = sm.group(1).strip().lstrip("./") if sm else ""
                if src:
                    chapter_assets_out.add(src)
                blocks.append({
                    "type": "diagram",
                    "id": next_block_id(),
                    "title": title or "دیاگرام مسیر ایمونولوژیک",
                    "src": src,
                    "captionHtml": render_md_fragment(
                        md_renderer, body, image_meta, mol_pattern, mol_aliases,
                        mentioned_out, chapter_assets_out,
                    ),
                    "nodeIds": svg_nodes_map.get(src, []),
                })
            else:
                final_title = title or CALLOUT_DEFAULT_TITLES.get(kind, "")
                blocks.append({
                    "type": kind,
                    "id": next_block_id(),
                    "titleHtml": render_md_fragment(
                        md_renderer, final_title, image_meta, mol_pattern, mol_aliases,
                        mentioned_out, chapter_assets_out, inline=True, enable_mol_links=False,
                    ),
                    "html": render_md_fragment(
                        md_renderer, body, image_meta, mol_pattern, mol_aliases,
                        mentioned_out, chapter_assets_out,
                    ),
                })
        elif match.group(3):
            # Static build-time Mermaid fallback: store clean code block without shipping 2MB mermaid.js
            code_body = re.sub(r"^```mermaid[ \t]*\n", "", full_match)
            code_body = re.sub(r"\n```[ \t]*$", "", code_body).strip()
            blocks.append({
                "type": "markdown",
                "id": next_block_id(),
                "html": f'<pre class="mermaid-static"><code>{html.escape(code_body)}</code></pre>',
            })
        elif match.group(4):
            alt = (match.group(5) or "").strip()
            src = (match.group(6) or "").strip().lstrip("./")
            if src:
                chapter_assets_out.add(src)
            blocks.append({
                "type": "diagram",
                "id": next_block_id(),
                "title": alt or "دیاگرام برداری تعاملی",
                "src": src,
                "captionHtml": render_md_fragment(
                    md_renderer, alt, image_meta, mol_pattern, mol_aliases,
                    mentioned_out, chapter_assets_out,
                ),
                "nodeIds": svg_nodes_map.get(src, []),
            })

        last_index = match.end()

    if last_index < len(md_text):
        tail = md_text[last_index:].strip()
        if tail:
            rendered_html = render_md_fragment(
                md_renderer, tail, image_meta, mol_pattern, mol_aliases,
                mentioned_out, chapter_assets_out,
                heading_counter=heading_counter,
                headings_out=headings,
                block_prefix=block_prefix,
                para_counter=para_counter,
            )
            blocks.append({
                "type": "markdown",
                "id": next_block_id(),
                "html": rendered_html,
            })

    # Extract searchable sections per heading for search-index.json
    sections: list[dict[str, str]] = []
    if headings:
        full_layer_html = "\n".join(
            b.get("html") or f'{b.get("titleHtml", "")} {b.get("stemHtml", "")} {b.get("answerHtml", "")}'
            for b in blocks
        )
        soup_all = BeautifulSoup(full_layer_html, "html.parser")
        current_h: dict[str, Any] | None = None
        buf: list[str] = []
        for el in soup_all.find_all(["h2", "h3", "p", "li", "td"]):
            if el.name in ("h2", "h3") and el.get("id"):
                if current_h is not None:
                    sections.append({
                        "headingId": current_h["id"],
                        "title": current_h["title"],
                        "body": " ".join(buf)[:900],
                    })
                current_h = {"id": str(el.get("id")), "title": el.get_text(" ", strip=True)}
                buf = []
            elif current_h is not None:
                txt = el.get_text(" ", strip=True)
                if txt:
                    buf.append(txt)
        if current_h is not None:
            sections.append({
                "headingId": current_h["id"],
                "title": current_h["title"],
                "body": " ".join(buf)[:900],
            })

    return {
        "headings": headings,
        "blocks": blocks,
        "sections": sections,
    }


def parse_anki_cards(csv_path: Path) -> list[dict[str, Any]]:
    cards: list[dict[str, Any]] = []
    if not csv_path.exists():
        return cards
    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            cid = (row.get("id") or "").strip()
            if not cid:
                continue
            tags_str = (row.get("tags") or "").strip()
            tags = [t for t in tags_str.split() if t]
            ch_num: int | None = None
            code = ""
            subtopic = ""
            m = re.search(r"ch(\d{2})", cid, re.IGNORECASE)
            if m:
                ch_num = int(m.group(1))
                code = f"ch{ch_num:02d}"
            for t in tags:
                tm = re.match(r"Abbas::Ch(\d{2})::(.+)", t, re.IGNORECASE)
                if tm:
                    if ch_num is None:
                        ch_num = int(tm.group(1))
                        code = f"ch{ch_num:02d}"
                    subtopic = tm.group(2).replace("_", " ")
                    break
            cards.append({
                "id": cid,
                "chapter": ch_num,
                "code": code,
                "subtopic": subtopic,
                "front": (row.get("front") or "").strip(),
                "back": (row.get("back") or "").strip(),
                "tags": tags,
            })
    return cards


def main() -> int:
    SYNC_DIR.mkdir(parents=True, exist_ok=True)
    chapters_out = SYNC_DIR / "chapters"
    qbank_out = SYNC_DIR / "qbank"
    chapters_out.mkdir(parents=True, exist_ok=True)
    qbank_out.mkdir(parents=True, exist_ok=True)

    # Clean stale outputs
    for p in chapters_out.glob("*.json"):
        p.unlink()
    for p in qbank_out.glob("*.json"):
        p.unlink()

    # 1. TOC
    toc_src = ROOT / "source-book" / "toc.json"
    toc_data = read_json_safe(toc_src, {"chapters": [], "book_title": "Cellular and Molecular Immunology 11e"})
    (SYNC_DIR / "toc.json").write_text(json.dumps(toc_data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # 2. Molecules DB + Smart Cross-Linker Matcher
    mol_raw = read_json_safe(ROOT / "data" / "molecules-db.json", [])
    molecules: list[dict[str, Any]] = mol_raw if isinstance(mol_raw, list) else mol_raw.get("molecules", [])
    (SYNC_DIR / "molecules-db.json").write_text(
        json.dumps(molecules, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8"
    )
    mol_pattern, mol_aliases = build_molecule_matcher(molecules)

    # 3. Anki Deck (CSV + pre-parsed JSON for ts-fsrs)
    anki_src = ROOT / "data" / "anki-deck.csv"
    anki_cards = parse_anki_cards(anki_src)
    if anki_src.exists():
        shutil.copy2(anki_src, SYNC_DIR / "anki-deck.csv")
    (SYNC_DIR / "anki-cards.json").write_text(
        json.dumps(anki_cards, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8"
    )

    # 4. Optimize Assets: Book Figures -> WebP, Fonts -> WOFF2, Copy SVGs & PDFs
    image_meta, webp_stats = optimize_book_figures_to_webp()
    font_stats = optimize_fonts_to_woff2()
    diag_files = sync_clean_tree(ROOT / "assets" / "diagrams", SYNC_DIR / "assets" / "diagrams")
    pdf_files = sync_clean_tree(ROOT / "dist-pdf", SYNC_DIR / "pdfs")

    # Optional GitHub Releases PDF URL overrides (for scaling to 21 chapters without git bloat)
    pdf_releases_cfg = read_json_safe(ROOT / "data" / "pdf-releases.json", {})

    # Pre-scan SVG [data-node] IDs
    svg_nodes_map: dict[str, list[str]] = {}
    diag_root = ROOT / "assets" / "diagrams"
    if diag_root.exists():
        for svg_f in diag_root.rglob("*.svg"):
            rel_key = f"assets/diagrams/{svg_f.relative_to(diag_root).as_posix()}"
            svg_nodes_map[rel_key] = extract_svg_node_ids(svg_f)

    # 5. Compile Chapters + QBank + Search Index + Manifest
    md_renderer = create_markdown_renderer()
    toc_chapters = toc_data.get("chapters", [])
    toc_by_num = {int(c["chapter"]): c for c in toc_chapters if "chapter" in c}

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
    search_index: list[dict[str, Any]] = []
    total_questions = 0
    processed_count = 0

    for ch_num in sorted(all_ch_nums):
        code = f"ch{ch_num:02d}"
        toc_ch = toc_by_num.get(ch_num, {})
        ch_dir = ROOT / "content" / "chapters" / code

        compiled_layers: dict[str, dict[str, Any] | None] = {}
        chapter_meta: dict[str, Any] = {}
        mentioned_molecules: set[str] = set()
        chapter_assets: set[str] = set()
        full_sections_for_search: list[dict[str, str]] = []

        for layer in ("full", "quick", "exam-sheet"):
            md_path = ch_dir / f"{layer}.md"
            if md_path.exists():
                meta, body = parse_frontmatter(md_path.read_text(encoding="utf-8"))
                if layer == "full" or not chapter_meta:
                    chapter_meta = {**chapter_meta, **meta}
                compiled = compile_layer_markdown(
                    body.strip(),
                    code,
                    layer,
                    md_renderer,
                    image_meta,
                    svg_nodes_map,
                    mol_pattern,
                    mol_aliases,
                    mentioned_molecules,
                    chapter_assets,
                )
                if layer == "full":
                    full_sections_for_search = compiled["sections"]
                compiled_layers[layer] = {
                    "headings": compiled["headings"],
                    "blocks": compiled["blocks"],
                }
            else:
                compiled_layers[layer] = None

        has_notes = any(v is not None for v in compiled_layers.values())

        title_fa = str(chapter_meta.get("title_fa") or "")
        title_en = str(chapter_meta.get("title_en") or toc_ch.get("title_en") or f"Chapter {ch_num}")

        # QBank
        qbank_src = ROOT / "data" / "qbank" / f"{code}.json"
        q_list = read_json_safe(qbank_src, [])
        if not isinstance(q_list, list):
            q_list = []
        q_count = len(q_list)
        total_questions += q_count

        if q_count > 0:
            qbank_dst = qbank_out / f"{code}.json"
            qbank_dst.write_text(
                json.dumps(q_list, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8"
            )
            subtopics = sorted({str(q.get("subtopic", "")).strip() for q in q_list if q.get("subtopic")})
            types_dist: dict[str, int] = {}
            for q in q_list:
                t = str(q.get("type", "other"))
                types_dist[t] = types_dist.get(t, 0) + 1

                # Add question to bilingual search index
                opts = q.get("options") or {}
                opts_text = " ".join(str(opts.get(k, "")) for k in ("A", "B", "C", "D"))
                search_index.append({
                    "id": f"q:{q.get('id', '')}",
                    "kind": "question",
                    "title": str(q.get("subtopic") or f"تست {q.get('id', '')}"),
                    "subtitle": f"فصل {ch_num} · {q.get('abbas_ref', '')}",
                    "body": f"{q.get('stem', '')} {opts_text} {' '.join(q.get('related_molecules') or [])}"[:650],
                    "chapter": ch_num,
                    "code": code,
                    "questionId": str(q.get("id", "")),
                    "qType": t,
                })

            qbank_index.append({
                "chapter": ch_num,
                "code": code,
                "title_fa": title_fa or title_en,
                "title_en": title_en,
                "count": q_count,
                "subtopics": subtopics,
                "types": types_dist,
            })

        # Figures & diagrams counts
        ch_fig_dir = ROOT / "assets" / "book-figures" / code
        ch_diag_dir = ROOT / "assets" / "diagrams" / code
        fig_count = len(list(ch_fig_dir.glob("*.png"))) if ch_fig_dir.exists() else 0
        diag_count = len(list(ch_diag_dir.glob("*.svg"))) if ch_diag_dir.exists() else 0

        # Ensure all chapter WebPs & SVGs are included in offline_urls
        synced_ch_figs = SYNC_DIR / "assets" / "book-figures" / code
        if synced_ch_figs.exists():
            for wf in sorted(synced_ch_figs.glob("*.webp")):
                chapter_assets.add(f"assets/book-figures/{code}/{wf.name}")
        synced_ch_diags = SYNC_DIR / "assets" / "diagrams" / code
        if synced_ch_diags.exists():
            for sf in sorted(synced_ch_diags.glob("*.svg")):
                chapter_assets.add(f"assets/diagrams/{code}/{sf.name}")

        # PDFs metadata + optional GitHub Releases URL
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
        ch_release_overrides = pdf_releases_cfg.get(code, {}) if isinstance(pdf_releases_cfg, dict) else {}
        pdf_release_urls = {
            name: str(ch_release_overrides[name])
            for name in ("full", "quick", "exam-sheet", "qbank")
            if isinstance(ch_release_overrides, dict) and ch_release_overrides.get(name)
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
        offline_urls: list[str] = []
        offline_bytes = 0

        if is_processed:
            processed_count += 1
            bundle = {
                "chapter": ch_num,
                "code": code,
                "title_fa": title_fa or title_en,
                "title_en": title_en,
                "abbas_pages": chapter_meta.get("abbas_pages")
                or (
                    f"{toc_ch.get('book_start_page', '?')}-{toc_ch.get('book_end_page', '?')}"
                    if toc_ch.get("book_start_page")
                    else f"PDF {toc_ch.get('pdf_start_page', '?')}-{toc_ch.get('pdf_end_page', '?')}"
                ),
                "updated_at": str(chapter_meta.get("updated_at") or ""),
                "layers": compiled_layers,
                "mentioned_molecules": sorted(mentioned_molecules),
                "qbank_count": q_count,
                "figure_count": fig_count,
                "diagram_count": diag_count,
                "pdf_paths": pdf_paths,
                "pdf_release_urls": pdf_release_urls,
                "pdf_sizes": pdf_sizes,
                "pdf_pages": pdf_pages,
            }
            ch_bundle_path = chapters_out / f"{code}.json"
            ch_bundle_path.write_text(
                json.dumps(bundle, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8"
            )

            # Calculate deterministic offline bundle URLs & exact byte size (NEVER include PDFs!)
            offline_rel_candidates = [f"chapters/{code}.json"]
            if q_count > 0:
                offline_rel_candidates.append(f"qbank/{code}.json")
            offline_rel_candidates.extend(sorted(chapter_assets))

            for rel_u in offline_rel_candidates:
                if rel_u.lower().endswith(".pdf") or "/pdfs/" in rel_u.lower():
                    continue
                fp = SYNC_DIR / rel_u
                if fp.exists() and fp.is_file():
                    offline_urls.append(rel_u)
                    offline_bytes += fp.stat().st_size

            # Add chapter + sections to bilingual search index
            search_index.append({
                "id": f"ch:{code}",
                "kind": "chapter",
                "title": title_fa or title_en,
                "subtitle": f"فصل {ch_num} · {title_en}",
                "body": f"{title_fa} {title_en} {' '.join(sorted(mentioned_molecules))}",
                "chapter": ch_num,
                "code": code,
                "layer": "full",
            })
            for sec in full_sections_for_search:
                search_index.append({
                    "id": f"sec:{code}:{sec['headingId']}",
                    "kind": "section",
                    "title": sec["title"],
                    "subtitle": f"فصل {ch_num} · {title_fa or title_en}",
                    "body": sec["body"],
                    "chapter": ch_num,
                    "code": code,
                    "layer": "full",
                    "headingId": sec["headingId"],
                })

        manifest_chapters.append({
            "chapter": ch_num,
            "code": code,
            "title_fa": title_fa,
            "title_en": title_en,
            "pdf_start_page": toc_ch.get("pdf_start_page"),
            "pdf_end_page": toc_ch.get("pdf_end_page"),
            "book_start_page": toc_ch.get("book_start_page"),
            "book_end_page": toc_ch.get("book_end_page"),
            "page_count": toc_ch.get("page_count"),
            "processed": is_processed,
            "has_full": compiled_layers["full"] is not None,
            "has_quick": compiled_layers["quick"] is not None,
            "has_exam_sheet": compiled_layers["exam-sheet"] is not None,
            "qbank_count": q_count,
            "figure_count": fig_count,
            "diagram_count": diag_count,
            "mentioned_molecules_count": len(mentioned_molecules),
            "offline_bytes": offline_bytes,
            "offline_urls": offline_urls,
            "pdf_outputs": pdf_outputs,
            "pdf_paths": pdf_paths,
            "pdf_release_urls": pdf_release_urls,
            "pdf_sizes": pdf_sizes,
            "pdf_pages": pdf_pages,
            "updated_at": str(chapter_meta.get("updated_at") or ""),
        })

    # Add all molecules to bilingual search index
    for mol in molecules:
        mid = str(mol.get("id") or "")
        mname = str(mol.get("name") or "")
        mcat = str(mol.get("category") or "")
        body = " ".join(
            part
            for part in [
                str(mol.get("key_function") or ""),
                str(mol.get("clinical_note") or ""),
                " ".join(mol.get("source_cells") or []),
                " ".join(mol.get("target_cells") or []),
            ]
            if part
        )
        search_index.append({
            "id": f"mol:{mid}",
            "kind": "molecule",
            "title": mname,
            "subtitle": f"{mcat} · {mid}",
            "body": body[:700],
            "moleculeId": mid,
            "chapters": mol.get("chapters") or [],
        })

    (SYNC_DIR / "search-index.json").write_text(
        json.dumps(search_index, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8"
    )

    manifest = {
        "compiler_version": 2,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "book_title": toc_data.get("book_title", "Cellular and Molecular Immunology, 11th Edition"),
        "total_chapters": len(manifest_chapters),
        "processed_chapters": processed_count,
        "total_questions": total_questions,
        "total_molecules": len(molecules),
        "total_anki_cards": len(anki_cards),
        "search_index_count": len(search_index),
        "webp_stats": webp_stats,
        "font_stats": font_stats,
        "chapters": manifest_chapters,
    }

    (SYNC_DIR / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    (qbank_out / "index.json").write_text(
        json.dumps(qbank_index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    print(
        f"[OK] Build-Time Compiler v2 -> {SYNC_DIR.relative_to(ROOT)}\n"
        f"     Chapters: {processed_count}/{len(manifest_chapters)} processed | "
        f"Questions: {total_questions} | Molecules: {len(molecules)} | Anki: {len(anki_cards)} | "
        f"Search Index: {len(search_index)} docs\n"
        f"     WebP Figures: {webp_stats['files']} files | "
        f"{webp_stats['original_bytes']/1e6:.2f} MB -> {webp_stats['webp_bytes']/1e6:.2f} MB "
        f"(-{webp_stats['reduction_pct']}%)\n"
        f"     WOFF2 Fonts:  {font_stats['count']} files | "
        f"{font_stats['ttf_bytes']/1e3:.1f} KB -> {font_stats['woff2_bytes']/1e3:.1f} KB "
        f"(-{font_stats['reduction_pct']}%)\n"
        f"     Assets synced: {diag_files} SVGs, {pdf_files} PDFs"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
