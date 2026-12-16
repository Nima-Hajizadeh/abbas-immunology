import React, { useEffect, useMemo, useState } from 'react';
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
  Stethoscope,
} from 'lucide-react';
import ChapterContentRenderer from '../components/ChapterContentRenderer';
import {
  countSearchMatches,
  extractHeadings,
  formatBidiPlainText,
  syncedUrl,
} from '../utils/markdownParser';
import { getReaderPrefs, saveReaderPrefs, toFa } from '../utils/storage';
import {
  PDF_LAYER_META,
  buildPdfFilename,
  downloadPdfDirect,
  formatFileSizeFa,
} from '../utils/pdfDownload';

const LAYERS = [
  { id: 'full', label: 'جزوه کامل', icon: BookOpen },
  { id: 'quick', label: 'مرور سریع', icon: Zap },
  { id: 'exam-sheet', label: 'شب امتحان', icon: FileText },
];

const FONT_SIZE_MAP = {
  sm: { label: 'کوچک', css: '0.95rem' },
  md: { label: 'متوسط', css: '1.04rem' },
  lg: { label: 'بزرگ', css: '1.15rem' },
};

const LINE_HEIGHT_MAP = {
  compact: { label: 'فشرده', css: '1.85' },
  comfortable: { label: 'استاندارد', css: '2.0' },
  relaxed: { label: 'باز', css: '2.18' },
};

export default function ChapterStudyView({
  manifest,
  selectedChapterNum,
  onSelectChapter,
  theme,
  onToggleTheme,
  focusMode,
  onToggleFocusMode,
  onSelectMolecule,
  inspectedMolecule,
  inspectedMoleculeId,
  onClearMolecule,
  onOpenPdfCenter,
}) {
  const [activeLayer, setActiveLayer] = useState('full');
  const [chapterBundle, setChapterBundle] = useState(null);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [chapterFilter, setChapterFilter] = useState('');
  const [expandAllCases, setExpandAllCases] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileListOpen, setMobileListOpen] = useState(false);
  const [typoOpen, setTypoOpen] = useState(false);
  const [readerPrefs, setReaderPrefs] = useState(getReaderPrefs);
  const [activeHeadingId, setActiveHeadingId] = useState('');
  const [downloadingKey, setDownloadingKey] = useState(null);
  const [downloadedKey, setDownloadedKey] = useState(null);

  const chapters = manifest?.chapters || [];

  const activeMeta = useMemo(() => {
    if (!chapters.length) return null;
    return (
      chapters.find((c) => c.chapter === selectedChapterNum) ||
      chapters.find((c) => c.processed) ||
      chapters[0]
    );
  }, [chapters, selectedChapterNum]);

  useEffect(() => {
    saveReaderPrefs(readerPrefs);
  }, [readerPrefs]);

  useEffect(() => {
    if (!activeMeta) return;
    if (!activeMeta.processed) {
      setChapterBundle(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    fetch(syncedUrl(`chapters/${activeMeta.code}.json`))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled) {
          setChapterBundle(data);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setChapterBundle(null);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeMeta?.code, activeMeta?.processed]);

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

  const currentMarkdown = chapterBundle?.layers?.[activeLayer] || '';
  const headings = useMemo(() => extractHeadings(currentMarkdown), [currentMarkdown]);
  const matchCount = useMemo(
    () => countSearchMatches(currentMarkdown, searchQuery),
    [currentMarkdown, searchQuery]
  );

  // Track active heading on scroll for Mini TOC
  useEffect(() => {
    if (!headings.length) return;
    const handleScroll = () => {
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
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [headings, activeLayer]);

  const scrollToHeading = (id) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setActiveHeadingId(id);
    }
  };

  const handleDirectDownload = async (layerKey) => {
    if (!activeMeta) return;
    const rel =
      activeMeta.pdf_paths?.[layerKey] || `pdfs/${activeMeta.code}/${layerKey}.pdf`;
    const url = syncedUrl(rel);
    const filename = buildPdfFilename(activeMeta.code, layerKey);
    setDownloadingKey(layerKey);
    try {
      await downloadPdfDirect(url, filename);
      setDownloadedKey(layerKey);
      window.setTimeout(() => setDownloadedKey(null), 2400);
    } catch {
      // ignore transient network failure; user can retry
    } finally {
      setDownloadingKey(null);
    }
  };

  const readerStyleVars = {
    '--reader-font-size': FONT_SIZE_MAP[readerPrefs.fontSize]?.css || '1.04rem',
    '--reader-line-height': LINE_HEIGHT_MAP[readerPrefs.lineHeight]?.css || '2.0',
  };

  const hasRightPanel = !focusMode && (headings.length > 0 || Boolean(inspectedMoleculeId));

  return (
    <div className="relative w-full">
      <div
        className={`grid gap-6 xl:gap-8 items-start w-full ${
          focusMode
            ? 'grid-cols-1'
            : sidebarOpen
              ? hasRightPanel
                ? 'grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,1fr)_280px] 2xl:grid-cols-[256px_minmax(0,1fr)_310px]'
                : 'grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)]'
              : hasRightPanel
                ? 'grid-cols-1 xl:grid-cols-[minmax(0,1fr)_290px] 2xl:grid-cols-[minmax(0,1fr)_320px]'
                : 'grid-cols-1'
        }`}
      >
        {/* Right Sidebar (RTL Start): Quiet Chapter List Rail */}
        {!focusMode && sidebarOpen && (
          <aside className="lg:sticky lg:top-20">
            <div className="lg:border-l lg:border-[var(--border-subtle)] lg:pl-4">
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-xs font-semibold text-[var(--text-muted)]">
                  فصل‌های کتاب ({toFa(chapters.length)})
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSidebarOpen(false)}
                    className="hidden lg:inline-flex p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    title="بستن فهرست فصل‌ها"
                  >
                    <PanelRightClose className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileListOpen((o) => !o)}
                    className="lg:hidden p-1 rounded text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                  >
                    {mobileListOpen ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div className={`${mobileListOpen ? 'block' : 'hidden'} lg:block`}>
                <div className="relative mb-2.5">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute right-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={chapterFilter}
                    onChange={(e) => setChapterFilter(e.target.value)}
                    placeholder="جستجوی فصل..."
                    className="w-full pr-8 pl-2.5 py-1.5 text-xs rounded-lg bg-[var(--bg-subtle)] border border-transparent focus:border-[var(--border-strong)] focus:bg-[var(--bg-surface)] focus:outline-none transition-colors"
                  />
                </div>

                <div className="max-h-[72vh] overflow-y-auto space-y-0.5 pl-1">
                  {filteredChapters.map((ch) => {
                    const isSelected = activeMeta?.chapter === ch.chapter;
                    return (
                      <button
                        key={ch.code}
                        type="button"
                        onClick={() => {
                          onSelectChapter(ch.chapter);
                          setMobileListOpen(false);
                        }}
                        className={`w-full text-right px-2.5 py-2 rounded-lg transition-colors flex items-baseline gap-2 ${
                          isSelected
                            ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold border border-[var(--border-subtle)]'
                            : ch.processed
                              ? 'text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]/60 border border-transparent'
                              : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]/40 border border-transparent'
                        }`}
                      >
                        <span className="text-[11px] font-medium opacity-70 w-5 shrink-0">
                          {toFa(ch.chapter)}.
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs truncate leading-5" dir="auto">
                            {ch.title_fa || ch.title_en}
                          </div>
                          {ch.processed && (
                            <div className="text-[10px] text-[var(--success)] mt-0.5 flex items-center gap-1.5">
                              <span>آماده مطالعه</span>
                              {ch.qbank_count > 0 && (
                                <span className="text-[var(--text-muted)]">
                                  · {toFa(ch.qbank_count)} تست
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </aside>
        )}

        {/* Full-Width Fluid Main Reading Area */}
        <section className="min-w-0 w-full">
          {/* Minimal Floating Reader Toolbar */}
          <div
            className={`sticky ${
              focusMode ? 'top-3' : 'top-16'
            } z-20 mb-6 py-2 px-3 sm:px-4 rounded-xl bg-[var(--bg-page)]/94 backdrop-blur-md border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2`}
          >
            {/* Start Group: Sidebar reopen + 3-layer tabs */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {!focusMode && !sidebarOpen && (
                <button
                  type="button"
                  onClick={() => setSidebarOpen(true)}
                  className="hidden lg:inline-flex p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                  title="نمایش فهرست فصل‌ها"
                >
                  <PanelRightOpen className="w-4 h-4" />
                </button>
              )}

              <div className="inline-flex p-0.5 rounded-lg bg-[var(--bg-subtle)] gap-0.5">
                {LAYERS.map((layer) => {
                  const Icon = layer.icon;
                  const active = activeLayer === layer.id;
                  return (
                    <button
                      key={layer.id}
                      type="button"
                      onClick={() => setActiveLayer(layer.id)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs transition-colors ${
                        active
                          ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold border border-[var(--border-subtle)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 opacity-80" />
                      <span>{layer.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* End Group: Search, Typography prefs, Theme (in focus), Focus Mode */}
            <div className="flex items-center gap-1 relative">
              <button
                type="button"
                onClick={() => setSearchOpen((o) => !o)}
                className={`p-1.5 rounded-lg text-xs transition-colors ${
                  searchOpen || searchQuery
                    ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
                title="جستجو در متن فصل"
              >
                <Search className="w-4 h-4" />
              </button>

              {/* Readability Controller Trigger */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setTypoOpen((o) => !o)}
                  className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs transition-colors ${
                    typoOpen
                      ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                  title="تنظیمات خوانایی (سایز فونت و فاصله خطوط)"
                >
                  <Type className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">خوانایی</span>
                </button>

                {typoOpen && (
                  <div className="absolute left-0 top-full mt-2 w-60 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-3.5 space-y-3 z-30 shadow-lg animate-fade-in">
                    <div>
                      <div className="text-[11px] font-semibold text-[var(--text-muted)] mb-1.5">
                        اندازه فونت
                      </div>
                      <div className="grid grid-cols-3 gap-1 bg-[var(--bg-subtle)] p-0.5 rounded-lg">
                        {Object.entries(FONT_SIZE_MAP).map(([key, cfg]) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setReaderPrefs((p) => ({ ...p, fontSize: key }))}
                            className={`py-1 rounded-md text-xs transition-colors ${
                              readerPrefs.fontSize === key
                                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold border border-[var(--border-subtle)]'
                                : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            {cfg.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] font-semibold text-[var(--text-muted)] mb-1.5">
                        فاصله خطوط
                      </div>
                      <div className="grid grid-cols-3 gap-1 bg-[var(--bg-subtle)] p-0.5 rounded-lg">
                        {Object.entries(LINE_HEIGHT_MAP).map(([key, cfg]) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setReaderPrefs((p) => ({ ...p, lineHeight: key }))}
                            className={`py-1 rounded-md text-xs transition-colors ${
                              readerPrefs.lineHeight === key
                                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold border border-[var(--border-subtle)]'
                                : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            {cfg.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {focusMode && (
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] transition-colors"
                  title="تغییر تم روشن/تاریک"
                >
                  {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </button>
              )}

              {/* Focus Mode Toggle */}
              <button
                type="button"
                onClick={onToggleFocusMode}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                  focusMode
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-medium'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                }`}
                title={focusMode ? 'خروج از حالت تمرکز' : 'حالت تمرکز (۹۰٪ عرض مانیتور)'}
              >
                {focusMode ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">
                  {focusMode ? 'خروج از تمرکز' : 'حالت تمرکز'}
                </span>
              </button>
            </div>

            {/* Expandable Search Input Row */}
            {searchOpen && (
              <div className="w-full pt-2 mt-1 border-t border-[var(--border-subtle)] flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="جستجو در متن این فصل (فارسی یا انگلیسی)..."
                    autoFocus
                    className="w-full pr-9 pl-8 py-1.5 text-xs sm:text-sm rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:outline-none focus:border-[var(--border-strong)]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {searchQuery.trim().length >= 2 && (
                  <span className="text-xs text-[var(--text-secondary)] shrink-0">
                    {toFa(matchCount)} مورد
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Quiet Editorial Chapter Title Header + Direct PDF Download Bar */}
          {activeMeta && activeMeta.processed && (
            <header className="mb-7 pb-5 border-b border-[var(--border-subtle)]">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] mb-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[var(--accent-text)]">
                    فصل {toFa(activeMeta.chapter)}
                  </span>
                  <span>·</span>
                  <span>
                    صفحات کتاب:{' '}
                    <span dir="ltr">
                      {activeMeta.book_start_page || activeMeta.pdf_start_page}–
                      {activeMeta.book_end_page || activeMeta.pdf_end_page}
                    </span>
                  </span>
                  {activeMeta.figure_count > 0 && (
                    <>
                      <span>·</span>
                      <span>{toFa(activeMeta.figure_count)} شکل کتاب</span>
                    </>
                  )}
                  {activeMeta.diagram_count > 0 && (
                    <>
                      <span>·</span>
                      <span>{toFa(activeMeta.diagram_count)} دیاگرام کلیکی</span>
                    </>
                  )}
                </div>
                {activeLayer === 'full' && currentMarkdown.includes(':::case') && (
                  <button
                    type="button"
                    onClick={() => setExpandAllCases((v) => !v)}
                    className="text-xs text-[var(--accent-text)] hover:underline"
                  >
                    {expandAllCases ? 'بستن همه کیس‌ها' : 'باز کردن همه کیس‌ها'}
                  </button>
                )}
              </div>

              <h1 className="text-2xl sm:text-[28px] font-bold text-[var(--text-primary)] leading-snug">
                {activeMeta.title_fa || activeMeta.title_en}
              </h1>
              {activeMeta.title_fa && (
                <p className="mt-1 text-sm text-[var(--text-secondary)] text-right">
                  <span dir="ltr">{activeMeta.title_en}</span>
                </p>
              )}

              {/* Direct Blob PDF Download Buttons (zero external page opening) */}
              {activeMeta.pdf_outputs &&
                Object.values(activeMeta.pdf_outputs).some(Boolean) && (
                  <div className="mt-4 pt-3.5 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)] ml-1">
                        <FileDown className="w-3.5 h-3.5" />
                        <span>دانلود مستقیم PDF:</span>
                      </span>
                      {PDF_LAYER_META.filter((item) => activeMeta.pdf_outputs[item.key]).map(
                        (item) => {
                          const isBusy = downloadingKey === item.key;
                          const isDone = downloadedKey === item.key;
                          const sizeBytes = activeMeta.pdf_sizes?.[item.key] || 0;
                          return (
                            <button
                              key={item.key}
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDirectDownload(item.key)}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border transition-colors ${
                                isDone
                                  ? 'border-[var(--success)] bg-[var(--success-bg)] text-[var(--success)] font-medium'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                              }`}
                              title={`دانلود مستقیم ${buildPdfFilename(activeMeta.code, item.key)}`}
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : isDone ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                <FileDown className="w-3.5 h-3.5 opacity-75" />
                              )}
                              <span>{item.shortLabel}</span>
                              {sizeBytes > 0 && (
                                <span
                                  className="text-[10px] text-[var(--text-muted)]"
                                  dir="ltr"
                                >
                                  ({formatFileSizeFa(sizeBytes)})
                                </span>
                              )}
                            </button>
                          );
                        }
                      )}
                    </div>

                    {onOpenPdfCenter && (
                      <button
                        type="button"
                        onClick={onOpenPdfCenter}
                        className="text-[11px] font-medium text-[var(--accent-text)] hover:underline"
                      >
                        مرکز دانلود همه فصل‌ها ←
                      </button>
                    )}
                  </div>
                )}
            </header>
          )}

          {/* Reading Body */}
          <article style={readerStyleVars} className="min-h-[460px] pb-16 animate-fade-in">
            {loading ? (
              <div className="py-20 text-center text-[var(--text-muted)] text-sm">
                در حال بارگذاری محتوای فصل...
              </div>
            ) : !activeMeta ? (
              <div className="py-20 text-center text-[var(--text-muted)] text-sm">
                فهرست کتاب هنوز همگام‌سازی نشده است.
              </div>
            ) : !activeMeta.processed || !currentMarkdown ? (
              <div className="py-16 max-w-lg mx-auto text-center space-y-4">
                <h2 className="text-lg font-bold text-[var(--text-primary)]">
                  فصل {toFa(activeMeta.chapter)} هنوز پردازش نشده است
                </h2>
                <p className="text-sm text-[var(--text-secondary)] leading-7" dir="ltr">
                  {activeMeta.title_en}
                </p>
                <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-7">
                  برای تولید جزوه سه‌لایه، دیاگرام‌های تعاملی و بانک ۲۰۰ تست، کافی است در گفتگو بخواهید «فصل {toFa(activeMeta.chapter)} را از روی کتاب پردازش کن».
                </p>
              </div>
            ) : (
              <ChapterContentRenderer
                markdown={currentMarkdown}
                searchQuery={searchQuery}
                theme={theme}
                forceExpandAll={expandAllCases}
                onSelectMolecule={onSelectMolecule}
              />
            )}
          </article>
        </section>

        {/* Left Sticky Panel (RTL End, Desktop XL+): Molecule Inspector + Mini TOC */}
        {hasRightPanel && (
          <aside className="hidden xl:block sticky top-20 space-y-4 max-h-[calc(100vh-6rem)] overflow-y-auto pl-1">
            {/* Sticky Molecule Inspector Card when a data-node is clicked */}
            {inspectedMoleculeId && (
              <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--accent)]/45 overflow-hidden animate-fade-in">
                <div className="px-4 py-3 bg-[var(--accent-soft)] border-b border-[var(--border-subtle)] flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold text-[var(--accent-text)] mb-0.5">
                      <Dna className="w-3 h-3" />
                      <span>کارت مولکول انتخاب‌شده</span>
                    </div>
                    <h4
                      className="text-sm font-bold text-[var(--text-primary)] leading-snug break-words"
                      dir="ltr"
                    >
                      {inspectedMolecule ? inspectedMolecule.name : inspectedMoleculeId}
                    </h4>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5" dir="ltr">
                      {inspectedMolecule?.category || 'Molecule'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onClearMolecule}
                    className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors shrink-0"
                    title="بستن کارت مولکول"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {!inspectedMolecule ? (
                  <div className="p-4 text-xs text-[var(--text-secondary)] leading-6">
                    شناسه <span dir="ltr" className="font-semibold">{inspectedMoleculeId}</span> در دیتابیس ثبت نشده است.
                  </div>
                ) : (
                  <div className="p-4 space-y-3 text-xs">
                    <div className="space-y-1.5">
                      <div>
                        <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                          مبدا:{' '}
                        </span>
                        <span className="text-[var(--text-primary)] leading-5" dir="ltr">
                          {(inspectedMolecule.source_cells || []).join(' · ') || '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                          هدف:{' '}
                        </span>
                        <span className="text-[var(--text-primary)] leading-5" dir="ltr">
                          {(inspectedMolecule.target_cells || []).join(' · ') || '—'}
                        </span>
                      </div>
                    </div>

                    <div className="pt-2.5 border-t border-[var(--border-subtle)]">
                      <div className="text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                        عملکرد کلیدی
                      </div>
                      <p
                        className="text-[var(--text-primary)] leading-6"
                        dangerouslySetInnerHTML={{
                          __html: formatBidiPlainText(inspectedMolecule.key_function || '—'),
                        }}
                      />
                    </div>

                    {inspectedMolecule.clinical_note && (
                      <div
                        style={{
                          borderRight: '2.5px solid var(--pearl-bar)',
                          backgroundColor: 'var(--pearl-bg)',
                        }}
                        className="py-2.5 px-3 rounded-l-lg space-y-1"
                      >
                        <div
                          style={{ color: 'var(--pearl-bar)' }}
                          className="flex items-center gap-1 text-[11px] font-semibold"
                        >
                          <Stethoscope className="w-3 h-3" />
                          <span>نکته بالینی</span>
                        </div>
                        <p
                          className="text-[var(--text-primary)] leading-6"
                          dangerouslySetInnerHTML={{
                            __html: formatBidiPlainText(inspectedMolecule.clinical_note),
                          }}
                        />
                      </div>
                    )}

                    {Array.isArray(inspectedMolecule.chapters) &&
                      inspectedMolecule.chapters.length > 0 && (
                        <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center flex-wrap gap-1.5">
                          <span className="text-[11px] text-[var(--text-muted)]">فصل‌ها:</span>
                          {inspectedMolecule.chapters.map((ch) => (
                            <button
                              key={ch}
                              type="button"
                              onClick={() => onSelectChapter(Number(ch))}
                              className="px-2 py-0.5 rounded bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[11px] font-medium"
                            >
                              فصل {toFa(ch)}
                            </button>
                          ))}
                        </div>
                      )}
                  </div>
                )}
              </div>
            )}

            {/* Mini TOC */}
            {headings.length > 0 && (
              <div className="border-r border-[var(--border-subtle)] pr-4">
                <div className="flex items-center justify-between gap-1.5 text-[11px] font-semibold text-[var(--text-muted)] mb-3">
                  <span className="flex items-center gap-1.5">
                    <List className="w-3.5 h-3.5" />
                    <span>فهرست این صفحه</span>
                  </span>
                  {!inspectedMoleculeId && (
                    <span className="text-[10px] font-normal opacity-80">کلیک روی SVG</span>
                  )}
                </div>
                <nav
                  className={`${
                    inspectedMoleculeId ? 'max-h-[34vh]' : 'max-h-[72vh]'
                  } overflow-y-auto space-y-1`}
                >
                  {headings.map((h) => {
                    const isActive = activeHeadingId === h.id;
                    return (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => scrollToHeading(h.id)}
                        className={`block w-full text-right text-xs leading-5 py-1 transition-colors line-clamp-2 ${
                          h.level === 3 ? 'pr-3 text-[11px]' : ''
                        } ${
                          isActive
                            ? 'text-[var(--text-primary)] font-semibold'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                        title={h.title}
                      >
                        {h.title}
                      </button>
                    );
                  })}
                </nav>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
