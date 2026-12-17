const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export function toFa(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)] ?? d);
}

export function normalizePersian(text: string): string {
  return text
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/\u200c/g, ' ')
    .replace(/[ًٌٍَُِّْ]/g, '')
    .trim();
}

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
const INLINE_BACKTICK_RE = /`([^`]+)`/g;

function hasBalancedParens(text: string): boolean {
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

function formatScientificSuperscripts(text: string): string {
  return text.replace(/(?<![0-9])10\^(\d+)/g, '10<sup>$1</sup>');
}

const NOWRAP_HYPHEN_RE = new RegExp(`^[${ALNUM_GREEK}()'+/.]+[-\\u2013\\u2212/][${ALNUM_GREEK}()'+/.]+$`);
const NOWRAP_NUM_UNIT_RE =
  /^(?:~|≈|≤|≥|<|>)?\d+(?:[.,]\d+)?(?:\s*[×x]\s*10\^\d+)?\s*(?:[μµmkncdp]?[mMgGLlMs]|kDa?|µm\/min|μm\/min|mm\/h|DPI|%|cells?\/min|cells?\/day|h|hr|min|sec|ms)(?:\/[A-Za-z]+)?$/;

function shouldNowrapToken(phrase: string): boolean {
  const s = phrase.trim();
  if (!s || s.length > 24) return false;
  if (NOWRAP_NUM_UNIT_RE.test(s)) return true;
  if (!/\s/.test(s) && NOWRAP_HYPHEN_RE.test(s)) return true;
  if (!/\s/.test(s) && s.length <= 14 && /[0-9+\-\u2212/αβγδεκμµλζ]/.test(s)) return true;
  return false;
}

function wrapLtrTokens(textSegment: string): string {
  return textSegment.replace(LTR_IMMUNO_TERM_RE, (full, entity: string | undefined, phrase: string | undefined) => {
    if (entity) return entity;
    if (!phrase) return full;
    if (!HAS_LETTER_OR_SCI_RE.test(phrase)) return phrase;
    if (phrase.length < 2) return phrase;
    if (!hasBalancedParens(phrase)) return phrase;
    const cls = shouldNowrapToken(phrase) ? 'en-term en-nowrap' : 'en-term';
    return `<span class="${cls}" dir="ltr">${formatScientificSuperscripts(phrase)}</span>`;
  });
}

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Lightweight, dependency-free BiDi formatter for QBank stems, options,
 * explanations, Anki flashcards, and molecule notes (zero gray code pills).
 */
export function formatBidiPlainText(text: string | null | undefined, preserveNewlines = false): string {
  if (!text) return '';
  const raw = String(text);

  let out = '';
  let last = 0;
  let m: RegExpExecArray | null;
  INLINE_BACKTICK_RE.lastIndex = 0;
  while ((m = INLINE_BACKTICK_RE.exec(raw)) !== null) {
    if (m.index > last) {
      out += wrapLtrTokens(escapeHtml(raw.slice(last, m.index)));
    }
    const inner = formatScientificSuperscripts(escapeHtml(m[1]));
    out += `<span class="en-term" dir="ltr">${inner}</span>`;
    last = m.index + m[0].length;
  }
  if (last < raw.length) {
    out += wrapLtrTokens(escapeHtml(raw.slice(last)));
  }

  // Anchor Persian comma adjacent to LTR spans with RLM so iOS WebKit preserves comma+space order
  out = out.replace(/(<\/span>)\s*،\s*(<span\b[^>]*dir="ltr")/g, '$1\u200f،\u200f $2');
  out = out.replace(/(<\/span>)\s*،(\s)/g, '$1\u200f،\u200f$2');

  return preserveNewlines ? out.replace(/\n/g, '<br/>') : out;
}

/**
 * Format Anki cloze deletions {{c1::answer}} for front (hidden blank) or back (highlighted answer).
 */
export function formatAnkiCloze(text: string, reveal: boolean): string {
  const CLOZE_RE = /\{\{c\d+::([^}:]+)(?:::([^}]+))?\}\}/g;
  const replaced = text.replace(CLOZE_RE, (_, answer: string, hint: string | undefined) => {
    if (reveal) {
      return `〔${answer}〕`;
    }
    return hint ? `[${hint}]` : '[ ... ]';
  });
  let html = formatBidiPlainText(replaced, true);
  if (reveal) {
    html = html.replace(/〔([^〕]+)〕/g, '<strong class="srs-cloze-reveal">$1</strong>');
  }
  return html;
}

/**
 * Highlight occurrences of a search query inside safe HTML text nodes (never inside tags).
 */
export function highlightSearchInHtml(html: string, query: string): string {
  const q = query.trim();
  if (q.length < 2 || !html) return html;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(${escaped})`, 'gi');
  return html
    .split(/(<[^>]+>)/g)
    .map((part) => (part.startsWith('<') ? part : part.replace(re, '<mark class="search-hit">$1</mark>')))
    .join('');
}
