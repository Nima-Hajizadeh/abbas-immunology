import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AnkiCardSource,
  CompiledChapterBundle,
  Manifest,
  Molecule,
  QBankIndexEntry,
  QBankQuestion,
} from '../types';
import { syncedUrl } from '../utils/url';

export const OFFLINE_CACHE_NAME = 'abbas-offline-chapters-v1';

async function fetchJsonWithOfflineFallback<T>(relPath: string): Promise<T> {
  const url = syncedUrl(relPath);
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${relPath}`);
    return (await res.json()) as T;
  } catch (err) {
    if (typeof caches !== 'undefined') {
      const cached = await caches.match(url);
      if (cached && cached.ok) {
        return (await cached.json()) as T;
      }
    }
    throw err;
  }
}

export function useManifestQuery() {
  return useQuery<Manifest>({
    queryKey: ['manifest'],
    queryFn: () => fetchJsonWithOfflineFallback<Manifest>('manifest.json'),
    staleTime: 1000 * 60 * 30,
  });
}

export function useMoleculesQuery() {
  return useQuery<Molecule[]>({
    queryKey: ['molecules'],
    queryFn: async () => {
      const data = await fetchJsonWithOfflineFallback<Molecule[] | { molecules?: Molecule[] }>(
        'molecules-db.json'
      );
      return Array.isArray(data) ? data : data.molecules || [];
    },
    staleTime: 1000 * 60 * 30,
  });
}

export function useQBankIndexQuery() {
  return useQuery<QBankIndexEntry[]>({
    queryKey: ['qbank-index'],
    queryFn: () => fetchJsonWithOfflineFallback<QBankIndexEntry[]>('qbank/index.json'),
    staleTime: 1000 * 60 * 30,
  });
}

export function useAnkiCardsQuery() {
  return useQuery<AnkiCardSource[]>({
    queryKey: ['anki-cards'],
    queryFn: () => fetchJsonWithOfflineFallback<AnkiCardSource[]>('anki-cards.json'),
    staleTime: 1000 * 60 * 30,
  });
}

export function useChapterBundleQuery(code: string | undefined, enabled: boolean) {
  return useQuery<CompiledChapterBundle>({
    queryKey: ['chapter', code],
    queryFn: () => fetchJsonWithOfflineFallback<CompiledChapterBundle>(`chapters/${code}.json`),
    enabled: Boolean(code) && enabled,
    staleTime: 1000 * 60 * 60,
  });
}

export function useChapterPrefetch() {
  const queryClient = useQueryClient();
  return (code: string, processed: boolean) => {
    if (!processed || !code) return;
    void queryClient.prefetchQuery({
      queryKey: ['chapter', code],
      queryFn: () => fetchJsonWithOfflineFallback<CompiledChapterBundle>(`chapters/${code}.json`),
      staleTime: 1000 * 60 * 60,
    });
  };
}

export async function fetchChapterQBank(code: string): Promise<QBankQuestion[]> {
  return fetchJsonWithOfflineFallback<QBankQuestion[]>(`qbank/${code}.json`);
}
