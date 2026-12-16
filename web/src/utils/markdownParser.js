import { marked } from 'marked';

marked.setOptions({
  gfm: true,
  breaks: false,
});

// Matches contiguous Latin/English/Greek immunology phrases (e.g., "C-Type Lectin",
// "Inside-Out Signaling", "Selectin-Mediated Rolling", "L-selectin + CCR7 + LFA-1",
// "25 × 10^9", "25×10^9", "E-selectin ligand-1 (ESL-1)") in ONE LTR span so adjacent
// plain English words never visually reverse in RTL, while skipping HTML entities,
// Persian text, and unmatched outer parentheses.
const GREEK_CHARS = 'αβγδεκμµλζ';
const LATIN_GREEK = `A-Za-z${GREEK_CHARS}`;
const ALNUM_GREEK = `A-Za-z0-9${GREEK_CHARS}`;

const SCI_ATOM = `(?:\\d+(?:\\.\\d+)?[ \\t]*[×x][ \\t]*)?10\\^\\d+(?:\\/[${LATIN_GREEK}]+)?`;
const TIGHT_PAREN = `\\([${ALNUM_GREEK}'+\\-\\u2013\\u2212\\/:., ]+\\)`;
const BIO_SUFFIX = `(?:[+\\-\\u2212]\\/[+\\-\\u2212]|[+\\u2212↑↓%]+|-(?![A-Za-z0-9_\\u0600-\\u06FF]))`;
const WORD_ATOM =
  `[${ALNUM_GREEK}]+` +
  `(?:` +
    `(?:'|&#39;)[${ALNUM_GREEK}]+` +
    `|\\.(?=\\d)[0-9]+` +
    `|(?:-\\/|[-\\u2013\\u2212\\/:^×→↔])[${ALNUM_GREEK}]+` +
    `|${TIGHT_PAREN}[${ALNUM_GREEK}]*` +
  `)*` +
  `${BIO_SUFFIX}*`;
const ABBR_ATOM = `(?:Fig|pp?|vs)\\.`;
const PHRASE_ATOM = `(?:${SCI_ATOM}|${ABBR_ATOM}|${WORD_ATOM})`;

const PAREN_INNER = `[${ALNUM_GREEK}](?:[${ALNUM_GREEK} \\t\\-\\u2013\\u2212+\\/:^×·→↔↑↓.,~'≈≤≥%]|&#39;|&amp;)*?(?<=[${ALNUM_GREEK}+\\u2212↑↓%])`;
const PAREN_ATOM = `\\((?:${PAREN_INNER}|[${ALNUM_GREEK}])\\)(?:${BIO_SUFFIX}|\\/${WORD_ATOM})*`;

const PHRASE_CONNECTOR =
  `(?:` +
    `[ \\t]*(?:\\+|\\/|→|↔|·|~|≈|≤|≥|×|=|&amp;|&lt;|&gt;)[ \\t]*` +
    `|[ \\t]+(?::|[-\\u2013\\u2212])[ \\t]+` +
    `|,[ \\t]+` +
    `|[ \\t]+` +
  `)`;

const HTML_ENTITY_RE_PART = `&(?:#\\d+|#x[0-9A-Fa-f]+|[A-Za-z][A-Za-z0-9]+);`;

const LTR_IMMUNO_TERM_RE = new RegExp(
  `(${HTML_ENTITY_RE_PART})|(?<![${ALNUM_GREEK}_&#])(${PHRASE_ATOM}(?:${PHRASE_CONNECTOR}(?:${PHRASE_ATOM}|${PAREN_ATOM}))*)(?![${ALNUM_GREEK}_])`,
  'g'
);

const HAS_LETTER_OR_SCI_RE = new RegExp(`[${LATIN_GREEK}]|10\\^\\d+|\\d+:\\d+`);
const HAS_IMMUNO_MARKER_RE = new RegExp(`[-\\u2013\\u2212+\\d\\/:^${GREEK_CHARS}→↔↑↓·~≈≤≥×=(]`);
const VOID_HTML_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const INLINE_BACKTICK_RE = /`([^`]+)`/g;

export function syncedUrl(relPath = '') {
  const base = import.meta.env.BASE_URL || '/';
  const normBase = base.endsWith('/') ? base : `${base}/`;
  const cleaned = String(relPath).replace(/^\/+/, '');
  return `${normBase}synced-data/${cleaned}`;
}

export function resolveAssetUrl(src) {
  if (!src) return '';
  if (/^(https?:|data:|\/)/i.test(src)) return src;
  const cleaned = src.replace(/^\.?\//, '');
  return syncedUrl(cleaned);
}

function hasBalancedParens(text) {
  let depth = 0;
  for (const ch of text) {
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

function formatScientificSuperscripts(text) {
  return text.replace(/(?<![0-9])10\^(\d+)/g, '10<sup>$1</sup>');
}

function wrapLtrTokens(textSegment) {
  return textSegment.replace(LTR_IMMUNO_TERM_RE, (full, entity, phrase) => {
    if (entity) return entity;
    if (!phrase) return full;
    if (!HAS_LETTER_OR_SCI_RE.test(phrase)) return phrase;
    if (!HAS_IMMUNO_MARKER_RE.test(phrase)) return phrase;
    if (!hasBalancedParens(phrase)) return phrase;
    return `<span class="ltr-term" dir="ltr">${formatScientificSuperscripts(phrase)}</span>`;
  });
}

export function isolateLtrTermsInHtml(html) {
  if (!html) return '';
  const tokens = html.split(/(<[^>]+>)/g);
  const stack = [];

  return tokens
    .map((part) => {
      if (part.startsWith('<')) {
        if (/^<!--/.test(part) || /^<!/.test(part)) return part;
        const closeMatch = part.match(/^<\/([A-Za-z0-9-]+)\b/);
        if (closeMatch) {
          const tag = closeMatch[1].toLowerCase();
          for (let i = stack.length - 1; i >= 0; i -= 1) {
            if (stack[i].tag === tag) {
              stack.splice(i, 1);
              break;
            }
          }
          return part;
        }
        const openMatch = part.match(/^<([A-Za-z0-9-]+)\b/);
        if (openMatch) {
          const tag = openMatch[1].toLowerCase();
          const selfClosing = /\/>\s*$/.test(part) || VOID_HTML_TAGS.has(tag);
          if (!selfClosing) {
            if (/^(pre|script|style|svg)$/.test(tag)) {
              stack.push({ tag, kind: 'raw' });
            } else if (tag === 'code' || /\bdir=["']ltr["']/i.test(part)) {
              stack.push({ tag, kind: 'ltr' });
            } else if (stack.length > 0) {
              stack.push({ tag, kind: 'nested' });
            }
          }
        }
        return part;
      }
      if (stack.some((entry) => entry.kind === 'raw')) return part;
      if (stack.some((entry) => entry.kind === 'ltr')) {
        return formatScientificSuperscripts(part);
      }
      return wrapLtrTokens(part);
    })
    .join('');
}

/**
 * Escape plain text (e.g. QBank stems/options/explanations), convert inline `...`
 * to borderless LTR spans (no gray pills), format 10^N superscripts, and preserve newlines.
 */
export function formatBidiPlainText(text, preserveNewlines = false) {
  if (!text) return '';
  const raw = String(text);
  const esc = (s) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  let out = '';
  let last = 0;
  let m;
  INLINE_BACKTICK_RE.lastIndex = 0;
  while ((m = INLINE_BACKTICK_RE.exec(raw)) !== null) {
    if (m.index > last) {
      out += wrapLtrTokens(esc(raw.slice(last, m.index)));
    }
    const inner = formatScientificSuperscripts(esc(m[1]));
    out += `<span class="ltr-term" dir="ltr">${inner}</span>`;
    last = m.index + m[0].length;
  }
  if (last < raw.length) {
    out += wrapLtrTokens(esc(raw.slice(last)));
  }

  return preserveNewlines ? out.replace(/\n/g, '<br/>') : out;
}

/**
 * Extract clean table of contents (H2 & H3 headings) with stable anchor IDs.
 */
export function extractHeadings(markdown) {
  if (!markdown) return [];
  const headings = [];
  const lines = markdown.split('\n');
  let insideFence = false;
  let insideCustomBlock = false;
  let idx = 0;

  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      insideFence = !insideFence;
      continue;
    }
    if (/^:::(at-a-glance|exam-trap|clinical-pearl|clinical-note|case|diagram)\b/.test(line.trim())) {
      insideCustomBlock = true;
      continue;
    }
    if (/^:::\s*$/.test(line.trim()) && insideCustomBlock) {
      insideCustomBlock = false;
      continue;
    }
    if (insideFence || insideCustomBlock) continue;

    const m = line.match(/^(#{2,3})\s+(.+)$/);
    if (m) {
      idx += 1;
      const level = m[1].length;
      const cleanTitle = m[2]
        .replace(/<[^>]+>/g, '')
        .replace(/[`*_]/g, '')
        .trim();
      headings.push({
        id: `heading-${idx}`,
        level,
        title: cleanTitle,
      });
    }
  }
  return headings;
}

/**
 * Convert Markdown chunk to clean HTML with asset rewriting, heading IDs for Mini TOC,
 * automatic RTL/LTR isolation, figure caption wrapping, and search highlighting.
 */
export function renderMarkdownHtml(mdText, searchQuery = '', headingCounterRef = null) {
  if (!mdText || !mdText.trim()) return '';
  let html = marked.parse(mdText);

  // Inject sequential IDs into <h2> and <h3> matching extractHeadings()
  if (headingCounterRef) {
    html = html.replace(/<(h[23])>([\s\S]*?)<\/\1>/gi, (_, tag, inner) => {
      headingCounterRef.current += 1;
      return `<${tag} id="heading-${headingCounterRef.current}">${inner}</${tag}>`;
    });
  }

  // Rewrite relative <img src="assets/..."> paths & wrap standalone book figures
  // in a responsive wide-screen side-by-side card (image + analytical Persian caption)
  html = html.replace(
    /<p>\s*<img\b([^>]*)\bsrc=["']([^"']+)["']([^>]*)>\s*<\/p>/gi,
    (_, pre, src, post) => {
      const attrs = `${pre} src="${resolveAssetUrl(src)}"${post}`;
      const altMatch = attrs.match(/\balt=["']([^"']*)["']/i);
      const caption = altMatch ? altMatch[1].trim() : '';
      return (
        `<figure class="book-figure-card">` +
        `<div class="book-figure-media"><img${attrs} /></div>` +
        (caption
          ? `<figcaption class="book-figure-caption"><span class="book-figure-badge">شکل مرجع ابولعباس · کلیک برای بزرگ‌نمایی</span><span class="book-figure-caption-text">${caption}</span></figcaption>`
          : '') +
        `</figure>`
      );
    }
  );

  // Rewrite any remaining inline img src
  html = html.replace(
    /(<img\b[^>]*\bsrc=["'])([^"']+)(["'][^>]*>)/gi,
    (_, prefix, src, suffix) => `${prefix}${resolveAssetUrl(src)}${suffix}`
  );

  // Wrap tables in a responsive horizontal scroll container so mobile never overflows
  html = html.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, (tbl) => `<div class="table-scroll">${tbl}</div>`);

  html = isolateLtrTermsInHtml(html);

  html = html.replace(
    /\[نیاز به بررسی دست‌خط\]/g,
    '<span class="ocr-review-chip">⚠ نیاز به بررسی دست‌خط</span>'
  );

  const q = (searchQuery || '').trim();
  if (q.length >= 2) {
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(${escaped})`, 'gi');
    html = html
      .split(/(<[^>]+>)/g)
      .map((part) => (part.startsWith('<') ? part : part.replace(re, '<mark class="search-hit">$1</mark>')))
      .join('');
  }

  return html;
}

/**
 * Parse chapter Markdown into typed blocks including:
 * - at-a-glance (minimal subsection summary)
 * - exam-trap, clinical-pearl
 * - case (collapsible clinical case accordion)
 * - diagram (clickable SVG)
 * - mermaid
 * - standard markdown
 */
export function parseChapterMarkdown(markdown) {
  if (!markdown) return [];

  const blocks = [];
  const tokenRegex =
    /(^:::(at-a-glance|exam-trap|clinical-pearl|clinical-note|case|diagram)[^\n]*\n[\s\S]*?\n:::[ \t]*$)|(^```mermaid[ \t]*\n[\s\S]*?\n```[ \t]*$)|(^!\[([^\]]*)\]\(([^)]+\.svg)\)[ \t]*$)/gm;

  let lastIndex = 0;
  let match;
  let caseCounter = 0;

  while ((match = tokenRegex.exec(markdown)) !== null) {
    if (match.index > lastIndex) {
      const before = markdown.slice(lastIndex, match.index).trim();
      if (before) {
        blocks.push({ type: 'markdown', content: before });
      }
    }

    const fullMatch = match[0];

    if (match[1]) {
      const firstNl = fullMatch.indexOf('\n');
      const headerLine = fullMatch.slice(3, firstNl).trim();
      const body = fullMatch
        .slice(firstNl + 1, fullMatch.lastIndexOf('\n:::'))
        .trim();

      const kindMatch = headerLine.match(
        /^(at-a-glance|exam-trap|clinical-pearl|clinical-note|case|diagram)\b(.*)$/
      );
      const rawKind = kindMatch ? kindMatch[1] : 'markdown';
      const kind = rawKind === 'clinical-note' ? 'clinical-pearl' : rawKind;
      const rest = kindMatch ? kindMatch[2].trim() : '';
      const titleMatch = rest.match(/\[([^\]]+)\]/);
      const title = titleMatch ? titleMatch[1].trim() : '';

      if (kind === 'case') {
        caseCounter += 1;
        let stem = body;
        let answer = '';
        if (body.includes('---answer---')) {
          const parts = body.split('---answer---');
          stem = parts[0].trim();
          answer = parts.slice(1).join('---answer---').trim();
        }
        blocks.push({
          type: 'case',
          caseNumber: caseCounter,
          title: title || `کیس بالینی و پرسش تحلیلی ${caseCounter}`,
          stem,
          answer,
        });
      } else if (kind === 'diagram') {
        const srcMatch = rest.match(/src=["']([^"']+)["']/);
        blocks.push({
          type: 'diagram',
          title: title || 'دیاگرام مسیر ایمونولوژیک',
          src: srcMatch ? srcMatch[1].trim() : '',
          caption: body,
        });
      } else {
        blocks.push({
          type: kind,
          title,
          content: body,
        });
      }
    } else if (match[3]) {
      const code = fullMatch
        .replace(/^```mermaid[ \t]*\n/, '')
        .replace(/\n```[ \t]*$/, '')
        .trim();
      blocks.push({ type: 'mermaid', code });
    } else if (match[4]) {
      blocks.push({
        type: 'diagram',
        title: match[5]?.trim() || 'دیاگرام برداری تعاملی',
        src: match[6]?.trim() || '',
        caption: match[5]?.trim() || '',
      });
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < markdown.length) {
    const tail = markdown.slice(lastIndex).trim();
    if (tail) {
      blocks.push({ type: 'markdown', content: tail });
    }
  }

  return blocks;
}

export function countSearchMatches(text, query) {
  const q = (query || '').trim();
  if (q.length < 2 || !text) return 0;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matches = text.match(new RegExp(escaped, 'gi'));
  return matches ? matches.length : 0;
}
