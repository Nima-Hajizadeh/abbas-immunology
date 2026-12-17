import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  BookOpen,
  Zap,
  FileText,
  Search,
  Maximize2,
  Minimize2,
  Type,
  Sun,
  Moon,
  ChevronDown,
  ChevronUp,
  List,
  X,
  PanelRightOpen,
  PanelRightClose,
  FileDown,
  Loader2,
  Check,
  Dna,
  Highlighter,
  WifiOff,
} from 'lucide-react';
import type {
  ChapterManifestEntry,
  HighlightColor,
  LayerId,
  Manifest,
  Molecule,
  PdfLayerKey,
  ReaderPrefs,
  ThemeMode,
} from '../types';
import { appDb, deleteAnnotation, getChapterScrollProgress, saveAnnotation, saveChapterScrollProgress } from '../db/appDb';
import { useChapterBundleQuery, useChapterPrefetch } from '../hooks/useDataQueries';
import { getReaderPrefs, saveReaderPrefs } from '../utils/prefs';
import { toFa } from '../utils/bidi';
import {
  PDF_LAYER_META,
  buildPdfFilename,
  downloadPdfDirect,
  formatFileSizeFa,
  resolvePdfUrl,
} from '../utils/pdfDownload';
import { cacheChapterOffline, getChapterOfflineStatus } from '../utils/offlineCache';
import ChapterContentRenderer from '../components/ChapterContentRenderer';
import MoleculeDetailContent from '../components/MoleculeDetailContent';
import BottomSheet from '../components/BottomSheet';

const LAYERS: { id: LayerId; label: string; icon: typeof BookOpen }[] = [
  { id: 'full', label: 'جزوه کامل', icon: BookOpen },
  { id: 'quick', label: 'مرور سریع', icon: Zap },
  { id: 'exam-sheet', label: 'شب امتحان', icon: FileText },
];

const FONT_SIZE_MAP: Record<ReaderPrefs['fontSize'], { label: string; css: string }> = {
  sm: { label: 'کوچک', css: '0.95rem' },
  md: { label: 'متوسط', css: '1.04rem' },
  lg: { label: 'بزرگ', css: '1.15rem' },
};

const LINE_HEIGHT_MAP: Record<ReaderPrefs['lineHeight'], { label: string; css: string }> = {
  compact: { label: 'فشرده', css: '1.85' },
  comfortable: { label: 'استاندارد', css: '2.0' },
  relaxed: { label: 'باز', css: '2.18' },
};

interface ChapterStudyViewProps {
  manifest: Manifest | undefined;
  selectedChapterNum: number;
  activeLayer: LayerId;
  targetHeadingId?: string;
  onSelectChapter: (chNum: number, layer?: LayerId) => void;
  onChangeLayer: (layer: LayerId) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  onSelectMolecule: (moleculeId: string) => void;
  inspectedMolecule: Molecule | null;
  inspectedMoleculeId: string | null;
  onClearMolecule: () => void;
  onOpenPdfCenter: () => void;
}

export default function ChapterStudyView({
  manifest,
  selectedChapterNum,
  activeLayer,
  targetHeadingId,
  onSelectChapter,
  onChangeLayer,
  theme,
  onToggleTheme,
  focusMode,
  onToggleFocusMode,
  onSelectMolecule,
  inspectedMolecule,
  inspectedMoleculeId,
  onClearMolecule,
  onOpenPdfCenter,
}: ChapterStudyViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [chapterFilter, setChapterFilter] = useState('');
  const [expandAllCases, setExpandAllCases] = useState(false);
  const [annotationMode, setAnnotationMode] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [typoOpen, setTypoOpen] = useState(false);
  const [readerPrefs, setReaderPrefs] = useState<ReaderPrefs>(getReaderPrefs);
  const [activeHeadingId, setActiveHeadingId] = useState('');
  const [downloadingKey, setDownloadingKey] = useState<PdfLayerKey | null>(null);
  const [downloadedKey, setDownloadedKey] = useState<PdfLayerKey | null>(null);
  const [mobileSheet, setMobileSheet] = useState<'none' | 'chapters' | 'toc'>('none');
  const [offlineCached, setOfflineCached] = useState(false);
  const [cachingOffline, setCachingOffline] = useState(false);

  const prefetchChapter = useChapterPrefetch();
  const scrollRestoredForKeyRef = useRef<string>('');
  const chapters = manifest?.chapters || [];

  const activeMeta: ChapterManifestEntry | null = useMemo(() => {
    if (!chapters.length) return null;
    return (
      chapters.find((c) => c.chapter === selectedChapterNum) ||
      chapters.find((c) => c.processed) ||
      chapters[0]
    );
  }, [chapters, selectedChapterNum]);

  const { data: chapterBundle, isLoading } = useChapterBundleQuery(
    activeMeta?.code,
    Boolean(activeMeta?.processed)
  );

  // Reactive personal highlights & notes from Dexie
  const annotations =
    useLiveQuery(
      () =>
        activeMeta?.code
          ? appDb.annotations
              .where('[chapterCode+layer]')
              .equals([activeMeta.code, activeLayer])
              .toArray()
          : [],
      [activeMeta?.code, activeLayer]
    ) ?? [];

  useEffect(() => {
    saveReaderPrefs(readerPrefs);
  }, [readerPrefs]);

  // Check offline cache status for active chapter
  useEffect(() => {
    if (!activeMeta?.processed) {
      setOfflineCached(false);
      return;
    }
    let alive = true;
    void getChapterOfflineStatus(activeMeta).then((st) => {
      if (alive) setOfflineCached(st.cached);
    });
    return () => {
      alive = false;
    };
  }, [activeMeta]);

  const filteredChapters = useMemo(() => {
    const q = chapterFilter.trim().toLowerCase();
    if (!q) return chapters;
    return chapters.filter(
      (c) =>
        String(c.chapter).includes(q) ||
        (c.title_en || '').toLowerCase().includes(q) ||
        (c.title_fa || '').toLowerCase().includes(q)
    );
  }, [chapters, chapterFilter]);

  const currentLayerData = chapterBundle?.layers?.[activeLayer] ?? null;
  const headings = currentLayerData?.headings ?? [];
  const blocks = currentLayerData?.blocks ?? [];

  // Restore scroll position or jump to target heading after chapter renders
  useEffect(() => {
    if (!activeMeta?.code || !currentLayerData) return;
    const key = `${activeMeta.code}:${activeLayer}:${targetHeadingId || ''}`;
    if (scrollRestoredForKeyRef.current === key) return;
    scrollRestoredForKeyRef.current = key;

    if (targetHeadingId) {
      window.setTimeout(() => {
        const el = document.getElementById(targetHeadingId);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          setActiveHeadingId(targetHeadingId);
        }
      }, 60);
      return;
    }

    let alive = true;
    void getChapterScrollProgress(activeMeta.code, activeLayer).then((rec) => {
      if (!alive || !rec?.scrollY || rec.scrollY < 40) return;
      window.requestAnimationFrame(() => {
        window.scrollTo({ top: rec.scrollY, behavior: 'auto' });
      });
    });
    return () => {
      alive = false;
    };
  }, [activeMeta?.code, activeLayer, currentLayerData, targetHeadingId]);

  // Debounced scroll position persistence + Mini TOC active heading tracker
  useEffect(() => {
    if (!activeMeta?.code || !currentLayerData) return;
    let saveTimer: number | undefined;

    const handleScroll = () => {
      if (headings.length > 0) {
        let current = headings[0]?.id || '';
        for (const h of headings) {
          const el = document.getElementById(h.id);
          if (el) {
            const rect = el.getBoundingClientRect();
            if (rect.top <= 135) {
              current = h.id;
            }
          }
        }
        setActiveHeadingId(current);
      }

      if (saveTimer !== undefined) window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        const maxScroll = Math.max(
          1,
          document.documentElement.scrollHeight - window.innerHeight
        );
        const pct = Math.round((window.scrollY / maxScroll) * 100);
        void saveChapterScrollProgress(activeMeta.code, activeLayer, window.scrollY, pct);
      }, 320);
    };

    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (saveTimer !== undefined) window.clearTimeout(saveTimer);
    };
  }, [activeMeta?.code, activeLayer, headings, currentLayerData]);

  const scrollToHeading = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setActiveHeadingId(id);
      setMobileSheet('none');
    }
  };

  const handleDirectDownload = async (layerKey: PdfLayerKey) => {
    if (!activeMeta) return;
    const url = resolvePdfUrl(activeMeta, layerKey);
    const filename = buildPdfFilename(activeMeta.code, layerKey);
    setDownloadingKey(layerKey);
    try {
      await downloadPdfDirect(url, filename);
      setDownloadedKey(layerKey);
      window.setTimeout(() => setDownloadedKey(null), 2400);
    } catch {
      // user can retry
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleQuickCacheOffline = async () => {
    if (!activeMeta) return;
    setCachingOffline(true);
    try {
      await cacheChapterOffline(activeMeta);
      setOfflineCached(true);
    } finally {
      setCachingOffline(false);
    }
  };

  const handleSaveAnnotation = async (input: {
    blockId: string;
    selectedText?: string;
    note: string;
    color: HighlightColor;
  }) => {
    if (!activeMeta?.code) return;
    await saveAnnotation({
      chapterCode: activeMeta.code,
      layer: activeLayer,
      ...input,
    });
  };

  const readerStyleVars = {
    '--reader-font-size': FONT_SIZE_MAP[readerPrefs.fontSize]?.css || '1.04rem',
    '--reader-line-height': LINE_HEIGHT_MAP[readerPrefs.lineHeight]?.css || '2.0',
  } as React.CSSProperties;

  const hasLeftPanel = !focusMode && (headings.length > 0 || Boolean(inspectedMoleculeId));

  const renderChapterListItems = (onPick?: () => void) => (
    <div className="space-y-2">
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute right-2.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={chapterFilter}
          onChange={(e) => setChapterFilter(e.target.value)}
          placeholder="فیلتر فصل..."
          className="w-full pr-8 pl-2.5 py-1.5 text-xs rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:outline-none focus:border-[var(--border-strong)]"
        />
      </div>
      <div className="max-h-[68vh] overflow-y-auto space-y-0.5 pl-1">
        {filteredChapters.map((ch) => {
          const active = activeMeta?.chapter === ch.chapter;
          return (
            <button
              key={ch.code}
              type="button"
              onMouseEnter={() => prefetchChapter(ch.code, ch.processed)}
              onFocus={() => prefetchChapter(ch.code, ch.processed)}
              onClick={() => {
                onSelectChapter(ch.chapter, activeLayer);
                onPick?.();
              }}
              className={`w-full text-right px-2.5 py-2 rounded-lg transition-colors flex items-start gap-2 ${
                active
                  ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/60 hover:text-[var(--text-primary)]'
              }`}
            >
              <span
                className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${
                  ch.processed ? 'bg-[var(--success)]' : 'bg-[var(--border-strong)]'
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs leading-5 truncate">
                  {toFa(ch.chapter)}. {ch.title_fa || ch.title_en}
                </div>
                {ch.title_fa && (
                  <div className="text-[10px] text-[var(--text-muted)] truncate" dir="ltr">
                    {ch.title_en}
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );

  const renderTocItems = () => (
    <nav className="space-y-0.5 max-h-[62vh] overflow-y-auto pl-1">
      {headings.map((h) => {
        const isCurr = activeHeadingId === h.id;
        return (
          <button
            key={h.id}
            type="button"
            onClick={() => scrollToHeading(h.id)}
            className={`w-full text-right py-1.5 px-2.5 rounded-lg text-xs leading-5 transition-colors block ${
              h.level === 3 ? 'pr-5 text-[11px]' : ''
            } ${
              isCurr
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
            }`}
          >
            {h.title}
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="relative w-full">
      <div
        className={`grid gap-6 xl:gap-8 items-start w-full ${
          focusMode
            ? 'grid-cols-1'
            : sidebarOpen
              ? hasLeftPanel
                ? 'grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,1fr)_280px] 2xl:grid-cols-[256px_minmax(0,1fr)_310px]'
                : 'grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)]'
              : hasLeftPanel
                ? 'grid-cols-1 xl:grid-cols-[minmax(0,1fr)_290px] 2xl:grid-cols-[minmax(0,1fr)_320px]'
                : 'grid-cols-1'
        }`}
      >
        {/* Right Sidebar (RTL Start): Desktop Chapter Rail */}
        {!focusMode && sidebarOpen && (
          <aside className="hidden lg:block lg:sticky lg:top-20">
            <div className="lg:border-l lg:border-[var(--border-subtle)] lg:pl-4">
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-xs font-semibold text-[var(--text-muted)]">
                  فصل‌های کتاب ({toFa(chapters.length)})
                </span>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  title="بستن فهرست فصل‌ها"
                >
                  <PanelRightClose className="w-3.5 h-3.5" />
                </button>
              </div>
              {renderChapterListItems()}
            </div>
          </aside>
        )}

        {/* Center Full-Width Reading Column */}
        <article className="min-w-0 w-full pb-12" style={readerStyleVars}>
          {/* Mobile Quick Controls Bar (Chapters + Mini TOC Bottom Sheets) */}
          {!focusMode && (
            <div className="flex lg:hidden items-center gap-2 mb-4">
              <button
                type="button"
                onClick={() => setMobileSheet('chapters')}
                className="flex-1 min-w-0 inline-flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)]"
                data-testid="mobile-chapters-trigger"
              >
                <span className="truncate">
                  فصل {toFa(activeMeta?.chapter || selectedChapterNum)}:{' '}
                  {activeMeta?.title_fa || activeMeta?.title_en}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 mr-1" />
              </button>
              {headings.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMobileSheet('toc')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] shrink-0"
                  data-testid="mobile-toc-trigger"
                >
                  <List className="w-3.5 h-3.5" />
                  <span>فهرست</span>
                </button>
              )}
            </div>
          )}

          {/* Chapter Title & Quiet Reader Controls */}
          <header className="pb-5 mb-6 border-b border-[var(--border-subtle)] space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                  {!focusMode && !sidebarOpen && (
                    <button
                      type="button"
                      onClick={() => setSidebarOpen(true)}
                      className="hidden lg:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
                    >
                      <PanelRightOpen className="w-3.5 h-3.5" />
                      فصل‌ها
                    </button>
                  )}
                  <span className="font-semibold text-[var(--accent-text)]">
                    فصل {toFa(activeMeta?.chapter || selectedChapterNum)}
                  </span>
                  {chapterBundle?.abbas_pages && (
                    <>
                      <span>·</span>
                      <span>
                        صفحات ابولعباس:{' '}
                        <span className="en-term" dir="ltr">
                          {chapterBundle.abbas_pages}
                        </span>
                      </span>
                    </>
                  )}
                  {activeMeta?.processed && activeMeta.offline_bytes > 0 && (
                    <>
                      <span>·</span>
                      <button
                        type="button"
                        onClick={() => void handleQuickCacheOffline()}
                        disabled={cachingOffline}
                        className={`inline-flex items-center gap-1 transition-colors ${
                          offlineCached
                            ? 'text-[var(--success)] font-medium'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                        title="ذخیره این فصل برای مطالعه کاملاً آفلاین"
                      >
                        {cachingOffline ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : offlineCached ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <WifiOff className="w-3 h-3" />
                        )}
                        <span>
                          {offlineCached
                            ? 'ذخیره آفلاین شد'
                            : `آفلاین (${formatFileSizeFa(activeMeta.offline_bytes)})`}
                        </span>
                      </button>
                    </>
                  )}
                </div>

                <h1 className="text-xl sm:text-2xl lg:text-[26px] font-bold text-[var(--text-primary)] leading-snug">
                  {chapterBundle?.title_fa ||
                    activeMeta?.title_fa ||
                    activeMeta?.title_en ||
                    `فصل ${toFa(selectedChapterNum)}`}
                </h1>
                {(chapterBundle?.title_en || activeMeta?.title_en) && (
                  <p className="text-xs sm:text-sm text-[var(--text-secondary)]" dir="ltr">
                    {chapterBundle?.title_en || activeMeta?.title_en}
                  </p>
                )}
              </div>

              {/* Compact Control Icons */}
              <div className="flex items-center gap-1.5 flex-wrap">
                {focusMode && (
                  <button
                    type="button"
                    onClick={onToggleTheme}
                    className="p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                    title="تغییر تم"
                  >
                    {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setAnnotationMode((v) => !v)}
                  data-testid="toggle-annotation-mode"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors border ${
                    annotationMode
                      ? 'bg-[var(--trap-bg)] border-[var(--trap-bar)] text-[var(--trap-bar)] font-semibold'
                      : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                  title="با فعال کردن این حالت، روی هر پاراگراف کلیک کنید تا هایلایت یا یادداشت شخصی ثبت شود"
                >
                  <Highlighter className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">هایلایت و یادداشت</span>
                  {annotations.length > 0 && (
                    <span className="px-1.5 rounded-full bg-[var(--bg-surface)] text-[10px]">
                      {toFa(annotations.length)}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setSearchOpen((o) => !o)}
                  className={`p-2 rounded-lg transition-colors ${
                    searchOpen
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                  title="جستجو درون فصل"
                  aria-label="جستجو درون فصل"
                >
                  <Search className="w-4 h-4" />
                </button>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setTypoOpen((o) => !o)}
                    className={`p-2 rounded-lg transition-colors ${
                      typoOpen
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                    title="تنظیم فونت و فاصله خطوط"
                    aria-label="تنظیم فونت"
                  >
                    <Type className="w-4 h-4" />
                  </button>

                  {typoOpen && (
                    <div className="absolute left-0 mt-2 w-60 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-lg p-3.5 z-30 space-y-3 animate-fade-in">
                      <div>
                        <div className="text-[11px] text-[var(--text-muted)] mb-1.5">اندازه متن</div>
                        <div className="grid grid-cols-3 gap-1">
                          {(Object.keys(FONT_SIZE_MAP) as ReaderPrefs['fontSize'][]).map((k) => (
                            <button
                              key={k}
                              type="button"
                              onClick={() => setReaderPrefs((p) => ({ ...p, fontSize: k }))}
                              className={`py-1 rounded-lg text-xs ${
                                readerPrefs.fontSize === k
                                  ? 'bg-[var(--text-primary)] text-[var(--bg-page)] font-medium'
                                  : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                              }`}
                            >
                              {FONT_SIZE_MAP[k].label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[var(--text-muted)] mb-1.5">فاصله خطوط</div>
                        <div className="grid grid-cols-3 gap-1">
                          {(Object.keys(LINE_HEIGHT_MAP) as ReaderPrefs['lineHeight'][]).map((k) => (
                            <button
                              key={k}
                              type="button"
                              onClick={() => setReaderPrefs((p) => ({ ...p, lineHeight: k }))}
                              className={`py-1 rounded-lg text-xs ${
                                readerPrefs.lineHeight === k
                                  ? 'bg-[var(--text-primary)] text-[var(--bg-page)] font-medium'
                                  : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                              }`}
                            >
                              {LINE_HEIGHT_MAP[k].label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onToggleFocusMode}
                  data-testid="focus-mode-toggle"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors border ${
                    focusMode
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent font-semibold'
                      : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                  title="حالت تمرکز (میانبر F)"
                >
                  {focusMode ? (
                    <>
                      <Minimize2 className="w-3.5 h-3.5" />
                      <span>خروج از تمرکز</span>
                    </>
                  ) : (
                    <>
                      <Maximize2 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">حالت تمرکز</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Layer Switcher + Case Toggle + Quick Direct PDF Bar */}
            {activeMeta?.processed && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
                  {LAYERS.map((layer) => {
                    const Icon = layer.icon;
                    const isActive = activeLayer === layer.id;
                    const available =
                      (layer.id === 'full' && activeMeta.has_full) ||
                      (layer.id === 'quick' && activeMeta.has_quick) ||
                      (layer.id === 'exam-sheet' && activeMeta.has_exam_sheet);
                    return (
                      <button
                        key={layer.id}
                        type="button"
                        disabled={!available}
                        onClick={() => onChangeLayer(layer.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-colors ${
                          isActive
                            ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-sm'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{layer.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {activeLayer === 'full' && (
                    <button
                      type="button"
                      onClick={() => setExpandAllCases((v) => !v)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] border border-[var(--border-subtle)]"
                    >
                      {expandAllCases ? (
                        <>
                          <ChevronUp className="w-3.5 h-3.5" /> بستن کیس‌ها
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3.5 h-3.5" /> باز کردن کیس‌ها
                        </>
                      )}
                    </button>
                  )}

                  {activeMeta.pdf_outputs && Object.values(activeMeta.pdf_outputs).some(Boolean) && (
                    <div className="hidden sm:inline-flex items-center gap-1">
                      {PDF_LAYER_META.filter((m) => activeMeta.pdf_outputs?.[m.key]).map((meta) => {
                        const busy = downloadingKey === meta.key;
                        const done = downloadedKey === meta.key;
                        return (
                          <button
                            key={meta.key}
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDirectDownload(meta.key)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors"
                            title={`دانلود مستقیم PDF ${meta.label}`}
                          >
                            {busy ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : done ? (
                              <Check className="w-3 h-3 text-[var(--success)]" />
                            ) : (
                              <FileDown className="w-3 h-3" />
                            )}
                            <span>{meta.shortLabel}</span>
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={onOpenPdfCenter}
                        className="text-[11px] text-[var(--accent-text)] hover:underline px-1.5"
                      >
                        همه PDFها
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Annotation Mode Helper Banner */}
            {annotationMode && (
              <div className="rounded-xl px-3.5 py-2.5 bg-[var(--trap-bg)] border border-[var(--trap-bar)]/40 text-xs text-[var(--text-primary)] flex items-center justify-between gap-2 animate-fade-in">
                <span>
                  حالت هایلایت و یادداشت فعال است — روی هر پاراگراف کلیک کنید تا هایلایت رنگی و یادداشت شخصی ثبت شود.
                </span>
                <button
                  type="button"
                  onClick={() => setAnnotationMode(false)}
                  className="text-[11px] font-semibold text-[var(--trap-bar)] shrink-0"
                >
                  اتمام
                </button>
              </div>
            )}

            {/* In-Chapter Quick Search */}
            {searchOpen && (
              <div className="flex items-center gap-2 pt-1 animate-fade-in">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="هایلایت کلیدواژه درون این فصل..."
                    className="w-full pr-9 pl-8 py-2 text-xs rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent)]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </header>

          {/* Main Pre-Compiled Content Body */}
          {!activeMeta?.processed ? (
            <div className="py-16 px-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-center space-y-2">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                فصل {toFa(activeMeta?.chapter || selectedChapterNum)} هنوز پردازش نشده است.
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                با دستور <span dir="ltr" className="en-term">/add-chapter</span> می‌توانید این فصل را مستقیماً از کتاب ابولعباس تولید کنید.
              </p>
            </div>
          ) : isLoading ? (
            <div className="py-20 text-center text-sm text-[var(--text-muted)] flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              در حال بارگذاری فصل...
            </div>
          ) : !currentLayerData ? (
            <div className="py-16 text-center text-sm text-[var(--text-muted)]">
              این لایه برای فصل انتخاب‌شده موجود نیست.
            </div>
          ) : (
            <ChapterContentRenderer
              blocks={blocks}
              chapterCode={activeMeta.code}
              layer={activeLayer}
              searchQuery={searchQuery}
              forceExpandAll={expandAllCases}
              annotationMode={annotationMode}
              annotations={annotations}
              onSelectMolecule={onSelectMolecule}
              onSaveAnnotation={handleSaveAnnotation}
              onDeleteAnnotation={deleteAnnotation}
            />
          )}
        </article>

        {/* Left Sticky Panel (XL+ Desktop): Interactive Molecule Card + Mini TOC */}
        {hasLeftPanel && (
          <aside className="hidden xl:block xl:sticky xl:top-20 space-y-5">
            {inspectedMoleculeId && (
              <div
                className="rounded-xl bg-[var(--bg-surface)] border border-[var(--accent)]/40 shadow-sm overflow-hidden animate-fade-in"
                data-testid="desktop-molecule-panel"
              >
                <div className="flex items-start justify-between gap-2 px-4 py-3 bg-[var(--accent-soft)]/70 border-b border-[var(--border-subtle)]">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--accent-text)]">
                      <Dna className="w-3.5 h-3.5 shrink-0" />
                      <span>جزئیات مولکول</span>
                    </div>
                    <h3
                      className="text-sm font-bold text-[var(--text-primary)] mt-0.5 leading-snug"
                      dir="ltr"
                    >
                      {inspectedMolecule ? inspectedMolecule.name : inspectedMoleculeId}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={onClearMolecule}
                    className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                    aria-label="بستن جزئیات مولکول"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="p-4 max-h-[54vh] overflow-y-auto">
                  <MoleculeDetailContent
                    molecule={inspectedMolecule}
                    fallbackId={inspectedMoleculeId}
                    compact
                    onJumpChapter={(chNum) => onSelectChapter(chNum, 'full')}
                  />
                </div>
              </div>
            )}

            {headings.length > 0 && (
              <div className="border-r border-[var(--border-subtle)] pr-3.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)] mb-2.5">
                  <List className="w-3.5 h-3.5" />
                  <span>فهرست مطالب فصل</span>
                </div>
                {renderTocItems()}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Mobile Bottom Sheet for Chapters */}
      <BottomSheet
        open={mobileSheet === 'chapters'}
        onClose={() => setMobileSheet('none')}
        title={`فصل‌های کتاب (${toFa(chapters.length)})`}
      >
        {renderChapterListItems(() => setMobileSheet('none'))}
      </BottomSheet>

      {/* Mobile Bottom Sheet for Mini TOC */}
      <BottomSheet
        open={mobileSheet === 'toc'}
        onClose={() => setMobileSheet('none')}
        title="فهرست مطالب فصل"
      >
        {renderTocItems()}
      </BottomSheet>
    </div>
  );
}
