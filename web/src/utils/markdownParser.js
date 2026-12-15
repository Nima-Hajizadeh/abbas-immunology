import { marked } from 'marked';

marked.setOptions({
  gfm: true,
  breaks: false,
});

// Matches scientific notation (5 × 10^11) and technical English/Greek immunology tokens
// without ever swallowing unbalanced outer parentheses or splitting HTML entities.
const LTR_IMMUNO_TERM_RE =
  /(?<![A-Za-z0-9_αβγδεκμλζ&#])((?:\d+(?:\.\d+)?\s*[×x]\s*)?10\^\d+(?:\/[A-Za-z]+)?|[A-Za-zαβγδεκμλζ]+\([A-Za-z0-9']+\)[A-Za-z0-9αβγδεκμλζ+\-\u2212]*|[A-Za-z][A-Za-z0-9αβγδεκμλζ]*(?:[-\u2212\u2013+/:][A-Za-z0-9αβγδεκμλζ]+)+(?:[+\-\u2212]\/[+\-\u2212]|[+\u2212]+|-(?![A-Za-z0-9_\u0600-\u06FF]))*|[A-Za-zαβγδεκμλζ]{1,8}\d+[A-Za-z0-9αβγδεκμλζ]*(?:[+\-\u2212]\/[+\-\u2212]|[+\u2212]+|-(?![A-Za-z0-9_\u0600-\u06FF]))*|[A-Za-z][A-Za-z0-9αβγδεκμλζ]*(?:[+\-\u2212]\/[+\-\u2212]|[+\u2212]+|-(?![A-Za-z0-9_\u0600-\u06FF])))(?![A-Za-z0-9_αβγδεκμλζ;])/g;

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

function wrapLtrTokens(textSegment) {
  return textSegment.replace(LTR_IMMUNO_TERM_RE, (match) => {
    const formatted = match.replace(/10\^(\d+)/g, '10<sup>$1</sup>');
    return `<span class="ltr-term" dir="ltr">${formatted}</span>`;
  });
}

export function isolateLtrTermsInHtml(html) {
  if (!html) return '';
  const tokens = html.split(/(<[^>]+>)/g);
  let skipDepth = 0;

  return tokens
    .map((part) => {
      if (part.startsWith('<')) {
        if (/^<(code|pre|script|style|svg)\b/i.test(part) || /\bdir=["']ltr["']/i.test(part)) {
          if (!/\/>$/.test(part)) skipDepth += 1;
        } else if (/^<\/(code|pre|script|style|svg|span)\b/i.test(part) && skipDepth > 0) {
          skipDepth -= 1;
        }
        return part;
      }
      if (skipDepth > 0) return part;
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
    const inner = esc(m[1]).replace(/10\^(\d+)/g, '10<sup>$1</sup>');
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

  // Rewrite relative <img src="assets/..."> paths & render caption under standalone figures
  html = html.replace(
    /<p>\s*<img\b([^>]*)\bsrc=["']([^"']+)["']([^>]*)>\s*<\/p>/gi,
    (_, pre, src, post) => {
      const attrs = `${pre} src="${resolveAssetUrl(src)}"${post}`;
      const altMatch = attrs.match(/\balt=["']([^"']*)["']/i);
      const caption = altMatch ? altMatch[1].trim() : '';
      return (
        `<figure class="my-7">` +
        `<img${attrs} />` +
        (caption
          ? `<figcaption class="mt-2.5 text-center text-xs sm:text-[13px] leading-6 text-[var(--text-secondary)] px-2">${caption}</figcaption>`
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
