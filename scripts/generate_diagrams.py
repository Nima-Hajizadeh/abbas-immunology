#!/usr/bin/env python3
"""
Generate clean, notebook-color-matched Level-1 Vector SVG diagrams for the
handwritten Immunology Notes and render each SVG to:
  - Vector PDF (for infinite-resolution LaTeX embedding)
  - 300 DPI PNG (for crisp Word embedding)
using Playwright Chromium with local Vazirmatn fonts for 100% accurate Persian shaping.
"""

import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path("/Users/nimadexrog/abbas-immunology")
DIAG_DIR = ROOT / "assets" / "diagrams"
FONTS_DIR = ROOT / "assets" / "fonts"
DIAG_DIR.mkdir(parents=True, exist_ok=True)

# Palette synced with project_state/style_config.json
NAVY = "#162454"
BODY = "#1A2240"
MAGENTA = "#B01C64"
ORANGE = "#B84617"
TEAL = "#147462"
MUTED = "#5B647A"
BORDER = "#D0D7E5"

NAVY_BG = "#F2F4FA"
MAGENTA_BG = "#FDF2F7"
ORANGE_BG = "#FDF5F0"
TEAL_BG = "#EFF8F5"

FONT_STYLE = """
  <style>
    .fa { font-family: 'Vazirmatn', 'Tahoma', sans-serif; direction: rtl; unicode-bidi: isolate; }
    .en { font-family: 'Helvetica Neue', 'Arial', 'Vazirmatn', sans-serif; direction: ltr; unicode-bidi: isolate; }
    .title { font-weight: 700; font-size: 15px; fill: #162454; }
    .sub { font-weight: 500; font-size: 13px; fill: #1A2240; }
    .small { font-weight: 500; font-size: 12px; fill: #5B647A; }
    .badge-m { font-weight: 700; font-size: 13px; fill: #B01C64; }
    .badge-o { font-weight: 700; font-size: 13px; fill: #B84617; }
    .badge-g { font-weight: 700; font-size: 13px; fill: #147462; }
  </style>
  <defs>
    <marker id="arr-m" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#B01C64"/>
    </marker>
    <marker id="arr-o" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#B84617"/>
    </marker>
    <marker id="arr-g" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#147462"/>
    </marker>
    <marker id="arr-n" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#162454"/>
    </marker>
  </defs>
"""


def wrap_svg(w: int, h: int, inner: str) -> str:
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">
  <rect x="0" y="0" width="{w}" height="{h}" fill="#FFFFFF" rx="10"/>
  {FONT_STYLE}
  {inner}
</svg>'''


def make_diagrams() -> dict[str, tuple[int, int, str]]:
    diagrams: dict[str, tuple[int, int, str]] = {}

    # 1. fig_p001_01_hsc_lineages (LTR tree matching p.1 layout cleanly)
    w, h = 760, 415
    myeloid_items = [
        ("نوتروفیل‌ها (Neutrophils)", True),
        ("مونوسیت‌ها (Monocytes)", True),
        ("ماکروفاژها (Macrophages)", True),
        ("Mast cells", False),
        ("Basophils", False),
        ("Eosinophils", False),
        ("Dendritic cells", False),
    ]
    lymphoid_items = [
        "B Lymphocytes",
        "T Lymphocytes",
        "NK Cells",
    ]
    parts = [
        # Root HSCs
        f'<rect x="24" y="175" width="115" height="50" rx="10" fill="{MAGENTA_BG}" stroke="{MAGENTA}" stroke-width="2"/>',
        f'<text x="81.5" y="205" text-anchor="middle" class="en badge-m" style="font-size:16px">HSCs</text>',
        # Branch to Myeloid & Lymphoid
        f'<path d="M 139 192 L 175 192 L 175 130 L 214 130" fill="none" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        f'<path d="M 139 208 L 175 208 L 175 340 L 214 340" fill="none" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        # Myeloid Box
        f'<rect x="220" y="106" width="165" height="48" rx="9" fill="{NAVY_BG}" stroke="{NAVY}" stroke-width="1.8"/>',
        f'<text x="302.5" y="135" text-anchor="middle" class="en title" style="font-size:15px">Myeloid Lineage</text>',
        # Lymphoid Box
        f'<rect x="220" y="316" width="165" height="48" rx="9" fill="{NAVY_BG}" stroke="{NAVY}" stroke-width="1.8"/>',
        f'<text x="302.5" y="345" text-anchor="middle" class="en title" style="font-size:15px">Lymphoid Lineage</text>',
    ]
    # Myeloid leaves
    y0 = 22
    step = 38
    spine_x = 420
    parts.append(f'<line x1="385" y1="130" x2="{spine_x}" y2="130" stroke="{MAGENTA}" stroke-width="2"/>')
    parts.append(f'<line x1="{spine_x}" y1="{y0 + 16}" x2="{spine_x}" y2="{y0 + 6*step + 16}" stroke="{MAGENTA}" stroke-width="2"/>')
    for i, (label, is_fa) in enumerate(myeloid_items):
        cy = y0 + i * step + 16
        parts.append(f'<line x1="{spine_x}" y1="{cy}" x2="462" y2="{cy}" stroke="{MAGENTA}" stroke-width="1.8" marker-end="url(#arr-m)"/>')
        parts.append(f'<rect x="468" y="{y0 + i*step}" width="265" height="32" rx="7" fill="#FFFFFF" stroke="{BORDER}" stroke-width="1.4"/>')
        cls = "fa sub" if is_fa else "en sub"
        parts.append(f'<text x="600.5" y="{cy + 5}" text-anchor="middle" class="{cls}">{label}</text>')

    # Lymphoid leaves
    ly0 = 294
    lstep = 38
    parts.append(f'<line x1="385" y1="340" x2="{spine_x}" y2="340" stroke="{MAGENTA}" stroke-width="2"/>')
    parts.append(f'<line x1="{spine_x}" y1="{ly0 + 16}" x2="{spine_x}" y2="{ly0 + 2*lstep + 16}" stroke="{MAGENTA}" stroke-width="2"/>')
    for i, label in enumerate(lymphoid_items):
        cy = ly0 + i * lstep + 16
        parts.append(f'<line x1="{spine_x}" y1="{cy}" x2="462" y2="{cy}" stroke="{MAGENTA}" stroke-width="1.8" marker-end="url(#arr-m)"/>')
        parts.append(f'<rect x="468" y="{ly0 + i*lstep}" width="265" height="32" rx="7" fill="#FFFFFF" stroke="{BORDER}" stroke-width="1.4"/>')
        parts.append(f'<text x="600.5" y="{cy + 5}" text-anchor="middle" class="en sub">{label}</text>')

    diagrams["fig_p001_01_hsc_lineages"] = (w, h, wrap_svg(w, h, "\n  ".join(parts)))

    # 2. fig_p004_01_monocyte_subsets (RTL matching p.4)
    w, h = 760, 235
    parts = [
        # Root on right (RTL)
        f'<rect x="595" y="75" width="140" height="50" rx="10" fill="{NAVY_BG}" stroke="{NAVY}" stroke-width="2"/>',
        f'<text x="665" y="106" text-anchor="middle" class="fa title">مونوسیت‌ها</text>',
        # Branches leftwards
        f'<path d="M 595 92 L 560 92 L 560 48 L 520 48" fill="none" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        f'<path d="M 595 108 L 560 108 L 560 140 L 520 140" fill="none" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        # Classical
        f'<rect x="310" y="22" width="204" height="50" rx="8" fill="{MAGENTA_BG}" stroke="{MAGENTA}" stroke-width="1.6"/>',
        f'<text x="412" y="45" text-anchor="middle" class="fa title" style="font-size:14px">کلاسیک (Classical)</text>',
        f'<text x="412" y="64" text-anchor="middle" class="en badge-m">90–95%</text>',
        f'<line x1="310" y1="47" x2="262" y2="47" stroke="{MAGENTA}" stroke-width="1.8" marker-end="url(#arr-m)"/>',
        f'<rect x="24" y="24" width="232" height="46" rx="8" fill="#FFFFFF" stroke="{BORDER}" stroke-width="1.4"/>',
        f'<text x="140" y="52" text-anchor="middle" class="fa sub">در محل التهاب</text>',
        # Non-classical
        f'<rect x="310" y="114" width="204" height="50" rx="8" fill="{ORANGE_BG}" stroke="{ORANGE}" stroke-width="1.6"/>',
        f'<text x="412" y="137" text-anchor="middle" class="fa title" style="font-size:14px">غیرکلاسیک (Non-classical)</text>',
        f'<text x="412" y="156" text-anchor="middle" class="en badge-o">5–10%</text>',
        f'<line x1="310" y1="139" x2="262" y2="139" stroke="{MAGENTA}" stroke-width="1.8" marker-end="url(#arr-m)"/>',
        f'<rect x="24" y="116" width="232" height="46" rx="8" fill="#FFFFFF" stroke="{BORDER}" stroke-width="1.4"/>',
        f'<text x="140" y="144" text-anchor="middle" class="fa sub">در محل‌های آسیب‌دیده و دارای عفونت</text>',
        # Repair annotation arrow below non-classical
        f'<path d="M 412 164 L 412 195 L 365 195" fill="none" stroke="{ORANGE}" stroke-width="1.8" marker-end="url(#arr-o)"/>',
        f'<rect x="24" y="176" width="335" height="42" rx="8" fill="{ORANGE_BG}" stroke="{ORANGE}" stroke-width="1.3" stroke-dasharray="4,2"/>',
        f'<text x="191.5" y="202" text-anchor="middle" class="fa badge-o" style="font-size:12.5px">بررسی فعالانه دیواره مویرگ‌ها ← بیشتر نقش ترمیمی دارند</text>',
    ]
    diagrams["fig_p004_01_monocyte_subsets"] = (w, h, wrap_svg(w, h, "\n  ".join(parts)))

    # 3. fig_p007_01_m1_m2_macrophages (LTR matching p.7 with green pathway labels!)
    w, h = 760, 200
    parts = [
        # Root left
        f'<rect x="22" y="72" width="215" height="56" rx="10" fill="{NAVY_BG}" stroke="{NAVY}" stroke-width="2"/>',
        f'<text x="129.5" y="105" text-anchor="middle" class="en title">Macrophages + Cytokines</text>',
        # Split
        f'<path d="M 237 92 L 275 92 L 275 50 L 444 50" fill="none" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        f'<path d="M 237 108 L 275 108 L 275 150 L 444 150" fill="none" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        # Teal pathway labels
        f'<rect x="288" y="24" width="142" height="24" rx="6" fill="{TEAL_BG}" stroke="{TEAL}" stroke-width="1.2"/>',
        f'<text x="359" y="40" text-anchor="middle" class="en badge-g" style="font-size:12px">Classical activation</text>',
        f'<rect x="284" y="156" width="150" height="24" rx="6" fill="{TEAL_BG}" stroke="{TEAL}" stroke-width="1.2"/>',
        f'<text x="359" y="172" text-anchor="middle" class="en badge-g" style="font-size:12px">Alternative activation</text>',
        # M1 box
        f'<rect x="450" y="22" width="286" height="58" rx="9" fill="{MAGENTA_BG}" stroke="{MAGENTA}" stroke-width="1.8"/>',
        f'<text x="593" y="46" text-anchor="middle" class="en title">M1 Macrophages</text>',
        f'<text x="593" y="67" text-anchor="middle" class="fa badge-m">کشتن میکروب‌ها (Kills Microbes)</text>',
        # M2 box
        f'<rect x="450" y="120" width="286" height="58" rx="9" fill="{TEAL_BG}" stroke="{TEAL}" stroke-width="1.8"/>',
        f'<text x="593" y="144" text-anchor="middle" class="en title">M2 Macrophages</text>',
        f'<text x="593" y="165" text-anchor="middle" class="fa badge-g">ترمیم و بازسازی (Repair &amp; Remodeling)</text>',
    ]
    diagrams["fig_p007_01_m1_m2_macrophages"] = (w, h, wrap_svg(w, h, "\n  ".join(parts)))

    # 4. fig_p009_01_cdc_subsets (LTR/BiDi matching p.9)
    w, h = 760, 210
    parts = [
        f'<rect x="24" y="76" width="115" height="52" rx="10" fill="{NAVY_BG}" stroke="{NAVY}" stroke-width="2"/>',
        f'<text x="81.5" y="108" text-anchor="middle" class="en title" style="font-size:16px">cDCs</text>',
        f'<path d="M 139 94 L 180 94 L 180 52 L 222 52" fill="none" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        f'<path d="M 139 110 L 180 110 L 180 152 L 222 152" fill="none" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        # cDC1
        f'<rect x="228" y="26" width="145" height="52" rx="9" fill="{MAGENTA_BG}" stroke="{MAGENTA}" stroke-width="1.7"/>',
        f'<text x="300.5" y="57" text-anchor="middle" class="en title" style="font-size:15px">cDC1</text>',
        f'<line x1="373" y1="52" x2="424" y2="52" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        f'<rect x="430" y="26" width="305" height="52" rx="9" fill="#FFFFFF" stroke="{BORDER}" stroke-width="1.5"/>',
        f'<text x="582.5" y="57" text-anchor="middle" class="fa sub">ارائه آنتی‌ژن به لنفوسیت‌های <tspan class="en badge-m">CD8⁺ T</tspan></text>',
        # cDC2
        f'<rect x="228" y="126" width="145" height="52" rx="9" fill="{ORANGE_BG}" stroke="{ORANGE}" stroke-width="1.7"/>',
        f'<text x="300.5" y="149" text-anchor="middle" class="en title" style="font-size:15px">cDC2</text>',
        f'<text x="300.5" y="168" text-anchor="middle" class="fa badge-o" style="font-size:12px">(فراوان‌تر)</text>',
        f'<line x1="373" y1="152" x2="424" y2="152" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        f'<rect x="430" y="122" width="305" height="60" rx="9" fill="#FFFFFF" stroke="{BORDER}" stroke-width="1.5"/>',
        f'<text x="582.5" y="147" text-anchor="middle" class="fa sub">ارائه آنتی‌ژن‌های خارجی به سلول‌های <tspan class="en badge-o">CD4⁺ T</tspan></text>',
        f'<text x="582.5" y="170" text-anchor="middle" class="en badge-m" style="font-size:12.5px">T-Helpers (CD4⁺)</text>',
    ]
    diagrams["fig_p009_01_cdc_subsets"] = (w, h, wrap_svg(w, h, "\n  ".join(parts)))

    # 5. fig_p011_01_bcell_subsets (matching p.11)
    w, h = 760, 235
    parts = [
        f'<rect x="20" y="92" width="150" height="52" rx="10" fill="{NAVY_BG}" stroke="{NAVY}" stroke-width="2"/>',
        f'<text x="95" y="123" text-anchor="middle" class="en title">B-Lymphocytes</text>',
        # 3 branches
        f'<path d="M 170 108 L 204 108 L 204 44 L 238 44" fill="none" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        f'<line x1="170" y1="118" x2="238" y2="118" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        f'<path d="M 170 128 L 204 128 L 204 190 L 238 190" fill="none" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        # Follicular
        f'<rect x="244" y="18" width="215" height="52" rx="9" fill="{NAVY_BG}" stroke="{NAVY}" stroke-width="1.6"/>',
        f'<text x="351.5" y="40" text-anchor="middle" class="en title" style="font-size:14px">Follicular B-Cells</text>',
        f'<text x="351.5" y="60" text-anchor="middle" class="fa badge-m" style="font-size:12px">(بیشترین تعداد)</text>',
        f'<line x1="459" y1="44" x2="504" y2="44" stroke="{MAGENTA}" stroke-width="1.8" marker-end="url(#arr-m)"/>',
        f'<rect x="510" y="14" width="228" height="60" rx="9" fill="#FFFFFF" stroke="{BORDER}" stroke-width="1.4"/>',
        f'<text x="624" y="39" text-anchor="middle" class="fa sub">آنتی‌بادی‌های باکیفیت بالا</text>',
        f'<text x="624" y="61" text-anchor="middle" class="fa sub">+ سلول‌های خاطره (Memory)</text>',
        # B-1 & Marginal Zone
        f'<rect x="244" y="94" width="215" height="46" rx="9" fill="{MAGENTA_BG}" stroke="{MAGENTA}" stroke-width="1.5"/>',
        f'<text x="351.5" y="122" text-anchor="middle" class="en sub" style="font-weight:700">B-1 Cells</text>',
        f'<rect x="244" y="166" width="215" height="46" rx="9" fill="{MAGENTA_BG}" stroke="{MAGENTA}" stroke-width="1.5"/>',
        f'<text x="351.5" y="194" text-anchor="middle" class="en sub" style="font-weight:700">Marginal Zone B-Cells</text>',
        # Grouping bracket
        f'<path d="M 465 117 L 482 117 L 482 189 L 465 189" fill="none" stroke="{MAGENTA}" stroke-width="2"/>',
        f'<line x1="482" y1="153" x2="504" y2="153" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        f'<rect x="510" y="118" width="228" height="70" rx="9" fill="{ORANGE_BG}" stroke="{ORANGE}" stroke-width="1.5"/>',
        f'<text x="624" y="146" text-anchor="middle" class="fa badge-o">تنوع پایین‌تر</text>',
        f'<text x="624" y="172" text-anchor="middle" class="fa sub">مسئول ایمنی سریع</text>',
    ]
    diagrams["fig_p011_01_bcell_subsets"] = (w, h, wrap_svg(w, h, "\n  ".join(parts)))

    # 6. fig_p013_01_lymphocyte_differentiation (matching p.13)
    w, h = 760, 290
    parts = [
        # Top: B-Lymphocyte
        f'<rect x="20" y="38" width="150" height="48" rx="10" fill="{NAVY_BG}" stroke="{NAVY}" stroke-width="2"/>',
        f'<text x="95" y="67" text-anchor="middle" class="en title">B-Lymphocyte</text>',
        f'<line x1="170" y1="62" x2="262" y2="62" stroke="{MAGENTA}" stroke-width="2"/>',
        f'<text x="216" y="54" text-anchor="middle" class="en badge-m" style="font-size:12px">Antigen</text>',
        f'<path d="M 262 62 L 296 34 L 328 34" fill="none" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        f'<path d="M 262 62 L 296 90 L 328 90" fill="none" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        f'<rect x="334" y="14" width="215" height="40" rx="8" fill="{MAGENTA_BG}" stroke="{MAGENTA}" stroke-width="1.6"/>',
        f'<text x="441.5" y="39" text-anchor="middle" class="en sub" style="font-weight:700">Plasma cells (most of them)</text>',
        f'<line x1="549" y1="34" x2="594" y2="34" stroke="{MAGENTA}" stroke-width="1.8" marker-end="url(#arr-m)"/>',
        f'<rect x="600" y="15" width="136" height="38" rx="8" fill="{NAVY_BG}" stroke="{NAVY}" stroke-width="1.5"/>',
        f'<text x="668" y="39" text-anchor="middle" class="en badge-m">Effector cell</text>',
        f'<rect x="334" y="70" width="215" height="40" rx="8" fill="#FFFFFF" stroke="{BORDER}" stroke-width="1.5"/>',
        f'<text x="441.5" y="95" text-anchor="middle" class="en sub" style="font-weight:600">Memory cells</text>',

        # Divider
        f'<line x1="20" y1="128" x2="736" y2="128" stroke="{BORDER}" stroke-width="1.2" stroke-dasharray="5,4"/>',

        # Bottom: T-Lymphocytes
        f'<rect x="20" y="186" width="150" height="48" rx="10" fill="{NAVY_BG}" stroke="{NAVY}" stroke-width="2"/>',
        f'<text x="95" y="215" text-anchor="middle" class="en title">T-Lymphocytes</text>',
        f'<line x1="170" y1="210" x2="262" y2="210" stroke="{MAGENTA}" stroke-width="2"/>',
        f'<text x="216" y="202" text-anchor="middle" class="en badge-m" style="font-size:12px">Antigen</text>',
        f'<path d="M 262 210 L 296 160 L 328 160" fill="none" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        f'<line x1="262" y1="210" x2="328" y2="210" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        f'<path d="M 262 210 L 296 260 L 328 260" fill="none" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        f'<rect x="334" y="142" width="215" height="36" rx="8" fill="{MAGENTA_BG}" stroke="{MAGENTA}" stroke-width="1.5"/>',
        f'<text x="441.5" y="165" text-anchor="middle" class="en sub" style="font-weight:700">T-Helper</text>',
        f'<rect x="334" y="192" width="215" height="36" rx="8" fill="{MAGENTA_BG}" stroke="{MAGENTA}" stroke-width="1.5"/>',
        f'<text x="441.5" y="215" text-anchor="middle" class="en sub" style="font-weight:700">CTL (Cytotoxic)</text>',
        f'<rect x="334" y="242" width="215" height="36" rx="8" fill="{MAGENTA_BG}" stroke="{MAGENTA}" stroke-width="1.5"/>',
        f'<text x="441.5" y="265" text-anchor="middle" class="en sub" style="font-weight:700">Regulatory T-Cells</text>',
        # Bracket to Effector cells
        f'<path d="M 555 160 L 574 160 L 574 260 L 555 260" fill="none" stroke="{MAGENTA}" stroke-width="2"/>',
        f'<line x1="574" y1="210" x2="594" y2="210" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        f'<rect x="600" y="191" width="136" height="38" rx="8" fill="{NAVY_BG}" stroke="{NAVY}" stroke-width="1.5"/>',
        f'<text x="668" y="215" text-anchor="middle" class="en badge-m">Effector cells</text>',
    ]
    diagrams["fig_p013_01_lymphocyte_differentiation"] = (w, h, wrap_svg(w, h, "\n  ".join(parts)))

    # 7. fig_p014_01_th_transcription_factors (matching p.14 with orange TFs + KLF2 survival!)
    w, h = 760, 240
    parts = [
        # Root Naive T cell on left (matching p.14!)
        f'<rect x="24" y="72" width="155" height="52" rx="10" fill="{NAVY_BG}" stroke="{NAVY}" stroke-width="2"/>',
        f'<text x="101.5" y="95" text-anchor="middle" class="fa title" style="font-size:14.5px">سلول T خام</text>',
        f'<text x="101.5" y="114" text-anchor="middle" class="en small">(Naive T cell)</text>',
        # Downward KLF2 survival box
        f'<line x1="101.5" y1="124" x2="101.5" y2="162" stroke="{ORANGE}" stroke-width="2" marker-end="url(#arr-o)"/>',
        f'<rect x="24" y="168" width="155" height="52" rx="9" fill="{ORANGE_BG}" stroke="{ORANGE}" stroke-width="1.6"/>',
        f'<text x="101.5" y="190" text-anchor="middle" class="en badge-o" style="font-size:14px">★ KLF2</text>',
        f'<text x="101.5" y="210" text-anchor="middle" class="fa sub" style="font-size:12px">نیازمند برای بقا</text>',
        # 3 branches rightwards
        f'<path d="M 179 90 L 220 90 L 220 42 L 266 42" fill="none" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        f'<line x1="179" y1="98" x2="266" y2="98" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        f'<path d="M 179 106 L 220 106 L 220 156 L 266 156" fill="none" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        # T-bet -> Th1
        f'<rect x="272" y="20" width="235" height="44" rx="8" fill="{ORANGE_BG}" stroke="{ORANGE}" stroke-width="1.6"/>',
        f'<text x="389.5" y="47" text-anchor="middle" class="fa sub">فاکتور رونویسی <tspan class="en badge-o" style="font-size:14px">T-bet</tspan></text>',
        f'<line x1="507" y1="42" x2="564" y2="42" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        f'<rect x="570" y="20" width="160" height="44" rx="9" fill="{NAVY_BG}" stroke="{NAVY}" stroke-width="1.8"/>',
        f'<text x="650" y="48" text-anchor="middle" class="en title" style="font-size:16px">Th1</text>',
        # GATA3 -> Th2
        f'<rect x="272" y="76" width="235" height="44" rx="8" fill="{ORANGE_BG}" stroke="{ORANGE}" stroke-width="1.6"/>',
        f'<text x="389.5" y="103" text-anchor="middle" class="fa sub">فاکتور رونویسی <tspan class="en badge-o" style="font-size:14px">GATA3</tspan></text>',
        f'<line x1="507" y1="98" x2="564" y2="98" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        f'<rect x="570" y="76" width="160" height="44" rx="9" fill="{NAVY_BG}" stroke="{NAVY}" stroke-width="1.8"/>',
        f'<text x="650" y="104" text-anchor="middle" class="en title" style="font-size:16px">Th2</text>',
        # RORγT -> Th17
        f'<rect x="272" y="134" width="235" height="44" rx="8" fill="{ORANGE_BG}" stroke="{ORANGE}" stroke-width="1.6"/>',
        f'<text x="389.5" y="161" text-anchor="middle" class="fa sub">فاکتور رونویسی <tspan class="en badge-o" style="font-size:14px">RORγT</tspan></text>',
        f'<line x1="507" y1="156" x2="564" y2="156" stroke="{MAGENTA}" stroke-width="2" marker-end="url(#arr-m)"/>',
        f'<rect x="570" y="134" width="160" height="44" rx="9" fill="{NAVY_BG}" stroke="{NAVY}" stroke-width="1.8"/>',
        f'<text x="650" y="162" text-anchor="middle" class="en title" style="font-size:16px">Th17</text>',
    ]
    diagrams["fig_p014_01_th_transcription_factors"] = (w, h, wrap_svg(w, h, "\n  ".join(parts)))

    return diagrams


def render_all():
    diagrams = make_diagrams()
    font_reg = (FONTS_DIR / "Vazirmatn-Regular.ttf").as_uri()
    font_med = (FONTS_DIR / "Vazirmatn-Medium.ttf").as_uri()
    font_bold = (FONTS_DIR / "Vazirmatn-Bold.ttf").as_uri()

    with sync_playwright() as p:
        chrome_path = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
        if os.path.exists(chrome_path):
            browser = p.chromium.launch(headless=True, executable_path=chrome_path)
        else:
            browser = p.chromium.launch(headless=True)
        for name, (w, h, svg_code) in diagrams.items():
            svg_path = DIAG_DIR / f"{name}.svg"
            png_path = DIAG_DIR / f"{name}.png"
            pdf_path = DIAG_DIR / f"{name}.pdf"

            svg_path.write_text(svg_code, encoding="utf-8")

            html = f"""<!DOCTYPE html>
<html><head><meta charset="utf-8">
<style>
@font-face {{ font-family: 'Vazirmatn'; src: url('{font_reg}') format('truetype'); font-weight: 400; }}
@font-face {{ font-family: 'Vazirmatn'; src: url('{font_med}') format('truetype'); font-weight: 500; }}
@font-face {{ font-family: 'Vazirmatn'; src: url('{font_bold}') format('truetype'); font-weight: 700; }}
@page {{ size: {w}px {h}px; margin: 0; }}
html, body {{ margin: 0; padding: 0; width: {w}px; height: {h}px; overflow: hidden; background: #FFFFFF; }}
svg {{ display: block; width: {w}px; height: {h}px; }}
</style></head>
<body>{svg_code}</body></html>"""

            # 3.125 scale factor -> 96 * 3.125 = 300 DPI exact!
            context = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=3.125)
            page = context.new_page()
            page.set_content(html, wait_until="load")
            page.evaluate("document.fonts.ready")
            page.screenshot(path=str(png_path), full_page=False)
            page.pdf(path=str(pdf_path), width=f"{w}px", height=f"{h}px", print_background=True, margin={"top": "0", "right": "0", "bottom": "0", "left": "0"})
            context.close()
            print(f"Rendered {name}: SVG + PDF + 300 DPI PNG ({png_path.stat().st_size // 1024} KB)")
        browser.close()


if __name__ == "__main__":
    render_all()
