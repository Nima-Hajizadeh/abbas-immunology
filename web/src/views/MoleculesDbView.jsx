import React, { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { toFa } from '../utils/storage';
import { formatBidiPlainText } from '../utils/markdownParser';

export default function MoleculesDbView({ molecules, onSelectMolecule }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('ALL');
  const [chapterFilter, setChapterFilter] = useState('ALL');

  const categories = useMemo(() => {
    const set = new Set(molecules.map((m) => m.category).filter(Boolean));
    return ['ALL', ...Array.from(set).sort()];
  }, [molecules]);

  const chapters = useMemo(() => {
    const set = new Set();
    molecules.forEach((m) => (m.chapters || []).forEach((c) => set.add(Number(c))));
    return Array.from(set).sort((a, b) => a - b);
  }, [molecules]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return molecules.filter((m) => {
      if (category !== 'ALL' && m.category !== category) return false;
      if (chapterFilter !== 'ALL' && !(m.chapters || []).map(Number).includes(Number(chapterFilter))) {
        return false;
      }
      if (q) {
        const hay = [
          m.id,
          m.name,
          m.category,
          m.key_function,
          m.clinical_note,
          ...(m.source_cells || []),
          ...(m.target_cells || []),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [molecules, query, category, chapterFilter]);

  return (
    <div className="w-full space-y-6 pb-12 animate-fade-in">
      {/* Full-Width Quiet Header */}
      <header className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-[var(--border-subtle)]">
        <div>
          <h2 className="text-xl font-bold text-[var(--text-primary)]">
            دیتابیس مولکول‌ها، سایتوکاین‌ها، کموکاین‌ها و مارکرهای CD
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            نمایش {toFa(filtered.length)} از {toFa(molecules.length)} رکورد تطبیق‌داده‌شده با پیوست‌های ابولعباس (برای جزئیات کامل روی هر ردیف کلیک کنید)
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

      {/* Search & Category Tabs */}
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
              <option key={ch} value={ch}>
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

      {/* Full-Width Airy Booktabs Table */}
      {filtered.length === 0 ? (
        <div className="py-16 text-center text-sm text-[var(--text-muted)]">
          هیچ مولکولی با این فیلتر یافت نشد.
        </div>
      ) : (
        <div className="overflow-x-auto bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)]">
          <table className="w-full text-sm text-right border-collapse">
            <thead className="text-xs text-[var(--text-muted)] border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40">
              <tr>
                <th className="px-5 py-3.5 font-semibold">مولکول</th>
                <th className="px-4 py-3.5 font-semibold">دسته</th>
                <th className="px-4 py-3.5 font-semibold">سلول مبدا / هدف</th>
                <th className="px-5 py-3.5 font-semibold">عملکرد کلیدی</th>
                <th className="hidden xl:table-cell px-5 py-3.5 font-semibold">نکته بالینی</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {filtered.map((m) => (
                <tr
                  key={m.id}
                  onClick={() => onSelectMolecule(m.id)}
                  className="hover:bg-[var(--bg-subtle)]/70 cursor-pointer transition-colors align-top"
                >
                  <td className="px-5 py-4 min-w-[190px]">
                    <div className="font-semibold text-[var(--text-primary)] leading-6" dir="ltr">
                      {m.name}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      فصل {(m.chapters || []).map((c) => toFa(c)).join('، ')}
                    </div>
                  </td>
                  <td
                    className="px-4 py-4 text-xs text-[var(--text-secondary)] whitespace-nowrap"
                    dir="ltr"
                  >
                    {m.category}
                  </td>
                  <td
                    className="px-4 py-4 text-xs text-[var(--text-secondary)] min-w-[210px] leading-6"
                    dir="ltr"
                  >
                    <div>
                      <span className="text-[var(--text-muted)]">From: </span>
                      {(m.source_cells || []).slice(0, 2).join(', ') || '—'}
                    </div>
                    <div className="mt-0.5">
                      <span className="text-[var(--text-muted)]">To: </span>
                      {(m.target_cells || []).slice(0, 2).join(', ') || '—'}
                    </div>
                  </td>
                  <td className="px-5 py-4 text-xs sm:text-[13px] text-[var(--text-primary)] leading-7 min-w-[260px]">
                    <div
                      dangerouslySetInnerHTML={{
                        __html: formatBidiPlainText(m.key_function || '—'),
                      }}
                    />
                  </td>
                  <td className="hidden xl:table-cell px-5 py-4 text-xs text-[var(--text-secondary)] leading-6 min-w-[240px]">
                    <div
                      dangerouslySetInnerHTML={{
                        __html: formatBidiPlainText(m.clinical_note || '—'),
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
