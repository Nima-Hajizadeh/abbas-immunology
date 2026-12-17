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

export interface ChapterOfflineStatus {
  cached: boolean;
  cachedCount: number;
  totalCount: number;
}

export async function getChapterOfflineStatus(
  chapter: ChapterManifestEntry
): Promise<ChapterOfflineStatus> {
  const urls = chapter.offline_urls || [];
  if (typeof caches === 'undefined' || urls.length === 0) {
    return { cached: false, cachedCount: 0, totalCount: urls.length };
  }
  try {
    const cache = await caches.open(OFFLINE_CHAPTER_CACHE);
    let hit = 0;
    for (const rel of urls) {
      const match = await cache.match(syncedUrl(rel));
      if (match) hit += 1;
    }
    return {
      cached: hit === urls.length && urls.length > 0,
      cachedCount: hit,
      totalCount: urls.length,
    };
  } catch {
    return { cached: false, cachedCount: 0, totalCount: urls.length };
  }
}

export async function cacheChapterOffline(
  chapter: ChapterManifestEntry,
  onProgress?: (done: number, total: number) => void
): Promise<void> {
  if (typeof caches === 'undefined') {
    throw new Error('مرورگر از Cache Storage پشتیبانی نمی‌کند.');
  }
  const [chapterCache, jsonCache, mediaCache] = await Promise.all([
    caches.open(OFFLINE_CHAPTER_CACHE),
    caches.open(WORKBOX_JSON_CACHE),
    caches.open(WORKBOX_MEDIA_CACHE),
  ]);

  const allUrls = [
    getBaseUrl(),
    ...CORE_OFFLINE_REL_PATHS.map((p) => syncedUrl(p)),
    ...(chapter.offline_urls || []).map((p) => syncedUrl(p)),
  ];

  const uniqueUrls = Array.from(new Set(allUrls));
  let done = 0;
  for (const url of uniqueUrls) {
    const res = await fetch(url, { cache: 'reload' });
    if (res.ok) {
      await chapterCache.put(url, res.clone());
      if (url.endsWith('.json')) {
        await jsonCache.put(url, res.clone());
      } else if (url.endsWith('.webp') || url.endsWith('.svg')) {
        await mediaCache.put(url, res.clone());
      }
    }
    done += 1;
    onProgress?.(done, uniqueUrls.length);
  }
}

export async function removeChapterOfflineCache(chapter: ChapterManifestEntry): Promise<void> {
  if (typeof caches === 'undefined') return;
  const cache = await caches.open(OFFLINE_CHAPTER_CACHE);
  for (const rel of chapter.offline_urls || []) {
    await cache.delete(syncedUrl(rel));
  }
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
