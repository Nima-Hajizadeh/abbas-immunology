#!/usr/bin/env python3
"""
Static RTL Website Generator for Handwritten Immunology Notes.
Reads the shared AST, style_config.json, page_map.json, and glossary.md,
and builds a 100% static, offline-ready, GitHub/Cloudflare Pages-ready site in build/web/.
"""

from __future__ import annotations

import html
import json
import re
import shutil
from pathlib import Path
from typing import Any


ROOT = Path("/Users/nimadexrog/abbas-immunology")
STATE_DIR = ROOT / "project_state"
DIAG_DIR = ROOT / "assets" / "diagrams"
FONTS_DIR = ROOT / "assets" / "fonts"
BUILD_WEB = ROOT / "build" / "web"

PERSIAN_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")


def to_fa_num(n: int | str) -> str:
    return str(n).translate(PERSIAN_DIGITS)


def esc(text: str) -> str:
    return html.escape(text, quote=True)


def format_sci_html(text: str) -> str:
    s = esc(text)
    s = s.replace("⁺", "<sup>+</sup>").replace("⁻", "<sup>−</sup>").replace("₀", "<sub>0</sub>")
    return s


def render_inlines_html(spans: list[Any]) -> str:
    parts: list[str] = []
    cmap = {"m": "c-magenta", "o": "c-orange", "g": "c-teal"}
    for sp in spans:
        txt = sp.text
        if not txt:
            continue
        if sp.is_ltr:
            inner = format_sci_html(txt)
            cls = ["en"]
            if sp.color in cmap:
                cls.append(cmap[sp.color])
            if sp.bold:
                inner = f"<strong>{inner}</strong>"
            if sp.italic:
                inner = f"<em>{inner}</em>"
            parts.append(f'<bdi class="{" ".join(cls)}" dir="ltr">{inner}</bdi>')
            continue

        # Persian/mixed text: highlight arrows and stars cleanly
        tokens = re.split(r"([←⇐→⇒↓↑★])", txt)
        buf: list[str] = []
        for tok in tokens:
            if not tok:
                continue
            if tok in ("←", "⇐", "→", "⇒"):
                buf.append(f'<span class="arr-m">{tok}</span>')
            elif tok in ("↓", "↑", "★"):
                buf.append(f'<span class="arr-o">{tok}</span>')
            else:
                buf.append(format_sci_html(tok))
        inner = "".join(buf)
        if sp.bold:
            inner = f"<strong>{inner}</strong>"
        if sp.italic:
            inner = f"<em>{inner}</em>"
        if sp.color in cmap:
            inner = f'<span class="{cmap[sp.color]}">{inner}</span>'
        parts.append(inner)
    return "".join(parts)


def spans_to_plain(spans: list[Any]) -> str:
    return "".join(sp.text for sp in spans).strip()


def load_scoped_svg(svg_path: Path, prefix: str) -> str:
    """Read SVG and prefix all internal IDs/references so multiple inline SVGs never collide."""
    raw = svg_path.read_text(encoding="utf-8")
    # Remove XML declaration if present
    raw = re.sub(r"<\?xml[^>]*\?>", "", raw).strip()
    # Scope marker/gradient ids (arr-m, arr-o, arr-g, arr-n, etc.)
    ids = set(re.findall(r'id="([^"]+)"', raw))
    for old_id in ids:
        new_id = f"{prefix}_{old_id}"
        raw = raw.replace(f'id="{old_id}"', f'id="{new_id}"')
        raw = raw.replace(f"url(#{old_id})", f"url(#{new_id})")
        raw = raw.replace(f'href="#{old_id}"', f'href="#{new_id}"')
    # Make responsive
    raw = re.sub(r"<svg\s+", '<svg class="diagram-svg" role="img" ', raw, count=1)
    return raw


def parse_glossary_md(path: Path) -> list[dict[str, str]]:
    if not path.exists():
        return []
    entries: list[dict[str, str]] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        s = line.strip()
        if not s.startswith("|"):
            continue
        cells = [c.strip() for c in s.strip("|").split("|")]
        if len(cells) < 2:
            continue
        if cells[0].startswith("---") or "اصطلاح" in cells[0]:
            continue
        en_raw = cells[0].replace("`", "").strip()
        fa_raw = cells[1].replace("`", "").strip()
        note_raw = cells[2].replace("`", "").strip() if len(cells) >= 3 and cells[2] != "—" else ""
        if en_raw:
            entries.append({"en": en_raw, "fa": fa_raw, "note": note_raw})
    entries.sort(key=lambda e: e["en"].lower())
    return entries


def build_css(style: dict[str, Any]) -> str:
    pal = style["palette"]
    boxes = style["boxes"]
    return f"""/* Auto-generated from project_state/style_config.json by scripts/build_all.py */
@font-face {{
  font-family: 'Vazirmatn';
  src: url('./fonts/Vazirmatn-Regular.ttf') format('truetype');
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}}
@font-face {{
  font-family: 'Vazirmatn';
  src: url('./fonts/Vazirmatn-Medium.ttf') format('truetype');
  font-weight: 500;
  font-style: normal;
  font-display: swap;
}}
@font-face {{
  font-family: 'Vazirmatn';
  src: url('./fonts/Vazirmatn-SemiBold.ttf') format('truetype');
  font-weight: 600;
  font-style: normal;
  font-display: swap;
}}
@font-face {{
  font-family: 'Vazirmatn';
  src: url('./fonts/Vazirmatn-Bold.ttf') format('truetype');
  font-weight: 700;
  font-style: normal;
  font-display: swap;
}}

:root {{
  --bg-page: #FAF9F5;
  --bg-surface: #FFFFFF;
  --bg-elevated: #F4F6FB;
  --bg-header: rgba(250, 249, 245, 0.92);

  --heading-main: {pal['heading_main']['hex']};
  --body-text: {pal['body_text']['hex']};
  --accent-magenta: {pal['accent_magenta']['hex']};
  --accent-orange: {pal['accent_orange']['hex']};
  --accent-teal: {pal['accent_teal']['hex']};
  --muted-text: {pal['muted_text']['hex']};
  --border-light: {pal['border_light']['hex']};

  --box-supp-border: {boxes['supplementary']['border']};
  --box-supp-bg: {boxes['supplementary']['bg']};
  --box-supp-title: {boxes['supplementary']['title_color']};

  --box-comp-border: {boxes['comparison']['border']};
  --box-comp-bg: {boxes['comparison']['bg']};
  --box-comp-header-bg: {boxes['comparison']['header_bg']};
  --box-comp-header-text: {boxes['comparison']['header_text']};
  --box-comp-row-alt: {boxes['comparison']['row_alt_bg']};
  --box-comp-title: {boxes['comparison']['title_color']};

  --box-sum-border: {boxes['summary']['border']};
  --box-sum-bg: {boxes['summary']['bg']};
  --box-sum-title: {boxes['summary']['title_color']};

  --box-mnem-border: {boxes['mnemonic']['border']};
  --box-mnem-bg: {boxes['mnemonic']['bg']};
  --box-mnem-title: {boxes['mnemonic']['title_color']};

  --box-rev-border: {boxes['review']['border']};
  --box-rev-bg: {boxes['review']['bg']};
  --box-rev-title: {boxes['review']['title_color']};

  --box-miss-border: {boxes['missing']['border']};
  --box-miss-bg: {boxes['missing']['bg']};
  --box-miss-title: {boxes['missing']['title_color']};

  --highlight-flash: rgba(176, 28, 100, 0.16);
  --shadow-sm: 0 2px 8px rgba(22, 36, 84, 0.05);
  --shadow-md: 0 10px 28px rgba(22, 36, 84, 0.12);
  --font-fa: 'Vazirmatn', 'Tahoma', -apple-system, BlinkMacSystemFont, sans-serif;
  --font-en: 'Helvetica Neue', 'Inter', 'Segoe UI', Arial, sans-serif;
  --topbar-h: 64px;
}}

[data-theme="dark"] {{
  --bg-page: #111520;
  --bg-surface: #181D2B;
  --bg-elevated: #202739;
  --bg-header: rgba(17, 21, 32, 0.92);

  --heading-main: #D7E1FA;
  --body-text: #E2E7F3;
  --accent-magenta: #F062A2;
  --accent-orange: #F28C5E;
  --accent-teal: #3CC6AD;
  --muted-text: #9AA5BE;
  --border-light: #2B344B;

  --box-supp-border: #6F8DE8;
  --box-supp-bg: #1B2338;
  --box-supp-title: #AEC3FA;

  --box-comp-border: #6F8DE8;
  --box-comp-bg: #1A2133;
  --box-comp-header-bg: #25345E;
  --box-comp-header-text: #F4F7FF;
  --box-comp-row-alt: #1F273B;
  --box-comp-title: #AEC3FA;

  --box-sum-border: #3CC6AD;
  --box-sum-bg: #152827;
  --box-sum-title: #6BE0CB;

  --box-mnem-border: #F28C5E;
  --box-mnem-bg: #291E1A;
  --box-mnem-title: #F7AD8B;

  --box-rev-border: #F062A2;
  --box-rev-bg: #2B1825;
  --box-rev-title: #F79AC3;

  --box-miss-border: #6D778E;
  --box-miss-bg: #1F2433;
  --box-miss-title: #B4BED2;

  --highlight-flash: rgba(240, 98, 162, 0.24);
  --shadow-sm: 0 2px 10px rgba(0, 0, 0, 0.35);
  --shadow-md: 0 14px 36px rgba(0, 0, 0, 0.55);
}}

*, *::before, *::after {{ box-sizing: border-box; }}
html {{ scroll-behavior: smooth; scroll-padding-top: calc(var(--topbar-h) + 20px); }}
body {{
  margin: 0;
  font-family: var(--font-fa);
  background: var(--bg-page);
  color: var(--body-text);
  line-height: 1.9;
  font-size: 16px;
  -webkit-font-smoothing: antialiased;
}}

/* Inline scientific & notebook semantic colors */
.en {{
  font-family: var(--font-en);
  font-size: 0.94em;
  font-weight: 500;
  unicode-bidi: isolate;
  padding: 0 1px;
}}
.c-magenta {{ color: var(--accent-magenta); }}
.c-orange {{ color: var(--accent-orange); }}
.c-teal {{ color: var(--accent-teal); }}
.arr-m {{ color: var(--accent-magenta); font-weight: 700; margin: 0 2px; }}
.arr-o {{ color: var(--accent-orange); font-weight: 700; margin: 0 2px; }}

/* Top Bar */
.topbar {{
  position: sticky;
  top: 0;
  z-index: 40;
  background: var(--bg-header);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--border-light);
}}
.topbar-inner {{
  max-width: 1320px;
  margin: 0 auto;
  padding: 10px 20px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}}
.brand-wrap {{
  display: flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
}}
.brand-title {{
  font-size: 1.05rem;
  font-weight: 700;
  color: var(--heading-main);
  text-decoration: none;
  white-space: nowrap;
}}
.brand-sub {{
  font-size: 0.78rem;
  color: var(--muted-text);
  background: var(--bg-elevated);
  border: 1px solid var(--border-light);
  border-radius: 999px;
  padding: 2px 9px;
  white-space: nowrap;
}}

/* Search */
.search-wrap {{
  position: relative;
  flex: 1 1 240px;
  max-width: 340px;
}}
.search-input {{
  width: 100%;
  font-family: var(--font-fa);
  font-size: 0.88rem;
  color: var(--body-text);
  background: var(--bg-surface);
  border: 1px solid var(--border-light);
  border-radius: 10px;
  padding: 7px 12px 7px 36px;
  outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
}}
.search-input:focus {{
  border-color: var(--accent-magenta);
  box-shadow: 0 0 0 3px rgba(176, 28, 100, 0.12);
}}
.search-kbd {{
  position: absolute;
  left: 10px;
  top: 50%;
  transform: translateY(-50%);
  font-family: var(--font-en);
  font-size: 0.72rem;
  color: var(--muted-text);
  border: 1px solid var(--border-light);
  border-radius: 5px;
  padding: 0 5px;
  pointer-events: none;
}}
.search-results {{
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  left: 0;
  background: var(--bg-surface);
  border: 1px solid var(--border-light);
  border-radius: 12px;
  box-shadow: var(--shadow-md);
  max-height: 380px;
  overflow-y: auto;
  z-index: 60;
  display: none;
}}
.search-results.open {{ display: block; }}
.sr-item {{
  display: block;
  width: 100%;
  text-align: right;
  background: transparent;
  border: none;
  border-bottom: 1px solid var(--border-light);
  padding: 10px 14px;
  cursor: pointer;
  font-family: var(--font-fa);
  color: var(--body-text);
}}
.sr-item:last-child {{ border-bottom: none; }}
.sr-item:hover {{ background: var(--bg-elevated); }}
.sr-meta {{
  display: flex;
  justify-content: space-between;
  font-size: 0.74rem;
  color: var(--muted-text);
  margin-bottom: 3px;
}}
.sr-badge {{
  color: var(--accent-magenta);
  font-weight: 600;
}}
.sr-snippet {{
  font-size: 0.85rem;
  line-height: 1.55;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}}
.sr-empty {{
  padding: 16px;
  text-align: center;
  font-size: 0.86rem;
  color: var(--muted-text);
}}

/* Controls */
.controls {{
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}}
.btn, .page-select {{
  font-family: var(--font-fa);
  font-size: 0.82rem;
  font-weight: 500;
  color: var(--body-text);
  background: var(--bg-surface);
  border: 1px solid var(--border-light);
  border-radius: 9px;
  padding: 6px 10px;
  cursor: pointer;
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  transition: border-color 0.15s ease;
  white-space: nowrap;
}}
.btn:hover, .page-select:hover {{
  border-color: var(--accent-magenta);
  background: var(--bg-elevated);
}}
.btn.active {{
  background: var(--accent-magenta);
  color: #FFFFFF;
  border-color: var(--accent-magenta);
}}
.btn-dl {{
  color: var(--heading-main);
  font-weight: 600;
}}
.btn-menu {{ display: none; }}
.page-select {{
  max-width: 175px;
}}

/* Layout */
.layout {{
  max-width: 1320px;
  margin: 0 auto;
  padding: 24px 20px 64px;
  display: grid;
  grid-template-columns: 270px minmax(0, 1fr);
  gap: 28px;
  align-items: start;
}}

/* Sticky Sidebar TOC */
.sidebar {{
  position: sticky;
  top: calc(var(--topbar-h) + 18px);
  max-height: calc(100vh - var(--topbar-h) - 36px);
  overflow-y: auto;
  background: var(--bg-surface);
  border: 1px solid var(--border-light);
  border-radius: 14px;
  padding: 16px 14px;
  box-shadow: var(--shadow-sm);
}}
.toc-header {{
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border-light);
}}
.toc-title {{
  font-size: 0.92rem;
  font-weight: 700;
  color: var(--heading-main);
}}
.toc-close {{ display: none; }}
.toc-list {{
  list-style: none;
  margin: 0;
  padding: 0;
}}
.toc-link {{
  display: block;
  text-decoration: none;
  color: var(--muted-text);
  font-size: 0.84rem;
  line-height: 1.55;
  padding: 5px 10px;
  border-radius: 8px;
  border-right: 2.5px solid transparent;
  transition: border-color 0.14s;
}}
.toc-link:hover {{
  color: var(--heading-main);
  background: var(--bg-elevated);
}}
.toc-link.lvl-1 {{
  font-weight: 700;
  color: var(--body-text);
  margin-top: 6px;
}}
.toc-link.lvl-2 {{
  padding-right: 20px;
  font-size: 0.8rem;
}}
.toc-link.active {{
  color: var(--accent-magenta);
  background: var(--box-rev-bg);
  border-right-color: var(--accent-magenta);
  font-weight: 600;
}}

/* Main Reading Canvas */
.content-card {{
  background: var(--bg-surface);
  border: 1px solid var(--border-light);
  border-radius: 16px;
  padding: 32px 38px 48px;
  box-shadow: var(--shadow-sm);
  min-width: 0;
}}
.hero-banner {{
  background: var(--box-supp-bg);
  border: 1px solid var(--border-light);
  border-right: 4px solid var(--accent-magenta);
  border-radius: 12px;
  padding: 20px 24px;
  margin-bottom: 24px;
}}
.hero-banner h1 {{
  margin: 0 0 6px;
  font-size: 1.65rem;
  color: var(--heading-main);
  border: none;
  padding: 0;
}}
.hero-banner p {{
  margin: 0 0 8px;
  font-size: 0.94rem;
  color: var(--body-text);
}}
.hero-meta {{
  font-size: 0.82rem;
  color: var(--muted-text);
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}}

.mode-banner {{
  display: none;
  background: var(--box-sum-bg);
  border: 1px solid var(--box-sum-border);
  border-radius: 10px;
  padding: 10px 14px;
  margin-bottom: 18px;
  font-size: 0.86rem;
  color: var(--box-sum-title);
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}}
body.quick-review .mode-banner.qr-banner {{ display: flex; }}
body.hide-helpers .mode-banner.hh-banner {{ display: flex; }}

/* Headings */
.sec-h1 {{
  font-size: 1.42rem;
  font-weight: 700;
  color: var(--heading-main);
  margin: 32px 0 14px;
  padding-bottom: 8px;
  border-bottom: 1.5px solid var(--border-light);
}}
.sec-h1 .sec-num {{ color: var(--accent-magenta); margin-left: 6px; }}
.sec-h2 {{
  font-size: 1.18rem;
  font-weight: 700;
  color: var(--heading-main);
  margin: 24px 0 10px;
}}
.sec-h3 {{
  font-size: 1.02rem;
  font-weight: 700;
  color: var(--accent-magenta);
  margin: 18px 0 8px;
}}
.teal-hr {{
  border: none;
  border-top: 2px solid var(--accent-teal);
  margin: 22px 0;
  opacity: 0.7;
}}

/* Handwritten Page Badge */
.hw-marker {{
  display: flex;
  justify-content: flex-end;
  margin: 10px 0 2px;
}}
.hw-badge {{
  font-size: 0.73rem;
  font-weight: 600;
  color: var(--muted-text);
  background: var(--bg-elevated);
  border: 1px solid var(--border-light);
  border-radius: 999px;
  padding: 1px 10px;
  user-select: none;
}}

/* Lists & Paragraphs */
.note-p {{ margin: 8px 0 12px; }}
.note-ul, .note-ol {{
  margin: 8px 0 14px;
  padding-right: 22px;
}}
.note-ul > li, .note-ol > li {{
  margin: 6px 0;
}}
.note-ul > li::marker {{ color: var(--accent-magenta); font-size: 1.05em; }}
.note-ol > li::marker {{ color: var(--accent-magenta); font-weight: 700; }}
.note-sub-ul {{
  margin: 4px 0 6px;
  padding-right: 20px;
  list-style-type: '–  ';
}}
.note-sub-ul > li {{ margin: 4px 0; }}
.note-sub-ul > li::marker {{ color: var(--accent-orange); font-weight: 700; }}

/* Math block */
.math-card {{
  direction: ltr;
  text-align: center;
  margin: 16px auto;
  padding: 12px 20px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-light);
  border-radius: 10px;
  font-family: var(--font-en);
  font-size: 1.12rem;
  font-weight: 700;
  color: var(--accent-magenta);
  width: fit-content;
}}
.frac {{
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  vertical-align: middle;
  margin: 0 5px;
  line-height: 1.15;
}}
.frac-top {{ border-bottom: 1.8px solid currentColor; padding: 0 5px 2px; }}
.frac-bot {{ padding: 2px 5px 0; }}

/* Diagrams */
.diagram-card {{
  margin: 18px 0 22px;
  padding: 14px;
  background: #FFFFFF;
  border: 1px solid var(--border-light);
  border-radius: 12px;
  text-align: center;
  cursor: zoom-in;
  transition: transform 0.15s, box-shadow 0.15s;
  position: relative;
}}
[data-theme="dark"] .diagram-card {{
  background: #F7F8FC;
}}
.diagram-card:hover {{
  box-shadow: var(--shadow-md);
  transform: translateY(-1px);
}}
.diagram-svg {{
  max-width: 100%;
  height: auto;
  display: block;
  margin: 0 auto;
}}
.diagram-caption {{
  margin-top: 10px;
  font-size: 0.84rem;
  color: #5B647A;
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}}
.zoom-pill {{
  font-size: 0.72rem;
  color: #162454;
  background: #EEF2FA;
  border: 1px solid #D0D7E5;
  border-radius: 999px;
  padding: 1px 8px;
}}

/* Permitted Helper & Review Boxes */
.callout {{
  margin: 16px 0 18px;
  padding: 14px 18px;
  border-radius: 11px;
  border: 1px solid var(--border-light);
  border-right-width: 4px;
}}
.callout-title {{
  font-size: 0.94rem;
  font-weight: 700;
  margin-bottom: 8px;
}}
.box-supplementary {{ background: var(--box-supp-bg); border-right-color: var(--box-supp-border); }}
.box-supplementary .callout-title {{ color: var(--box-supp-title); }}
.box-comparison {{ background: var(--box-comp-bg); border-right-color: var(--box-comp-border); }}
.box-comparison .callout-title {{ color: var(--box-comp-title); }}
.box-summary {{ background: var(--box-sum-bg); border-right-color: var(--box-sum-border); }}
.box-summary .callout-title {{ color: var(--box-sum-title); }}
.box-mnemonic {{ background: var(--box-mnem-bg); border-right-color: var(--box-mnem-border); }}
.box-mnemonic .callout-title {{ color: var(--box-mnem-title); }}
.box-review {{ background: var(--box-rev-bg); border-right-color: var(--box-rev-border); }}
.box-review .callout-title {{ color: var(--box-rev-title); }}
.box-missing {{ background: var(--box-miss-bg); border-right-color: var(--box-miss-border); border-style: dashed; border-right-style: solid; }}
.box-missing .callout-title {{ color: var(--box-miss-title); }}

/* Comparison Tables */
.table-scroll {{
  width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  border-radius: 8px;
}}
.comp-table {{
  width: 100%;
  min-width: 560px;
  border-collapse: collapse;
  font-size: 0.89rem;
}}
.comp-table th {{
  background: var(--box-comp-header-bg);
  color: var(--box-comp-header-text);
  font-weight: 700;
  text-align: right;
  padding: 10px 12px;
}}
.comp-table td {{
  padding: 9px 12px;
  border-bottom: 1px solid var(--border-light);
  vertical-align: top;
}}
.comp-table tbody tr:nth-child(even) td {{
  background: var(--box-comp-row-alt);
}}

/* Study Modes */
body.hide-helpers .helper-box {{ display: none !important; }}

body.quick-review .note-p,
body.quick-review .note-ul,
body.quick-review .note-ol,
body.quick-review .math-card,
body.quick-review .diagram-card,
body.quick-review .sec-h3,
body.quick-review .hw-marker,
body.quick-review .box-supplementary,
body.quick-review .box-review {{
  display: none !important;
}}
body.quick-review .box-summary .note-ul,
body.quick-review .box-summary .note-p,
body.quick-review .box-mnemonic .note-ul,
body.quick-review .box-mnemonic .note-p {{
  display: block !important;
}}
body.quick-review .box-summary .note-ul,
body.quick-review .box-mnemonic .note-ul {{
  display: block !important;
}}

/* Search/Jump Flash Highlight */
.flash-hit {{
  animation: flashPulse 1.8s ease;
  border-radius: 8px;
}}
@keyframes flashPulse {{
  0% {{ background-color: var(--highlight-flash); box-shadow: 0 0 0 4px var(--highlight-flash); }}
  100% {{ background-color: transparent; box-shadow: none; }}
}}

/* Modals (Lightbox & Glossary) */
.modal-backdrop {{
  position: fixed;
  inset: 0;
  background: rgba(10, 14, 24, 0.72);
  backdrop-filter: blur(4px);
  z-index: 100;
  display: none;
  align-items: center;
  justify-content: center;
  padding: 20px;
}}
.modal-backdrop.open {{ display: flex; }}
.modal-card {{
  background: var(--bg-surface);
  border: 1px solid var(--border-light);
  border-radius: 16px;
  box-shadow: var(--shadow-md);
  width: 100%;
  max-width: 980px;
  max-height: 90vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}}
.modal-head {{
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 18px;
  border-bottom: 1px solid var(--border-light);
  gap: 10px;
  flex-wrap: wrap;
}}
.modal-title {{
  font-weight: 700;
  font-size: 0.98rem;
  color: var(--heading-main);
}}
.modal-tools {{ display: flex; gap: 6px; align-items: center; }}
.lightbox-body {{
  flex: 1;
  overflow: auto;
  background: #FFFFFF;
  padding: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
}}
.lightbox-stage {{
  transform-origin: center center;
  transition: transform 0.14s ease;
  width: 100%;
  max-width: 860px;
}}
.lightbox-stage svg {{
  width: 100%;
  height: auto;
  display: block;
}}
.glossary-body {{
  padding: 14px 18px 20px;
  overflow-y: auto;
  flex: 1;
}}
.glossary-filter {{
  width: 100%;
  font-family: var(--font-fa);
  font-size: 0.9rem;
  padding: 8px 12px;
  border: 1px solid var(--border-light);
  border-radius: 9px;
  background: var(--bg-page);
  color: var(--body-text);
  margin-bottom: 12px;
  outline: none;
}}
.glossary-grid {{
  display: grid;
  gap: 8px;
}}
.gl-row {{
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid var(--border-light);
  border-radius: 10px;
  background: var(--bg-page);
}}
.gl-en {{
  font-family: var(--font-en);
  font-weight: 700;
  color: var(--heading-main);
  font-size: 0.92rem;
}}
.gl-fa {{ font-size: 0.88rem; color: var(--body-text); }}
.gl-note {{ font-size: 0.78rem; color: var(--muted-text); margin-top: 2px; }}

/* Sidebar Drawer Backdrop (Mobile) */
.drawer-backdrop {{
  position: fixed;
  inset: 0;
  background: rgba(10, 14, 24, 0.5);
  z-index: 45;
  display: none;
}}
.drawer-backdrop.open {{ display: block; }}

@media (max-width: 1024px) {{
  .layout {{
    grid-template-columns: 1fr;
    padding: 16px 14px 48px;
  }}
  .btn-menu {{ display: inline-flex; }}
  .toc-close {{ display: inline-flex; }}
  .sidebar {{
    position: fixed;
    top: 0;
    right: -320px;
    bottom: 0;
    width: 290px;
    max-height: 100vh;
    z-index: 50;
    border-radius: 0;
    transition: right 0.22s ease;
  }}
  .sidebar.open {{ right: 0; }}
  .content-card {{ padding: 20px 16px 36px; }}
  .brand-sub {{ display: none; }}
}}

@media (max-width: 600px) {{
  body {{ font-size: 15px; }}
  .topbar-inner {{ padding: 8px 12px; gap: 6px; }}
  .search-wrap {{ order: 2; flex: 1 1 100%; max-width: 100%; }}
  .controls {{
    order: 3;
    flex: 1 1 100%;
    flex-wrap: nowrap;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
    padding-bottom: 2px;
  }}
  .controls::-webkit-scrollbar {{ display: none; }}
  .page-select {{ max-width: 145px; flex: 0 0 auto; }}
  .hero-banner h1 {{ font-size: 1.35rem; }}
}}
"""


APP_JS = r"""/* Interactive Study Features — 100% Vanilla JS, Offline & Online Ready */
(function () {
  'use strict';

  // 1. Persian + English Normalization for Instant Search
  function normalizeText(str) {
    if (!str) return '';
    return str
      .toLowerCase()
      .replace(/[يیى]/g, 'ی')
      .replace(/[كک]/g, 'ک')
      .replace(/ة/g, 'ه')
      .replace(/[أإآ]/g, 'ا')
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/⁺/g, '+')
      .replace(/⁻/g, '-')
      .replace(/₀/g, '0')
      .replace(/\u200c/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function flashElement(el) {
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove('flash-hit');
    void el.offsetWidth;
    el.classList.add('flash-hit');
  }

  // 2. Theme Toggle (Light / Dark Mode)
  const themeBtn = document.getElementById('btn-theme');
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    if (themeBtn) {
      themeBtn.textContent = theme === 'dark' ? '☀️ روز' : '🌙 شب';
      themeBtn.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
    }
    try { localStorage.setItem('immu_theme', theme); } catch (_) {}
  }
  let savedTheme = 'light';
  try { savedTheme = localStorage.getItem('immu_theme') || 'light'; } catch (_) {}
  applyTheme(savedTheme);
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme') || 'light';
      applyTheme(cur === 'dark' ? 'light' : 'dark');
    });
  }

  // 3. Study Mode Toggles (Hide Helpers & Quick Review Mode)
  const btnHelpers = document.getElementById('btn-hide-helpers');
  const btnQuick = document.getElementById('btn-quick-review');
  const exitQrBtn = document.getElementById('btn-exit-qr');
  const exitHhBtn = document.getElementById('btn-exit-hh');

  function setHideHelpers(on) {
    if (on) setQuickReview(false);
    document.body.classList.toggle('hide-helpers', on);
    if (btnHelpers) {
      btnHelpers.classList.toggle('active', on);
      btnHelpers.textContent = on ? '📝 فقط جزوه خودم' : '📚 جزوه + تکمیلی';
      btnHelpers.setAttribute('aria-pressed', String(on));
    }
  }
  function setQuickReview(on) {
    if (on) setHideHelpers(false);
    document.body.classList.toggle('quick-review', on);
    if (btnQuick) {
      btnQuick.classList.toggle('active', on);
      btnQuick.setAttribute('aria-pressed', String(on));
    }
  }
  if (btnHelpers) btnHelpers.addEventListener('click', () => setHideHelpers(!document.body.classList.contains('hide-helpers')));
  if (btnQuick) btnQuick.addEventListener('click', () => setQuickReview(!document.body.classList.contains('quick-review')));
  if (exitQrBtn) exitQrBtn.addEventListener('click', () => setQuickReview(false));
  if (exitHhBtn) exitHhBtn.addEventListener('click', () => setHideHelpers(false));

  // 4. Mobile Sidebar TOC Drawer + Scroll Spy
  const sidebar = document.getElementById('sidebar');
  const drawerBg = document.getElementById('drawer-backdrop');
  const btnMenu = document.getElementById('btn-menu');
  const btnTocClose = document.getElementById('btn-toc-close');

  function toggleDrawer(open) {
    if (!sidebar || !drawerBg) return;
    sidebar.classList.toggle('open', open);
    drawerBg.classList.toggle('open', open);
  }
  if (btnMenu) btnMenu.addEventListener('click', () => toggleDrawer(true));
  if (btnTocClose) btnTocClose.addEventListener('click', () => toggleDrawer(false));
  if (drawerBg) drawerBg.addEventListener('click', () => toggleDrawer(false));

  const tocLinks = Array.from(document.querySelectorAll('.toc-link'));
  tocLinks.forEach((a) => {
    a.addEventListener('click', () => toggleDrawer(false));
  });

  const headings = tocLinks
    .map((a) => document.getElementById(a.getAttribute('href').slice(1)))
    .filter(Boolean);

  function updateScrollSpy() {
    if (!headings.length) return;
    const y = window.scrollY + 120;
    let activeId = headings[0].id;
    for (const h of headings) {
      if (h.offsetTop <= y) activeId = h.id;
      else break;
    }
    tocLinks.forEach((a) => {
      a.classList.toggle('active', a.getAttribute('href') === '#' + activeId);
    });
  }
  window.addEventListener('scroll', updateScrollSpy, { passive: true });
  updateScrollSpy();

  // 5. Jump to Handwritten Page
  const pageSelect = document.getElementById('page-jump');
  if (pageSelect) {
    pageSelect.addEventListener('change', () => {
      const val = pageSelect.value;
      if (!val) return;
      // Exit quick review if hidden
      if (document.body.classList.contains('quick-review')) setQuickReview(false);
      const target = document.getElementById('hw-page-' + val);
      if (target) flashElement(target);
      pageSelect.selectedIndex = 0;
    });
  }

  // 6. Instant Search (uses inline window.__SEARCH_INDEX__ or fetches ./search_index.json)
  let searchData = Array.isArray(window.__SEARCH_INDEX__) ? window.__SEARCH_INDEX__ : [];
  if (!searchData.length && window.location.protocol !== 'file:') {
    fetch('./search_index.json')
      .then((r) => r.json())
      .then((d) => { searchData = d; })
      .catch(() => {});
  }
  const normIndex = () => searchData.map((item) => ({
    item,
    hay: normalizeText(item.title + ' ' + item.text),
    compactHay: normalizeText(item.title + ' ' + item.text).replace(/\s+/g, ''),
  }));
  let prepared = null;

  const searchInput = document.getElementById('search-input');
  const searchResults = document.getElementById('search-results');

  function renderSearch(query) {
    if (!searchResults) return;
    const q = normalizeText(query);
    if (!q) {
      searchResults.classList.remove('open');
      searchResults.innerHTML = '';
      return;
    }
    if (!prepared || prepared.length !== searchData.length) prepared = normIndex();
    const qCompact = q.replace(/\s+/g, '');
    const tokens = q.split(' ').filter(Boolean);

    const hits = [];
    for (const entry of prepared) {
      const allMatch = tokens.every((t) => entry.hay.includes(t)) || (qCompact.length >= 2 && entry.compactHay.includes(qCompact));
      if (allMatch) {
        hits.push(entry.item);
        if (hits.length >= 16) break;
      }
    }

    if (!hits.length) {
      searchResults.innerHTML = '<div class="sr-empty">موردی پیدا نشد.</div>';
      searchResults.classList.add('open');
      return;
    }

    searchResults.innerHTML = hits
      .map((h) => {
        const pg = h.page ? `ص ${h.page_fa || h.page}` : 'واژه‌نامه';
        return `<button type="button" class="sr-item" data-target="${h.id}">
          <div class="sr-meta"><span class="sr-badge">${h.kind}</span><span>${pg}</span></div>
          <div class="sr-snippet">${h.snippet}</div>
        </button>`;
      })
      .join('');
    searchResults.classList.add('open');
  }

  if (searchInput && searchResults) {
    searchInput.addEventListener('input', (e) => renderSearch(e.target.value));
    searchResults.addEventListener('click', (e) => {
      const btn = e.target.closest('.sr-item');
      if (!btn) return;
      const id = btn.getAttribute('data-target');
      searchResults.classList.remove('open');
      if (document.body.classList.contains('quick-review')) setQuickReview(false);
      const target = document.getElementById(id);
      if (target) flashElement(target);
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.search-wrap')) searchResults.classList.remove('open');
    });
  }

  // Keyboard shortcuts: / or Ctrl/Cmd+K -> Search; Esc -> close modals/search
  document.addEventListener('keydown', (e) => {
    if ((e.key === '/' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) && document.activeElement !== searchInput) {
      if (e.key === '/' && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
      e.preventDefault();
      if (searchInput) searchInput.focus();
    } else if (e.key === 'Escape') {
      if (searchResults) searchResults.classList.remove('open');
      closeLightbox();
      closeGlossary();
      toggleDrawer(false);
    }
  });

  // 7. Interactive SVG Lightbox with Zoom
  const lbModal = document.getElementById('lightbox-modal');
  const lbTitle = document.getElementById('lightbox-title');
  const lbStage = document.getElementById('lightbox-stage');
  const lbZoomIn = document.getElementById('lb-zoom-in');
  const lbZoomOut = document.getElementById('lb-zoom-out');
  const lbZoomReset = document.getElementById('lb-zoom-reset');
  const lbClose = document.getElementById('lb-close');
  let zoomLevel = 1;

  function applyZoom() {
    if (!lbStage) return;
    lbStage.style.transform = `scale(${zoomLevel.toFixed(2)})`;
    if (lbZoomReset) lbZoomReset.textContent = Math.round(zoomLevel * 100) + '%';
  }
  function openLightbox(card) {
    if (!lbModal || !lbStage) return;
    const svg = card.querySelector('svg');
    const cap = card.getAttribute('data-caption') || 'نمودار';
    if (!svg) return;
    lbStage.innerHTML = '';
    lbStage.appendChild(svg.cloneNode(true));
    if (lbTitle) lbTitle.textContent = cap;
    zoomLevel = 1;
    applyZoom();
    lbModal.classList.add('open');
  }
  function closeLightbox() {
    if (lbModal) lbModal.classList.remove('open');
  }

  document.querySelectorAll('.diagram-card').forEach((card) => {
    card.addEventListener('click', () => openLightbox(card));
  });
  if (lbZoomIn) lbZoomIn.addEventListener('click', () => { zoomLevel = Math.min(2.6, zoomLevel + 0.25); applyZoom(); });
  if (lbZoomOut) lbZoomOut.addEventListener('click', () => { zoomLevel = Math.max(0.6, zoomLevel - 0.25); applyZoom(); });
  if (lbZoomReset) lbZoomReset.addEventListener('click', () => { zoomLevel = 1; applyZoom(); });
  if (lbClose) lbClose.addEventListener('click', closeLightbox);
  if (lbModal) {
    lbModal.addEventListener('click', (e) => { if (e.target === lbModal) closeLightbox(); });
    lbModal.addEventListener('wheel', (e) => {
      if (!lbModal.classList.contains('open')) return;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        zoomLevel = Math.max(0.6, Math.min(2.6, zoomLevel + (e.deltaY < 0 ? 0.15 : -0.15)));
        applyZoom();
      }
    }, { passive: false });
  }

  // 8. Glossary Modal
  const glModal = document.getElementById('glossary-modal');
  const btnGl = document.getElementById('btn-glossary');
  const glClose = document.getElementById('gl-close');
  const glFilter = document.getElementById('glossary-filter');

  function closeGlossary() {
    if (glModal) glModal.classList.remove('open');
  }
  if (btnGl && glModal) {
    btnGl.addEventListener('click', () => {
      glModal.classList.add('open');
      if (glFilter) { glFilter.value = ''; filterGlossary(''); glFilter.focus(); }
    });
  }
  if (glClose) glClose.addEventListener('click', closeGlossary);
  if (glModal) glModal.addEventListener('click', (e) => { if (e.target === glModal) closeGlossary(); });

  function filterGlossary(q) {
    const nq = normalizeText(q);
    document.querySelectorAll('.gl-row').forEach((row) => {
      const hay = normalizeText(row.getAttribute('data-hay') || '');
      row.style.display = (!nq || hay.includes(nq)) ? 'flex' : 'none';
    });
  }
  if (glFilter) glFilter.addEventListener('input', (e) => filterGlossary(e.target.value));
  document.querySelectorAll('.gl-jump').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tid = btn.getAttribute('data-target');
      closeGlossary();
      if (document.body.classList.contains('quick-review')) setQuickReview(false);
      const target = document.getElementById(tid);
      if (target) flashElement(target);
    });
  });
})();
"""


def build_web(
    stream: list[Any],
    style: dict[str, Any],
    page_map: dict[str, Any],
    pdf_path: Path,
    docx_path: Path,
) -> Path:
    assets_dir = BUILD_WEB / "assets"
    web_fonts = assets_dir / "fonts"
    web_diags = assets_dir / "diagrams"
    web_dl = BUILD_WEB / "downloads"
    for d in (BUILD_WEB, assets_dir, web_fonts, web_diags, web_dl):
        d.mkdir(parents=True, exist_ok=True)

    # Copy local Vazirmatn fonts for 100% offline & cross-platform typography
    for fname in ("Vazirmatn-Regular.ttf", "Vazirmatn-Medium.ttf", "Vazirmatn-SemiBold.ttf", "Vazirmatn-Bold.ttf"):
        src = FONTS_DIR / fname
        if src.exists():
            shutil.copy2(src, web_fonts / fname)

    # Copy PDF & Word downloads
    if pdf_path.exists():
        shutil.copy2(pdf_path, web_dl / "immunology_notes.pdf")
    if docx_path.exists():
        shutil.copy2(docx_path, web_dl / "immunology_notes.docx")

    # Render blocks to HTML + build TOC + Search Index
    toc_items: list[dict[str, Any]] = []
    search_index: list[dict[str, Any]] = []
    body_parts: list[str] = []
    block_seq = [0]
    fig_seq = [0]
    sec_num = [0]
    seen_hw_pages: set[int] = set()

    def next_id(prefix: str = "blk") -> str:
        block_seq[0] += 1
        return f"{prefix}-{block_seq[0]:04d}"

    def add_search(elem_id: str, kind: str, title: str, text: str, page: int):
        clean_snip = esc(text[:160] + ("…" if len(text) > 160 else ""))
        search_index.append(
            {
                "id": elem_id,
                "kind": kind,
                "title": title,
                "text": text,
                "snippet": clean_snip,
                "page": page,
                "page_fa": to_fa_num(page) if page else "",
            }
        )

    def render_blocks_html(blocks: list[Any], inside_box: bool = False) -> str:
        out: list[str] = []
        for blk in blocks:
            k = blk.kind
            d = blk.data
            pg = blk.page

            if k == "page_marker":
                pnum = d["page"]
                if pnum not in seen_hw_pages:
                    seen_hw_pages.add(pnum)
                    out.append(
                        f'<div class="hw-marker" id="hw-page-{pnum}">'
                        f'<span class="hw-badge" title="صفحه {to_fa_num(pnum)} جزوه دست‌نویس">ص {to_fa_num(pnum)}</span>'
                        f"</div>"
                    )
                continue

            if k == "h1":
                sec_num[0] += 1
                eid = next_id("sec")
                toc_items.append({"id": eid, "level": 1, "label": d["plain"], "num": to_fa_num(sec_num[0])})
                out.append(f'<h2 class="sec-h1" id="{eid}"><span class="sec-num">{to_fa_num(sec_num[0])}.</span> {render_inlines_html(d["spans"])}</h2>')
                add_search(eid, "سرفصل اصلی", d["plain"], d["plain"], pg)
                continue

            if k == "h2":
                eid = next_id("sub")
                toc_items.append({"id": eid, "level": 2, "label": d["plain"], "num": ""})
                out.append(f'<h3 class="sec-h2" id="{eid}">{render_inlines_html(d["spans"])}</h3>')
                add_search(eid, "زیربخش", d["plain"], d["plain"], pg)
                continue

            if k == "h3":
                eid = next_id("sub3")
                out.append(f'<h4 class="sec-h3" id="{eid}">{render_inlines_html(d["spans"])}</h4>')
                add_search(eid, "تیتر فرعی", d["plain"], d["plain"], pg)
                continue

            if k == "hr":
                out.append('<hr class="teal-hr">')
                continue

            if k == "p":
                eid = next_id("p")
                plain = spans_to_plain(d)
                out.append(f'<p class="note-p" id="{eid}">{render_inlines_html(d)}</p>')
                if plain:
                    add_search(eid, "متن جزوه", "", plain, pg)
                continue

            if k == "math":
                eid = next_id("math")
                if "CD4" in d and "CD8" in d:
                    math_html = (
                        '<span class="frac"><span class="frac-top">CD4<sup>+</sup></span>'
                        '<span class="frac-bot">CD8<sup>+</sup></span></span>'
                        ' Ratio = '
                        '<span class="frac"><span class="frac-top">2</span>'
                        '<span class="frac-bot">1</span></span>'
                    )
                    plain_m = "CD4+/CD8+ Ratio = 2/1"
                else:
                    math_html = esc(d)
                    plain_m = d
                out.append(f'<div class="math-card" id="{eid}">{math_html}</div>')
                add_search(eid, "نسبت / فرمول", plain_m, plain_m, pg)
                continue

            if k in ("ul", "ol"):
                tag = "ul" if k == "ul" else "ol"
                cls = "note-ul" if k == "ul" else "note-ol"
                li_parts: list[str] = []
                for it in d:
                    eid = next_id("li")
                    plain = spans_to_plain(it["spans"])
                    sub_html = ""
                    if it["subitems"]:
                        subs = []
                        sub_plains = []
                        for sub in it["subitems"]:
                            subs.append(f"<li>{render_inlines_html(sub)}</li>")
                            sub_plains.append(spans_to_plain(sub))
                        sub_html = f'<ul class="note-sub-ul">{"".join(subs)}</ul>'
                        plain = plain + " — " + " | ".join(sub_plains)
                    li_parts.append(f'<li id="{eid}">{render_inlines_html(it["spans"])}{sub_html}</li>')
                    if not inside_box and plain:
                        add_search(eid, "نکته جزوه", "", plain, pg)
                out.append(f'<{tag} class="{cls}">{"".join(li_parts)}</{tag}>')
                continue

            if k == "figure":
                fig_seq[0] += 1
                fnum = fig_seq[0]
                eid = next_id("fig")
                rel_base = d["path"]
                svg_src = (ROOT / f"{rel_base}.svg").resolve()
                if svg_src.exists():
                    shutil.copy2(svg_src, web_diags / svg_src.name)
                    svg_inline = load_scoped_svg(svg_src, f"f{fnum}")
                else:
                    svg_inline = ""
                cap_html = render_inlines_html(d["caption"])
                cap_plain = f"شکل {to_fa_num(fnum)}: {d['caption_plain']}"
                out.append(
                    f'<figure class="diagram-card" id="{eid}" data-caption="{esc(cap_plain)}" tabindex="0" title="برای بزرگ‌نمایی کلیک کنید">'
                    f"{svg_inline}"
                    f'<figcaption class="diagram-caption"><strong>شکل {to_fa_num(fnum)}:</strong> {cap_html} '
                    f'<span class="zoom-pill">🔍 بزرگ‌نمایی</span></figcaption>'
                    f"</figure>"
                )
                add_search(eid, "نمودار", cap_plain, cap_plain, pg)
                continue

            if k == "box":
                btype = d["box_type"]
                eid = next_id("box")
                is_helper = btype in ("supplementary", "comparison", "summary", "mnemonic")
                hcls = " helper-box" if is_helper else ""
                title_html = render_inlines_html(d["title"])
                if d["is_table"]:
                    th_html = "".join(f"<th>{render_inlines_html(h)}</th>" for h in d["header"])
                    tr_list = []
                    row_plains = [d["title_plain"]]
                    for r in d["rows"]:
                        tds = "".join(f"<td>{render_inlines_html(c)}</td>" for c in r)
                        tr_list.append(f"<tr>{tds}</tr>")
                        row_plains.append(" | ".join(spans_to_plain(c) for c in r))
                    inner = (
                        f'<div class="table-scroll"><table class="comp-table">'
                        f"<thead><tr>{th_html}</tr></thead>"
                        f'<tbody>{"".join(tr_list)}</tbody>'
                        f"</table></div>"
                    )
                    add_search(eid, "جدول مقایسه", d["title_plain"], " — ".join(row_plains), pg)
                else:
                    inner = render_blocks_html(d["blocks"], inside_box=True)
                    plain_box = d["title_plain"] + " — " + " ".join(
                        spans_to_plain(b.data) if b.kind == "p" else (
                            " ".join(spans_to_plain(it["spans"]) for it in b.data) if b.kind in ("ul", "ol") else ""
                        )
                        for b in d["blocks"]
                    )
                    kind_fa = {
                        "supplementary": "تکمیلی",
                        "summary": "جمع‌بندی",
                        "mnemonic": "سرنخ حافظه",
                        "review": "بازبینی علمی",
                        "missing": "جای خالی",
                    }.get(btype, "باکس")
                    add_search(eid, kind_fa, d["title_plain"], plain_box, pg)

                out.append(
                    f'<section class="callout box-{btype}{hcls}" id="{eid}">'
                    f'<div class="callout-title">{title_html}</div>'
                    f"{inner}"
                    f"</section>"
                )
                continue
        return "\n".join(out)

    body_html = render_blocks_html(stream)

    # Ensure every page in page_map has a jump target (for stitched pages, bind to nearest page)
    pages_meta = page_map.get("pages", {})
    pages_sorted = sorted((int(k), v) for k, v in pages_meta.items())
    pages_done = [p for p, v in pages_sorted if v.get("status") == "processed"]
    page_range_fa = f"صفحات {to_fa_num(min(pages_done))} تا {to_fa_num(max(pages_done))}" if pages_done else "—"

    page_options = ['<option value="">برو به صفحه دست‌نویس...</option>']
    for pnum, info in pages_sorted:
        st = " [جاافتاده]" if info.get("status") == "missing" else ""
        short_topic = info.get("topic", "").split("—")[0].strip()[:36]
        page_options.append(f'<option value="{pnum}">ص {to_fa_num(pnum)} — {esc(short_topic)}{st}</option>')

    # Build Glossary with automatic link to first occurrence in search_index
    glossary = parse_glossary_md(STATE_DIR / "glossary.md")
    glossary_rows_html: list[str] = []
    for entry in glossary:
        en = entry["en"]
        fa = entry["fa"]
        note = entry["note"]
        # Match primary English token before '(' or '/'
        key_token = re.split(r"[\(/,]", en)[0].strip().lower()
        target_id = ""
        target_page = 0
        for item in search_index:
            if key_token and key_token in (item["title"] + " " + item["text"]).lower():
                target_id = item["id"]
                target_page = item["page"]
                break
        if target_id:
            add_search(target_id, "واژه‌نامه", en, f"{en} — {fa} {note}".strip(), target_page)
        jump_btn = (
            f'<button type="button" class="btn gl-jump" data-target="{target_id}">ص {to_fa_num(target_page)} ←</button>'
            if target_id
            else ""
        )
        note_html = f'<div class="gl-note">{esc(note)}</div>' if note else ""
        hay = esc(f"{en} {fa} {note}")
        glossary_rows_html.append(
            f'<div class="gl-row" data-hay="{hay}">'
            f'<div><div class="gl-en" dir="ltr">{format_sci_html(en)}</div>'
            f'<div class="gl-fa">{esc(fa)}</div>{note_html}</div>'
            f"{jump_btn}"
            f"</div>"
        )

    # Sidebar TOC HTML
    toc_html = "\n".join(
        f'<li><a class="toc-link lvl-{t["level"]}" href="#{t["id"]}">'
        f'{(t["num"] + ". ") if t["num"] else ""}{esc(t["label"])}</a></li>'
        for t in toc_items
    )

    # Write CSS, JS, Search JSON & offline JS mirror
    (assets_dir / "style.css").write_text(build_css(style), encoding="utf-8")
    (assets_dir / "app.js").write_text(APP_JS, encoding="utf-8")
    search_json = json.dumps(search_index, ensure_ascii=False, indent=2)
    (BUILD_WEB / "search_index.json").write_text(search_json, encoding="utf-8")
    (assets_dir / "search_data.js").write_text(f"window.__SEARCH_INDEX__ = {search_json};\n", encoding="utf-8")

    index_html = f"""<!DOCTYPE html>
<html lang="fa" dir="rtl" data-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{esc(style['project_title_fa'])} — نسخه وب تعاملی</title>
  <meta name="description" content="{esc(style['project_subtitle_fa'])}">
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%23162454'/%3E%3Cpath d='M32 34v18M32 34L17 16M32 34l15-18' stroke='%23F062A2' stroke-width='6' stroke-linecap='round' fill='none'/%3E%3C/svg%3E">
  <link rel="stylesheet" href="./assets/style.css">
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <button type="button" class="btn btn-menu" id="btn-menu" aria-label="فهرست مطالب">☰ فهرست</button>
      <div class="brand-wrap">
        <a class="brand-title" href="#top">{esc(style['project_title_fa'])}</a>
        <span class="brand-sub">{page_range_fa}</span>
        <a class="btn" href="../" title="بازگشت به وب‌اپ ایمونولوژی ابولعباس">🏠 ابولعباس</a>
      </div>

      <div class="search-wrap">
        <input type="search" id="search-input" class="search-input" placeholder="جستجوی فارسی یا انگلیسی..." autocomplete="off" aria-label="جستجو در جزوه">
        <span class="search-kbd">/</span>
        <div class="search-results" id="search-results" role="listbox"></div>
      </div>

      <div class="controls">
        <select id="page-jump" class="page-select" aria-label="پرش به صفحه دست‌نویس">
          {"".join(page_options)}
        </select>
        <button type="button" class="btn" id="btn-hide-helpers" aria-pressed="false" title="مخفی یا نمایش ۴ نوع باکس تکمیلی">📚 جزوه + تکمیلی</button>
        <button type="button" class="btn" id="btn-quick-review" aria-pressed="false" title="فقط تیترها، جمع‌بندی‌ها، جداول و سرنخ‌های حافظه">⚡ مرور شب امتحان</button>
        <button type="button" class="btn" id="btn-glossary" title="مرور الفبایی اصطلاحات انگلیسی">📖 واژه‌نامه</button>
        <a class="btn btn-dl" href="./downloads/immunology_notes.pdf" download>⬇ PDF</a>
        <a class="btn btn-dl" href="./downloads/immunology_notes.docx" download>⬇ Word</a>
        <button type="button" class="btn" id="btn-theme" aria-pressed="false" title="تغییر حالت روز و شب">🌙 شب</button>
      </div>
    </div>
  </header>

  <div class="drawer-backdrop" id="drawer-backdrop"></div>

  <div class="layout" id="top">
    <aside class="sidebar" id="sidebar" aria-label="فهرست مطالب">
      <div class="toc-header">
        <span class="toc-title">فهرست مطالب</span>
        <button type="button" class="btn toc-close" id="btn-toc-close" aria-label="بستن فهرست">✕</button>
      </div>
      <ul class="toc-list">
        {toc_html}
      </ul>
    </aside>

    <main class="content-card">
      <section class="hero-banner">
        <h1>{esc(style['project_title_fa'])}</h1>
        <p>{esc(style['project_subtitle_fa'])}</p>
        <div class="hero-meta">
          <span>پوشش دست‌نویس: <strong>{page_range_fa}</strong></span>
          <span>•</span>
          <span>خروجی همگام <bdi class="en" dir="ltr">LaTeX / PDF / Word / Web</bdi></span>
          <span>•</span>
          <span>{to_fa_num(fig_seq[0])} نمودار برداری تعاملی</span>
        </div>
      </section>

      <div class="mode-banner qr-banner">
        <span>⚡ <strong>حالت مرور سریع شب امتحان فعال است:</strong> فقط سرفصل‌ها، جدول‌های مقایسه، جمع‌بندی‌ها و سرنخ‌های حافظه نمایش داده می‌شوند.</span>
        <button type="button" class="btn" id="btn-exit-qr">بازگشت به متن کامل</button>
      </div>
      <div class="mode-banner hh-banner">
        <span>📝 <strong>نمایش فقط متن جزوه دست‌نویس:</strong> ۴ نوع باکس کمکی (تکمیلی، جدول مقایسه، جمع‌بندی و سرنخ حافظه) مخفی شده‌اند.</span>
        <button type="button" class="btn" id="btn-exit-hh">نمایش باکس‌های تکمیلی</button>
      </div>

      {body_html}
    </main>
  </div>

  <!-- Interactive SVG Zoom Lightbox -->
  <div class="modal-backdrop" id="lightbox-modal" role="dialog" aria-modal="true" aria-labelledby="lightbox-title">
    <div class="modal-card">
      <div class="modal-head">
        <span class="modal-title" id="lightbox-title">نمودار</span>
        <div class="modal-tools">
          <button type="button" class="btn" id="lb-zoom-out">− کوچک‌نمایی</button>
          <button type="button" class="btn" id="lb-zoom-reset">100%</button>
          <button type="button" class="btn" id="lb-zoom-in">+ بزرگ‌نمایی</button>
          <button type="button" class="btn" id="lb-close">✕ بستن</button>
        </div>
      </div>
      <div class="lightbox-body">
        <div class="lightbox-stage" id="lightbox-stage"></div>
      </div>
    </div>
  </div>

  <!-- Alphabetical Glossary Modal -->
  <div class="modal-backdrop" id="glossary-modal" role="dialog" aria-modal="true" aria-labelledby="gl-title">
    <div class="modal-card">
      <div class="modal-head">
        <span class="modal-title" id="gl-title">📖 واژه‌نامه الفبایی اصطلاحات ایمونولوژی ({to_fa_num(len(glossary))} اصطلاح)</span>
        <button type="button" class="btn" id="gl-close">✕ بستن</button>
      </div>
      <div class="glossary-body">
        <input type="search" id="glossary-filter" class="glossary-filter" placeholder="فیلتر سریع اصطلاحات (فارسی یا انگلیسی)...">
        <div class="glossary-grid">
          {"".join(glossary_rows_html)}
        </div>
      </div>
    </div>
  </div>

  <script src="./assets/search_data.js"></script>
  <script src="./assets/app.js"></script>
</body>
</html>
"""

    index_path = BUILD_WEB / "index.html"
    index_path.write_text(index_html, encoding="utf-8")
    print(
        f"[Web] Built successfully -> {index_path} "
        f"(entries indexed: {len(search_index)} | glossary: {len(glossary)} | diagrams: {fig_seq[0]})"
    )
    return index_path
