import { useCallback, useEffect, useRef, useState } from 'react';
import type { SearchResultItem } from '../types';
import { syncedUrl } from '../utils/url';

export type SearchFilterKind = 'all' | 'section' | 'molecule' | 'question' | 'chapter';

export function useSearchWorker() {
  const workerRef = useRef<Worker | null>(null);
  const reqIdRef = useRef(0);
  const [isReady, setIsReady] = useState(false);
  const [docCount, setDocCount] = useState(0);
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [searching, setSearching] = useState(false);

  const ensureWorker = useCallback(() => {
    if (workerRef.current || typeof Worker === 'undefined') return;
    const worker = new Worker(new URL('../workers/search.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (event: MessageEvent<{ type: string; count?: number; requestId?: number; results?: SearchResultItem[] }>) => {
      const data = event.data;
      if (data.type === 'ready') {
        setIsReady(true);
        setDocCount(data.count ?? 0);
      } else if (data.type === 'results') {
        if (data.requestId === reqIdRef.current) {
          setResults(data.results ?? []);
          setSearching(false);
        }
      }
    };
    const indexUrl = new URL(syncedUrl('search-index.json'), window.location.href).href;
    worker.postMessage({ type: 'init', indexUrl });
    workerRef.current = worker;
  }, []);

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  const search = useCallback(
    (query: string, kind: SearchFilterKind = 'all', limit = 30) => {
      ensureWorker();
      const trimmed = query.trim();
      reqIdRef.current += 1;
      const reqId = reqIdRef.current;
      if (trimmed.length < 2) {
        setResults([]);
        setSearching(false);
        return;
      }
      setSearching(true);
      workerRef.current?.postMessage({
        type: 'search',
        requestId: reqId,
        query: trimmed,
        kind,
        limit,
      });
    },
    [ensureWorker]
  );

  return { ensureWorker, isReady, docCount, results, searching, search };
}
