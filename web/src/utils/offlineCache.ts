import type { ChapterManifestEntry } from '../types';
import { getBaseUrl, syncedUrl } from './url';

export const OFFLINE_CHAPTER_CACHE = 'abbas-offline-chapters-v1';
const WORKBOX_JSON_CACHE = 'abbas-synced-json-v1';
const WORKBOX_MEDIA_CACHE = 'abbas-media-assets-v1';

const CORE_OFFLINE_REL_PATHS = [
  'manifest.json',
  'molecules-db.json',
  'qbank/index.json',
  'anki-cards.json',
  'search-index.json',
];

const MAX_CONCURRENCY = 4;
const REQUEST_TIMEOUT_MS = 15000;
const MAX_RETRIES = 1;

export interface ChapterOfflineStatus {
  cached: boolean;
  cachedCount: number;
  totalCount: number;
}

export interface OfflineCacheProgress {
  done: number;
  total: number;
  failed: number;
  currentUrl?: string;
}

function isPdfUrl(url: string): boolean {
  const low = url.toLowerCase().split('?')[0];
  return low.endsWith('.pdf') || low.includes('/pdfs/');
}

function getSafeChapterOfflineRelPaths(chapter: ChapterManifestEntry): string[] {
  return (chapter.offline_urls || []).filter((rel) => !isPdfUrl(rel));
}

export async function getChapterOfflineStatus(
  chapter: ChapterManifestEntry
): Promise<ChapterOfflineStatus> {
  const urls = getSafeChapterOfflineRelPaths(chapter);
  if (typeof caches === 'undefined' || urls.length === 0) {
    return { cached: false, cachedCount: 0, totalCount: urls.length };
  }
  try {
    const cache = await caches.open(OFFLINE_CHAPTER_CACHE);
    const matches = await Promise.all(urls.map((rel) => cache.match(syncedUrl(rel))));
    const hit = matches.filter(Boolean).length;
    return {
      cached: hit === urls.length && urls.length > 0,
      cachedCount: hit,
      totalCount: urls.length,
    };
  } catch {
    return { cached: false, cachedCount: 0, totalCount: urls.length };
  }
}

async function fetchWithTimeout(
  url: string,
  cacheMode: RequestCache,
  timeoutMs = REQUEST_TIMEOUT_MS,
  externalSignal?: AbortSignal
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(new Error('timeout')), timeoutMs);

  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      window.clearTimeout(timer);
      throw new Error('عملیات توسط کاربر لغو شد.');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    return await fetch(url, { cache: cacheMode, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Fast, bounded-concurrency (4 parallel fetches) offline chapter caching with
 * per-file AbortController timeouts, retry, live progress reporting, and strict
 * exclusion of PDFs (caches only lightweight chapter JSON, QBank JSON, WebPs & SVGs).
 */
export async function cacheChapterOffline(
  chapter: ChapterManifestEntry,
  onProgress?: (progress: OfflineCacheProgress) => void,
  options?: { forceRefresh?: boolean; signal?: AbortSignal }
): Promise<{ cachedCount: number; totalCount: number }> {
  if (typeof caches === 'undefined') {
    throw new Error('مرورگر از Cache Storage پشتیبانی نمی‌کند.');
  }
  const [chapterCache, jsonCache, mediaCache] = await Promise.all([
    caches.open(OFFLINE_CHAPTER_CACHE),
    caches.open(WORKBOX_JSON_CACHE),
    caches.open(WORKBOX_MEDIA_CACHE),
  ]);

  const chapterRelUrls = getSafeChapterOfflineRelPaths(chapter);
  const allUrls = [
    getBaseUrl(),
    ...CORE_OFFLINE_REL_PATHS.map((p) => syncedUrl(p)),
    ...chapterRelUrls.map((p) => syncedUrl(p)),
  ].filter((u) => !isPdfUrl(u));

  const uniqueUrls = Array.from(new Set(allUrls));
  const total = uniqueUrls.length;
  let done = 0;
  let failed = 0;
  const failedItems: string[] = [];
  let cursor = 0;

  onProgress?.({ done: 0, total, failed: 0 });

  const worker = async () => {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= uniqueUrls.length) break;
      if (options?.signal?.aborted) break;

      const url = uniqueUrls[idx];
      let ok = false;

      // Fast path: if already cached and not forcing refresh, skip network round-trip
      if (!options?.forceRefresh) {
        const existing = await chapterCache.match(url);
        if (existing) {
          ok = true;
        }
      }

      if (!ok) {
        const cacheMode: RequestCache = options?.forceRefresh ? 'reload' : 'default';
        for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
          try {
            const res = await fetchWithTimeout(url, cacheMode, REQUEST_TIMEOUT_MS, options?.signal);
            if (!res.ok) {
              throw new Error(`HTTP ${res.status}`);
            }
            await chapterCache.put(url, res.clone());
            if (url.endsWith('.json')) {
              await jsonCache.put(url, res.clone());
            } else if (url.endsWith('.webp') || url.endsWith('.svg')) {
              await mediaCache.put(url, res.clone());
            }
            ok = true;
            break;
          } catch (err) {
            if (options?.signal?.aborted) break;
            if (attempt === MAX_RETRIES) {
              const shortName = url.split('/').pop() || url;
              failedItems.push(`${shortName} (${err instanceof Error ? err.message : 'network'})`);
            }
          }
        }
      }

      if (!ok) failed += 1;
      done += 1;
      onProgress?.({ done, total, failed, currentUrl: url });
    }
  };

  const poolSize = Math.min(MAX_CONCURRENCY, uniqueUrls.length);
  await Promise.all(Array.from({ length: poolSize }, () => worker()));

  if (options?.signal?.aborted) {
    throw new Error('ذخیره آفلاین لغو شد.');
  }

  if (failed > 0) {
    throw new Error(
      `ذخیره ${failed} فایل از ${total} فایل ناموفق بود (${failedItems.slice(0, 2).join('، ')}). اتصال اینترنت را بررسی و دوباره تلاش کنید.`
    );
  }

  return { cachedCount: total, totalCount: total };
}

export async function removeChapterOfflineCache(chapter: ChapterManifestEntry): Promise<void> {
  if (typeof caches === 'undefined') return;
  const cache = await caches.open(OFFLINE_CHAPTER_CACHE);
  await Promise.all(
    getSafeChapterOfflineRelPaths(chapter).map((rel) => cache.delete(syncedUrl(rel)))
  );
}

export async function getStorageQuotaEstimate(): Promise<{ usage: number; quota: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
  try {
    const est = await navigator.storage.estimate();
    return {
      usage: est.usage ?? 0,
      quota: est.quota ?? 0,
    };
  } catch {
    return null;
  }
}
