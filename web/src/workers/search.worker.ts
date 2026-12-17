import MiniSearch, { type SearchResult } from 'minisearch';
import type { SearchIndexDoc, SearchResultItem } from '../types';

interface InitMsg {
  type: 'init';
  indexUrl: string;
}

interface SearchMsg {
  type: 'search';
  requestId: number;
  query: string;
  kind?: 'all' | 'section' | 'molecule' | 'question' | 'chapter';
  limit?: number;
}

type WorkerInbound = InitMsg | SearchMsg;

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/\u200c/g, ' ')
    .replace(/[ًٌٍَُِّْ]/g, '');
}

function tokenizeBilingual(text: string): string[] {
  const norm = normalizeText(text);
  const rawTokens = norm.split(/[\s،؛,.():;[\]{}«»"'!?؟/|\\→↔•·—–]+/).filter(Boolean);
  const out: string[] = [];
  for (const tok of rawTokens) {
    out.push(tok);
    // Also index hyphen/plus split sub-parts (e.g., "lfa-1" -> "lfa", "cd4+" -> "cd4")
    if (/[-+]/.test(tok)) {
      const stripped = tok.replace(/[+−-]+$/g, '');
      if (stripped && stripped !== tok) out.push(stripped);
      for (const part of tok.split(/[-+]+/)) {
        if (part.length >= 2) out.push(part);
      }
    }
  }
  return out;
}

let miniSearch: MiniSearch<SearchIndexDoc> | null = null;
let docsById = new Map<string, SearchIndexDoc>();
let ready = false;
let initPromise: Promise<void> | null = null;

async function initializeIndex(indexUrl: string): Promise<void> {
  if (ready) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const res = await fetch(indexUrl);
    if (!res.ok) {
      throw new Error(`Failed to fetch search index: HTTP ${res.status}`);
    }
    const docs = (await res.json()) as SearchIndexDoc[];
    docsById = new Map();
    for (const d of docs) {
      docsById.set(d.id, d);
    }

    const ms = new MiniSearch<SearchIndexDoc>({
      fields: ['title', 'subtitle', 'body'],
      storeFields: [
        'id',
        'kind',
        'title',
        'subtitle',
        'body',
        'chapter',
        'code',
        'layer',
        'headingId',
        'moleculeId',
        'questionId',
        'qType',
        'chapters',
      ],
      tokenize: tokenizeBilingual,
      processTerm: (term) => (term.length >= 2 ? term : null),
      searchOptions: {
        boost: { title: 4, subtitle: 2, body: 1 },
        prefix: true,
        fuzzy: 0.18,
        combineWith: 'AND',
      },
    });
    ms.addAll(docs);
    miniSearch = ms;
    ready = true;
    self.postMessage({ type: 'ready', count: docs.length });
  })().catch((err) => {
    initPromise = null;
    self.postMessage({ type: 'error', message: String(err) });
  });

  return initPromise;
}

self.onmessage = async (event: MessageEvent<WorkerInbound>) => {
  const msg = event.data;
  if (msg.type === 'init') {
    await initializeIndex(msg.indexUrl);
    return;
  }

  if (msg.type === 'search') {
    const q = normalizeText(msg.query || '').trim();
    if (!ready || !miniSearch || q.length < 2) {
      self.postMessage({ type: 'results', requestId: msg.requestId, results: [] });
      return;
    }

    const filterFn =
      msg.kind && msg.kind !== 'all'
        ? (res: SearchResult) => String((res as unknown as SearchIndexDoc).kind) === msg.kind
        : undefined;

    let rawResults = miniSearch.search(q, {
      prefix: true,
      fuzzy: q.length >= 4 ? 0.18 : false,
      combineWith: 'AND',
      filter: filterFn,
    });

    // Fallback to OR if strict AND yields too few hits for multi-word queries
    if (rawResults.length < 3 && q.includes(' ')) {
      rawResults = miniSearch.search(q, {
        prefix: true,
        fuzzy: 0.2,
        combineWith: 'OR',
        filter: filterFn,
      });
    }

    const limit = msg.limit ?? 30;
    const mapped: SearchResultItem[] = [];
    for (const r of rawResults.slice(0, limit)) {
      const doc = docsById.get(String(r.id));
      if (doc) {
        mapped.push({ ...doc, score: r.score });
      }
    }

    self.postMessage({
      type: 'results',
      requestId: msg.requestId,
      results: mapped,
    });
  }
};
