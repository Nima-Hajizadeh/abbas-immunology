import { useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Search, X } from 'lucide-react';
import type { Molecule } from '../types';
import { formatBidiPlainText, normalizePersian, toFa } from '../utils/bidi';

interface MoleculesDbViewProps {
  molecules: Molecule[];
  onSelectMolecule: (moleculeId: string) => void;
}

export default function MoleculesDbView({ molecules, onSelectMolecule }: MoleculesDbViewProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('ALL');
  const [chapterFilter, setChapterFilter] = useState('ALL');
  const scrollParentRef = useRef<HTMLDivElement | null>(null);

  const categories = useMemo(() => {
    const set = new Set(molecules.map((m) => m.category).filter(Boolean));
    return ['ALL', ...Array.from(set).sort()];
  }, [molecules]);

  const chapters = useMemo(() => {
    const set = new Set<number>();
    molecules.forEach((m) => (m.chapters || []).forEach((c) => set.add(Number(c))));
    return Array.from(set).sort((a, b) => a - b);
  }, [molecules]);

  const filtered = useMemo(() => {
    const q = normalizePersian(query).toLowerCase();
    return molecules.filter((m) => {
      if (category !== 'ALL' && m.category !== category) return false;
      if (
        chapterFilter !== 'ALL' &&
        !(m.chapters || []).map(Number).includes(Number(chapterFilter))
      ) {
        return false;
      }
      if (q) {
        const hay = normalizePersian(
          [
            m.id,
            m.name,
            m.category,
            m.key_function || '',
            m.clinical_note || '',
            ...(m.source_cells || []),
            ...(m.target_cells || []),
          ].join(' ')
        ).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [molecules, query, category, chapterFilter]);

  const rowVirtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: () => 112,
    overscan: 8,
  });

  return (
    <div className="w-full space-y-6 pb-12 animate-fade-in">
      {/* Header */}
      <header className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-[var(--border-subtle)]">
        <div>
          <h2 className="text-xl font-bold text-[var(--text-primary)]">
            دیتابیس مولکول‌ها، سایتوکاین‌ها، کموکاین‌ها و مارکرهای CD
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            نمایش {toFa(filtered.length)} از {toFa(molecules.length)} رکورد تطبیق‌داده‌شده با پیوست‌های ابولعباس (لیست مجازی‌سازی‌شده 60fps · کلیک روی هر ردیف برای جزئیات کامل)
          </p>
        </div>

        {(query || category !== 'ALL' || chapterFilter !== 'ALL') && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setCategory('ALL');
              setChapterFilter('ALL');
            }}
            className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <X className="w-3.5 h-3.5" /> پاک کردن فیلترها
          </button>
        )}
      </header>

      {/* Search & Filter Controls */}
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_220px] gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="جستجو بر اساس نام مولکول، سلول مبدا/هدف، مسیر یا بیماری (مثلاً LFA-1، S1PR1، LAD-1، CCR9)..."
              className="w-full pr-10 pl-3 py-2.5 text-sm rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:outline-none focus:border-[var(--border-strong)]"
            />
          </div>

          <select
            value={chapterFilter}
            onChange={(e) => setChapterFilter(e.target.value)}
            className="px-3 py-2.5 text-sm rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:outline-none focus:border-[var(--border-strong)]"
          >
            <option value="ALL">همه فصل‌ها</option>
            {chapters.map((ch) => (
              <option key={ch} value={String(ch)}>
                فصل {toFa(ch)}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3 py-1 rounded-lg text-xs transition-colors ${
                category === cat
                  ? 'bg-[var(--text-primary)] text-[var(--bg-page)] font-medium'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              {cat === 'ALL' ? 'همه دسته‌ها' : cat}
            </button>
          ))}
        </div>
      </div>

      {/* Virtualized Molecule Grid/Table Container */}
      {filtered.length === 0 ? (
        <div className="py-16 text-center text-sm text-[var(--text-muted)]">
          هیچ مولکولی با این فیلتر یافت نشد.
        </div>
      ) : (
        <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
          {/* Desktop Column Header */}
          <div className="hidden lg:grid lg:grid-cols-[210px_130px_210px_minmax(0,1fr)_minmax(0,0.85fr)] gap-4 px-5 py-3 text-xs font-semibold text-[var(--text-muted)] border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50">
            <div>مولکول</div>
            <div>دسته</div>
            <div>سلول مبدا / هدف</div>
            <div>عملکرد کلیدی</div>
            <div>نکته بالینی</div>
          </div>

          <div
            ref={scrollParentRef}
            className="h-[64vh] min-h-[420px] overflow-y-auto"
            data-testid="molecules-virtual-list"
          >
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                width: '100%',
                position: 'relative',
              }}
            >
              {rowVirtualizer.getVirtualItems().map((vRow) => {
                const m = filtered[vRow.index];
                if (!m) return null;
                return (
                  <div
                    key={m.id}
                    data-index={vRow.index}
                    ref={rowVirtualizer.measureElement}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${vRow.start}px)`,
                    }}
                    onClick={() => onSelectMolecule(m.id)}
                    className="border-b border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]/65 cursor-pointer transition-colors px-4 sm:px-5 py-3.5"
                  >
                    <div className="grid grid-cols-1 lg:grid-cols-[210px_130px_210px_minmax(0,1fr)_minmax(0,0.85fr)] gap-2 lg:gap-4 items-start">
                      <div>
                        <div
                          className="font-semibold text-sm text-[var(--text-primary)] leading-6"
                          dir="ltr"
                        >
                          {m.name}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] mt-0.5">
                          <span>فصل {(m.chapters || []).map((c) => toFa(c)).join('، ')}</span>
                          <span className="lg:hidden">·</span>
                          <span className="lg:hidden" dir="ltr">
                            {m.category}
                          </span>
                        </div>
                      </div>

                      <div
                        className="hidden lg:block text-xs text-[var(--text-secondary)] pt-0.5"
                        dir="ltr"
                      >
                        {m.category}
                      </div>

                      <div
                        className="text-xs text-[var(--text-secondary)] leading-6"
                        dir="ltr"
                      >
                        <div className="truncate">
                          <span className="text-[var(--text-muted)]">From: </span>
                          {(m.source_cells || []).slice(0, 2).join(', ') || '—'}
                        </div>
                        <div className="truncate">
                          <span className="text-[var(--text-muted)]">To: </span>
                          {(m.target_cells || []).slice(0, 2).join(', ') || '—'}
                        </div>
                      </div>

                      <div
                        className="text-xs sm:text-[13px] text-[var(--text-primary)] leading-6 line-clamp-3"
                        dangerouslySetInnerHTML={{
                          __html: formatBidiPlainText(m.key_function || '—'),
                        }}
                      />

                      <div
                        className="hidden lg:block text-xs text-[var(--text-secondary)] leading-6 line-clamp-3"
                        dangerouslySetInnerHTML={{
                          __html: formatBidiPlainText(m.clinical_note || '—'),
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
