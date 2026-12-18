import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  BookOpen,
  Brain,
  ClipboardCheck,
  Dna,
  FileDown,
  LayoutDashboard,
  Loader2,
  Moon,
  MoreHorizontal,
  PenTool,
  Search,
  Settings,
  Sun,
} from 'lucide-react';
import type { LayerId, QBankQuestionType, RouteTab, SearchResultItem } from './types';
import { appDb, migrateLegacyLocalStorage } from './db/appDb';
import { useUserPrefs } from './context/UserPrefsContext';
import {
  useManifestQuery,
  useMoleculesQuery,
  useQBankIndexQuery,
} from './hooks/useDataQueries';
import { useHashRoute } from './utils/router';
import { toFa } from './utils/bidi';
import MoleculeModal from './components/MoleculeModal';
import SearchPalette from './components/SearchPalette';
import PomodoroWidget from './components/PomodoroWidget';
import PwaUpdateToast from './components/PwaUpdateToast';
import BottomSheet from './components/BottomSheet';

// Code-split every view for slim initial bundle & fast mobile load
const ChapterStudyView = lazy(() => import('./views/ChapterStudyView'));
const QBankView = lazy(() => import('./views/QBankView'));
const SrsReviewView = lazy(() => import('./views/SrsReviewView'));
const PdfDownloadsView = lazy(() => import('./views/PdfDownloadsView'));
const MoleculesDbView = lazy(() => import('./views/MoleculesDbView'));
const DashboardView = lazy(() => import('./views/DashboardView'));
const SettingsView = lazy(() => import('./views/SettingsView'));

const DESKTOP_NAV: { id: RouteTab; label: string; icon: typeof BookOpen }[] = [
  { id: 'study', label: 'مطالعه فصل', icon: BookOpen },
  { id: 'qbank', label: 'بانک تست', icon: ClipboardCheck },
  { id: 'srs', label: 'مرور FSRS', icon: Brain },
  { id: 'pdfs', label: 'دانلود PDFها', icon: FileDown },
  { id: 'molecules', label: 'مولکول‌ها', icon: Dna },
  { id: 'dashboard', label: 'داشبورد', icon: LayoutDashboard },
  { id: 'settings', label: 'تنظیمات و آفلاین', icon: Settings },
];

export default function App() {
  const { route, navigate } = useHashRoute();
  const { prefs, isDark, toggleLightDark } = useUserPrefs();
  const [focusMode, setFocusMode] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [isXlDesktop, setIsXlDesktop] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= 1280
  );
  const [inspectedMoleculeId, setInspectedMoleculeId] = useState<string | null>(null);

  const { data: manifest, isLoading: manifestLoading } = useManifestQuery();
  const { data: molecules = [] } = useMoleculesQuery();
  const { data: qbankIndex = [] } = useQBankIndexQuery();

  // Migrate legacy localStorage data once on startup
  useEffect(() => {
    void migrateLegacyLocalStorage();
  }, []);

  // Reactive badges from IndexedDB
  const wrongCount =
    useLiveQuery(() => appDb.qbank_attempts.filter((a) => a.inWrongBank).count(), []) ?? 0;
  const dueFsrsCount =
    useLiveQuery(() => {
      const nowIso = new Date().toISOString();
      return appDb.fsrs_cards.where('due').belowOrEqual(nowIso).count();
    }, []) ?? 0;

  useEffect(() => {
    const onResize = () => setIsXlDesktop(window.innerWidth >= 1280);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Exit focus mode & clear inspected molecule when switching tabs (including direct hash/back navigation)
  useEffect(() => {
    if (route.tab !== 'study' && focusMode) {
      setFocusMode(false);
    }
    if (route.tab === 'molecules' && route.moleculeId) {
      setInspectedMoleculeId(route.moleculeId);
    } else {
      setInspectedMoleculeId(null);
    }
    if (route.tab !== 'study') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [route.tab, route.moleculeId]);

  // Global keyboard shortcuts: Cmd/Ctrl+K (search), F (focus mode on study tab)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((o) => !o);
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'f') {
        if (route.tab === 'study' && !searchOpen) {
          e.preventDefault();
          setFocusMode((f) => !f);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [route.tab, searchOpen]);

  const defaultChapter = useMemo(() => {
    const ready = (manifest?.chapters || []).filter((c) => c.processed);
    return ready.length > 0 ? ready[ready.length - 1].chapter : 3;
  }, [manifest]);

  const selectedChapter = route.chapter ?? defaultChapter;
  const activeLayer: LayerId = route.layer ?? 'full';

  const moleculeMap = useMemo(() => {
    const map = new Map<string, (typeof molecules)[number]>();
    molecules.forEach((m) => {
      if (m?.id) map.set(m.id.toLowerCase(), m);
    });
    return map;
  }, [molecules]);

  const inspectedMolecule = inspectedMoleculeId
    ? moleculeMap.get(inspectedMoleculeId.toLowerCase()) || null
    : null;

  const readyPdfCount = useMemo(() => {
    if (!manifest?.chapters) return 0;
    return manifest.chapters.reduce((acc, ch) => {
      const outs = ch.pdf_outputs || {};
      return acc + Object.values(outs).filter(Boolean).length;
    }, 0);
  }, [manifest]);

  const handleSelectTab = useCallback(
    (tab: RouteTab) => {
      if (tab !== route.tab) setInspectedMoleculeId(null);
      if (tab === 'study') {
        navigate({ tab: 'study', chapter: selectedChapter, layer: activeLayer });
      } else {
        navigate({ tab });
      }
      setMoreSheetOpen(false);
    },
    [route.tab, navigate, selectedChapter, activeLayer]
  );

  const openChapter = useCallback(
    (chNum: number, layer: LayerId = 'full', headingId?: string) => {
      navigate({ tab: 'study', chapter: chNum, layer, headingId });
    },
    [navigate]
  );

  const handleToggleFocusMode = useCallback(() => {
    setFocusMode((f) => {
      if (!f) setInspectedMoleculeId(null);
      return !f;
    });
  }, []);

  const handlePracticeWeakCell = useCallback(
    (chapterCode: string, qType: QBankQuestionType) => {
      navigate({ tab: 'qbank', qbankSubTab: 'practice', qbankChapter: chapterCode, qbankType: qType });
    },
    [navigate]
  );

  const handleSearchSelect = useCallback(
    (item: SearchResultItem) => {
      if (item.kind === 'molecule' && item.moleculeId) {
        setInspectedMoleculeId(item.moleculeId);
        return;
      }
      if (item.kind === 'question' && item.questionId) {
        navigate({
          tab: 'qbank',
          qbankSubTab: 'practice',
          qbankChapter: item.code,
          questionId: item.questionId,
        });
        return;
      }
      if (item.chapter) {
        openChapter(item.chapter, item.layer || 'full', item.headingId);
      }
    },
    [navigate, openChapter]
  );

  // On desktop Study View (outside Focus Mode), molecule details render inside the sticky left panel
  const useInlineMoleculePanel = route.tab === 'study' && !focusMode && isXlDesktop;

  const viewFallback = (
    <div className="py-24 text-center text-sm text-[var(--text-muted)] flex items-center justify-center gap-2">
      <Loader2 className="w-4 h-4 animate-spin" />
      در حال بارگذاری...
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-page)] text-[var(--text-primary)] transition-colors duration-200">
      {/* Top Editorial Navbar (Hidden in Focus Mode) */}
      {!focusMode && (
        <header className="sticky top-0 z-30 h-14 bg-[var(--bg-page)]/92 backdrop-blur-md border-b border-[var(--border-subtle)]">
          <div className="w-full h-full px-3.5 sm:px-6 lg:px-10 flex items-center justify-between gap-2.5">
            {/* Brand */}
            <button
              type="button"
              onClick={() => handleSelectTab('study')}
              className="flex items-baseline gap-2 text-right shrink-0"
            >
              <span className="text-sm sm:text-[15px] font-bold tracking-tight text-[var(--text-primary)]">
                ایمونولوژی ابولعباس
              </span>
              <span className="text-[11px] text-[var(--text-muted)] hidden 2xl:inline">
                ویرایش ۱۱ · PWA
              </span>
            </button>

            {/* Desktop Navigation */}
            <nav className="hidden md:flex items-center gap-0.5 lg:gap-1 overflow-x-auto">
              {DESKTOP_NAV.map((item) => {
                const Icon = item.icon;
                const active = route.tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectTab(item.id)}
                    data-testid={`nav-${item.id}`}
                    className={`flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 rounded-lg text-xs whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold border border-[var(--border-subtle)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]/60 font-medium border border-transparent'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 opacity-85 shrink-0" />
                    <span>{item.label}</span>
                    {item.id === 'qbank' && wrongCount > 0 && (
                      <span className="px-1.5 text-[10px] rounded-full bg-[var(--danger-bg)] text-[var(--danger)]">
                        {toFa(wrongCount)}
                      </span>
                    )}
                    {item.id === 'srs' && dueFsrsCount > 0 && (
                      <span className="px-1.5 text-[10px] rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]">
                        {toFa(dueFsrsCount)}
                      </span>
                    )}
                    {item.id === 'pdfs' && readyPdfCount > 0 && (
                      <span className="hidden xl:inline px-1.5 text-[10px] rounded-full bg-[var(--bg-hover)] text-[var(--text-secondary)]">
                        {toFa(readyPdfCount)}
                      </span>
                    )}
                  </button>
                );
              })}
              <a
                href={`${import.meta.env.BASE_URL}handwritten/`}
                data-testid="handwritten-notes-link"
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors text-[var(--accent-text)] bg-[var(--accent-soft)]/70 hover:bg-[var(--accent-soft)] border border-[var(--border-subtle)]"
                title="نسخه دیجیتال و تعاملی جزوه دست‌نویس (ص ۱ تا ۱۶)"
              >
                <PenTool className="w-3.5 h-3.5 shrink-0" />
                <span>جزوه دست‌نویس</span>
              </a>
            </nav>

            {/* Right Controls: Cmd+K Search + Pomodoro + Theme */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                data-testid="open-search-btn"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs bg-[var(--bg-subtle)]/80 hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] transition-colors"
                title="جستجوی آنی (Cmd/Ctrl + K)"
                aria-label="جستجوی آنی"
              >
                <Search className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">جستجو</span>
                <kbd
                  className="hidden xl:inline text-[10px] font-mono px-1 rounded bg-[var(--bg-surface)] text-[var(--text-muted)] border border-[var(--border-subtle)]"
                  dir="ltr"
                >
                  ⌘K
                </kbd>
              </button>

              {prefs.showPomodoro && (
                <div className="hidden sm:block">
                  <PomodoroWidget />
                </div>
              )}

              <button
                type="button"
                onClick={toggleLightDark}
                data-testid="theme-toggle-btn"
                className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
                aria-label="تغییر تم روشن/تاریک"
                title={isDark ? 'تغییر به حالت روشن' : 'تغییر به حالت تاریک'}
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Main Full-Width Fluid Content Container (extra bottom clearance on mobile for Bottom Tab Bar) */}
      <main
        className={`flex-1 w-full pb-24 md:pb-8 ${
          focusMode
            ? 'max-w-[92%] mx-auto px-3 sm:px-6 lg:px-8 py-6'
            : 'px-4 sm:px-6 lg:px-10 py-5 lg:py-7'
        }`}
      >
        {manifestLoading && !manifest ? (
          viewFallback
        ) : (
          <Suspense fallback={viewFallback}>
            {route.tab === 'study' && (
              <ChapterStudyView
                manifest={manifest}
                selectedChapterNum={selectedChapter}
                activeLayer={activeLayer}
                targetHeadingId={route.headingId}
                onSelectChapter={(ch, lyr) => openChapter(ch, lyr || activeLayer)}
                onChangeLayer={(lyr) => openChapter(selectedChapter, lyr)}
                focusMode={focusMode}
                onToggleFocusMode={handleToggleFocusMode}
                onSelectMolecule={(id) => setInspectedMoleculeId(id)}
                inspectedMolecule={inspectedMolecule}
                inspectedMoleculeId={inspectedMoleculeId}
                onClearMolecule={() => setInspectedMoleculeId(null)}
                onOpenPdfCenter={() => handleSelectTab('pdfs')}
              />
            )}
            {route.tab === 'qbank' && (
              <QBankView
                qbankIndex={qbankIndex}
                initialSubTab={route.qbankSubTab}
                initialChapter={route.qbankChapter}
                initialType={route.qbankType}
                initialQuestionId={route.questionId}
                onSelectMolecule={(id) => setInspectedMoleculeId(id)}
                onOpenSrs={() => handleSelectTab('srs')}
              />
            )}
            {route.tab === 'srs' && (
              <SrsReviewView
                manifest={manifest}
                onOpenChapter={(ch) => openChapter(ch, 'full')}
                onSelectMolecule={(id) => setInspectedMoleculeId(id)}
              />
            )}
            {route.tab === 'pdfs' && (
              <PdfDownloadsView manifest={manifest} onOpenChapter={(ch) => openChapter(ch, 'full')} />
            )}
            {route.tab === 'molecules' && (
              <MoleculesDbView
                molecules={molecules}
                onSelectMolecule={(id) => setInspectedMoleculeId(id)}
              />
            )}
            {route.tab === 'dashboard' && (
              <DashboardView
                manifest={manifest}
                onOpenChapter={(ch, lyr, hid) => openChapter(ch, lyr || 'full', hid)}
                onNavigate={handleSelectTab}
                onPracticeWeakCell={handlePracticeWeakCell}
              />
            )}
            {route.tab === 'settings' && <SettingsView manifest={manifest} />}
          </Suspense>
        )}
      </main>

      {/* Native-Feel Mobile Bottom Tab Bar (with safe-area-inset-bottom) */}
      {!focusMode && (
        <nav
          className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[var(--bg-surface)]/95 backdrop-blur-md border-t border-[var(--border-subtle)]"
          style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
          aria-label="ناوبری پایین موبایل"
          data-testid="mobile-bottom-nav"
        >
          <div className="grid grid-cols-5 h-14">
            {[
              { id: 'study' as const, label: 'مطالعه', icon: BookOpen, badge: 0 },
              { id: 'qbank' as const, label: 'آزمون', icon: ClipboardCheck, badge: wrongCount },
              { id: 'srs' as const, label: 'مرور', icon: Brain, badge: dueFsrsCount },
              { id: 'pdfs' as const, label: 'PDFها', icon: FileDown, badge: 0 },
            ].map((item) => {
              const Icon = item.icon;
              const active = route.tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 text-[10px] transition-colors ${
                    active
                      ? 'text-[var(--accent-text)] font-bold'
                      : 'text-[var(--text-muted)] font-medium'
                  }`}
                >
                  <span className="relative inline-flex">
                    <Icon className="w-4 h-4" />
                    {item.badge > 0 && (
                      <span className="absolute -top-1 -left-3 px-1 min-w-[16px] h-3.5 rounded-full text-[9px] font-bold flex items-center justify-center bg-[var(--accent)] text-[var(--accent-fg)] leading-none">
                        {toFa(item.badge > 99 ? '99+' : item.badge)}
                      </span>
                    )}
                  </span>
                  <span>{item.label}</span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setMoreSheetOpen(true)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] transition-colors ${
                route.tab === 'molecules' || route.tab === 'dashboard' || route.tab === 'settings'
                  ? 'text-[var(--accent-text)] font-bold'
                  : 'text-[var(--text-muted)] font-medium'
              }`}
            >
              <MoreHorizontal className="w-4 h-4" />
              <span>بیشتر</span>
            </button>
          </div>
        </nav>
      )}

      {/* Mobile "More" Bottom Sheet (Molecules + Dashboard + Settings + Pomodoro) */}
      <BottomSheet
        open={moreSheetOpen}
        onClose={() => setMoreSheetOpen(false)}
        title="ابزارها و بخش‌های بیشتر"
      >
        <div className="space-y-4">
          {prefs.showPomodoro && (
            <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--bg-subtle)]">
              <span className="text-xs font-semibold text-[var(--text-primary)]">تایمر پومودورو</span>
              <PomodoroWidget />
            </div>
          )}
          <div className="grid grid-cols-1 gap-2">
            <a
              href={`${import.meta.env.BASE_URL}handwritten/`}
              className="w-full text-right p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--accent-soft)]/40 hover:bg-[var(--accent-soft)]/70 flex items-center gap-3"
            >
              <span className="p-2 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)]">
                <PenTool className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  جزوه دست‌نویس ایمونولوژی
                </div>
                <div className="text-xs text-[var(--text-muted)]">
                  نسخه تعاملی، نمودارها، مرور شب امتحان، PDF و Word (ص ۱ تا ۱۶)
                </div>
              </div>
            </a>
            {[
              { id: 'molecules' as const, label: 'دیتابیس مولکول‌ها', desc: `${toFa(molecules.length)} مولکول و سایتوکاین`, icon: Dna },
              { id: 'dashboard' as const, label: 'داشبورد، بوکمارک‌ها و نقشه حرارتی', desc: 'آمار دقت، بوکمارک‌ها، نقاط ضعف و نقشه ۲۱ فصل', icon: LayoutDashboard },
              { id: 'settings' as const, label: 'تنظیمات، آفلاین و سینک ابری', desc: 'شخصی‌سازی تم/فونت، کش آفلاین، بکاپ JSON، Gist و Supabase', icon: Settings },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className="w-full text-right p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] hover:bg-[var(--bg-subtle)] flex items-center gap-3"
                >
                  <span className="p-2 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)]">
                    <Icon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      {item.label}
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">{item.desc}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </BottomSheet>

      {/* Instant Cmd+K Search Palette (Web Worker MiniSearch) */}
      <SearchPalette
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onSelectResult={handleSearchSelect}
      />

      {/* Responsive Molecule Inspector (Bottom Sheet on mobile, Modal on tablet/desktop outside Study XL rail) */}
      {!useInlineMoleculePanel && (
        <MoleculeModal
          molecule={inspectedMolecule}
          fallbackId={inspectedMoleculeId}
          onClose={() => setInspectedMoleculeId(null)}
          onJumpChapter={(ch) => openChapter(ch, 'full')}
        />
      )}

      {/* PWA Update & Offline Ready Toast */}
      <PwaUpdateToast />
    </div>
  );
}
