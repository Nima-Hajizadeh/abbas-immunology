import { useCallback, useEffect, useState } from 'react';
import type { AppRoute, LayerId, QBankQuestionType, RouteTab } from '../types';

const VALID_TABS = new Set<RouteTab>([
  'study',
  'qbank',
  'srs',
  'pdfs',
  'molecules',
  'dashboard',
  'settings',
]);

const VALID_LAYERS = new Set<LayerId>(['full', 'quick', 'exam-sheet']);
const VALID_QTYPES = new Set<QBankQuestionType>([
  'clinical',
  'experimental',
  'conceptual',
  'data_analysis',
]);

export function parseHashRoute(hashStr: string): AppRoute {
  const cleaned = (hashStr || '').replace(/^#\/?/, '');
  if (!cleaned) {
    return { tab: 'study' };
  }

  const [pathPart, queryPart] = cleaned.split('?', 2);
  const segments = pathPart.split('/').filter(Boolean);
  const params = new URLSearchParams(queryPart || '');

  const rawTab = (segments[0] || 'study') as RouteTab;
  const tab: RouteTab = VALID_TABS.has(rawTab) ? rawTab : 'study';

  const route: AppRoute = { tab };

  if (tab === 'study') {
    if (segments[1]) {
      const m = segments[1].match(/^ch?(\d+)$/i);
      if (m) route.chapter = Number(m[1]);
    }
    if (segments[2] && VALID_LAYERS.has(segments[2] as LayerId)) {
      route.layer = segments[2] as LayerId;
    }
    const h = params.get('h');
    if (h) route.headingId = h;
  } else if (tab === 'qbank') {
    const sub = params.get('tab');
    if (sub === 'practice' || sub === 'wrong' || sub === 'browse') {
      route.qbankSubTab = sub;
    }
    const ch = params.get('ch');
    if (ch) route.qbankChapter = ch;
    const q = params.get('q');
    if (q) route.questionId = q;
    const t = params.get('type');
    if (t && VALID_QTYPES.has(t as QBankQuestionType)) {
      route.qbankType = t as QBankQuestionType;
    }
  } else if (tab === 'molecules') {
    const id = params.get('id');
    if (id) route.moleculeId = id;
  }

  return route;
}

export function buildHashRoute(route: AppRoute): string {
  const params = new URLSearchParams();
  if (route.tab === 'study') {
    const chPart = route.chapter ? `/ch${String(route.chapter).padStart(2, '0')}` : '';
    const layerPart = route.chapter && route.layer ? `/${route.layer}` : '';
    if (route.headingId) params.set('h', route.headingId);
    const qs = params.toString();
    return `#/study${chPart}${layerPart}${qs ? `?${qs}` : ''}`;
  }
  if (route.tab === 'qbank') {
    if (route.qbankSubTab && route.qbankSubTab !== 'practice') params.set('tab', route.qbankSubTab);
    if (route.qbankChapter) params.set('ch', route.qbankChapter);
    if (route.questionId) params.set('q', route.questionId);
    if (route.qbankType) params.set('type', route.qbankType);
    const qs = params.toString();
    return `#/qbank${qs ? `?${qs}` : ''}`;
  }
  if (route.tab === 'molecules') {
    if (route.moleculeId) params.set('id', route.moleculeId);
    const qs = params.toString();
    return `#/molecules${qs ? `?${qs}` : ''}`;
  }
  return `#/${route.tab}`;
}

export function useHashRoute(): {
  route: AppRoute;
  navigate: (next: AppRoute, replace?: boolean) => void;
} {
  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined' ? parseHashRoute(window.location.hash) : { tab: 'study' }
  );

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHashRoute(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback((next: AppRoute, replace = false) => {
    const targetHash = buildHashRoute(next);
    if (typeof window !== 'undefined') {
      if (window.location.hash !== targetHash) {
        if (replace) {
          window.history.replaceState(null, '', targetHash);
          setRoute(next);
        } else {
          window.location.hash = targetHash;
        }
      } else {
        setRoute(next);
      }
    } else {
      setRoute(next);
    }
  }, []);

  return { route, navigate };
}
