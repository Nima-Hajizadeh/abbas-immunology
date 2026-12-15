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
} from 'lucide-react';
import ChapterContentRenderer from '../components/ChapterContentRenderer';
import { countSearchMatches, extractHeadings, syncedUrl } from '../utils/markdownParser';
import { getReaderPrefs, saveReaderPrefs, toFa } from '../utils/storage';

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
          if (rect.top <= 130) {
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

  const readerStyleVars = {
    '--reader-font-size': FONT_SIZE_MAP[readerPrefs.fontSize]?.css || '1.04rem',
    '--reader-line-height': LINE_HEIGHT_MAP[readerPrefs.lineHeight]?.css || '2.0',
  };

  return (
    <div className="relative">
      <div
        className={`grid gap-8 items-start ${
          focusMode
            ? 'grid-cols-1'
            : sidebarOpen
              ? 'grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[220px_minmax(0,1fr)_210px]'
              : 'grid-cols-1 xl:grid-cols-[minmax(0,1fr)_210px]'
        }`}
      >
        {/* Quiet Chapter List Rail (Hidden in Focus Mode or when collapsed) */}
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
                    {mobileListOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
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

                <div className="max-h-[68vh] overflow-y-auto space-y-0.5 pl-1">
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
                            ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold'
                            : ch.processed
                              ? 'text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]/60'
                              : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]/40'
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
                            <div className="text-[10px] text-[var(--success)] mt-0.5">
                              آماده مطالعه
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

        {/* Centered Calm Reading Column (max-w-[740px]) */}
        <section className="min-w-0 w-full max-w-[740px] mx-auto">
          {/* Minimal Floating Reader Toolbar */}
          <div
            className={`sticky ${
              focusMode ? 'top-3' : 'top-16'
            } z-20 mb-7 py-2 px-3 rounded-xl bg-[var(--bg-page)]/92 backdrop-blur-md border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2`}
          >
            {/* Left/Start Group: Sidebar reopen + 3-layer tabs */}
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
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs transition-colors ${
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

            {/* Right/End Group: Search toggle, Typography prefs, Focus Mode */}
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
                title={focusMode ? 'خروج از حالت تمرکز' : 'حالت تمرکز (مخفی کردن منوها)'}
              >
                {focusMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{focusMode ? 'خروج از تمرکز' : 'حالت تمرکز'}</span>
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

          {/* Quiet Editorial Chapter Title Header */}
          {activeMeta && activeMeta.processed && (
            <header className="mb-8 pb-6 border-b border-[var(--border-subtle)]">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] mb-2">
                <span>
                  فصل {toFa(activeMeta.chapter)} · صفحات کتاب:{' '}
                  <span dir="ltr">
                    {activeMeta.book_start_page || activeMeta.pdf_start_page}–
                    {activeMeta.book_end_page || activeMeta.pdf_end_page}
                  </span>
                </span>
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
                <p className="mt-1.5 text-sm text-[var(--text-secondary)] text-right">
                  <span dir="ltr">{activeMeta.title_en}</span>
                </p>
              )}

              {/* Minimal Chapter PDF Links (Open / Download directly in browser) */}
              {activeMeta.pdf_outputs &&
                Object.values(activeMeta.pdf_outputs).some(Boolean) && (
                  <div className="mt-4 pt-3.5 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)] ml-1">
                      <FileDown className="w-3.5 h-3.5" />
                      <span>نسخه PDF:</span>
                    </span>
                    {[
                      { key: 'full', label: 'جزوه کامل' },
                      { key: 'quick', label: 'مرور سریع' },
                      { key: 'exam-sheet', label: 'شب امتحان' },
                      { key: 'qbank', label: 'دفترچه تست' },
                    ]
                      .filter((item) => activeMeta.pdf_outputs[item.key])
                      .map((item) => {
                        const rel =
                          activeMeta.pdf_paths?.[item.key] ||
                          `pdfs/${activeMeta.code}/${item.key}.pdf`;
                        return (
                          <a
                            key={item.key}
                            href={syncedUrl(rel)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors"
                          >
                            <span>{item.label}</span>
                          </a>
                        );
                      })}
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
              <div className="py-16 max-w-md mx-auto text-center space-y-4">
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

        {/* Floating Mini TOC (Desktop XL, hidden in Focus Mode) */}
        {!focusMode && headings.length > 0 && (
          <aside className="hidden xl:block sticky top-20">
            <div className="border-r border-[var(--border-subtle)] pr-4">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-muted)] mb-3">
                <List className="w-3.5 h-3.5" />
                <span>فهرست این صفحه</span>
              </div>
              <nav className="max-h-[70vh] overflow-y-auto space-y-1">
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
          </aside>
        )}
      </div>
    </div>
  );
}
