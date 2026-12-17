import { useEffect, useRef, useState } from 'react';
import { BookOpen, ClipboardCheck, Dna, FileText, Loader2, Search, X } from 'lucide-react';
import type { SearchResultItem } from '../types';
import { useSearchWorker, type SearchFilterKind } from '../hooks/useSearchWorker';
import { useScrollLock } from '../hooks/useScrollLock';
import { formatBidiPlainText, toFa } from '../utils/bidi';

interface SearchPaletteProps {
  open: boolean;
  onClose: () => void;
  onSelectResult: (item: SearchResultItem) => void;
}

const FILTER_TABS: { id: SearchFilterKind; label: string }[] = [
  { id: 'all', label: 'همه' },
  { id: 'section', label: 'زیربخش‌ها' },
  { id: 'molecule', label: 'مولکول‌ها' },
  { id: 'question', label: 'بانک تست' },
];

export default function SearchPalette({ open, onClose, onSelectResult }: SearchPaletteProps) {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<SearchFilterKind>('all');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const { ensureWorker, isReady, docCount, results, searching, search } = useSearchWorker();
  useScrollLock(open);

  useEffect(() => {
    if (open) {
      ensureWorker();
      window.setTimeout(() => inputRef.current?.focus(), 20);
    } else {
      setQuery('');
      setActiveIdx(0);
    }
  }, [open, ensureWorker]);

  useEffect(() => {
    if (!open) return;
    if (isReady) {
      search(query, kind, 30);
    }
    setActiveIdx(0);
  }, [open, isReady, query, kind, search]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => Math.min(Math.max(0, results.length - 1), i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' && results[activeIdx]) {
        e.preventDefault();
        onSelectResult(results[activeIdx]);
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, results, activeIdx, onSelectResult, onClose]);

  if (!open) return null;

  const getKindMeta = (k: SearchResultItem['kind']) => {
    if (k === 'molecule') return { icon: Dna, label: 'مولکول' };
    if (k === 'question') return { icon: ClipboardCheck, label: 'تست QBank' };
    if (k === 'chapter') return { icon: BookOpen, label: 'فصل' };
    return { icon: FileText, label: 'زیربخش جزوه' };
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[8vh] sm:pt-[11vh] px-3 sm:px-4 bg-black/50 backdrop-blur-[2px] animate-fade-in"
      style={{ touchAction: 'none', overscrollBehavior: 'none' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      data-testid="search-palette"
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden flex flex-col max-h-[78vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Header */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[var(--border-subtle)]">
          {searching || !isReady ? (
            <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin shrink-0" />
          ) : (
            <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="جستجوی آنی فارسی و انگلیسی در فصل‌ها، مولکول‌ها و تست‌ها (مثلاً CCR7، Selectin، مهاجرت، LAD-1)..."
            className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            data-testid="search-palette-input"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="p-1 rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
              aria-label="پاک کردن"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="hidden sm:inline-flex text-[11px] font-mono px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-muted)] border border-[var(--border-subtle)]"
          >
            Esc
          </button>
        </div>

        {/* Category Filter Strip */}
        <div className="flex items-center justify-between gap-2 px-4 py-2 bg-[var(--bg-subtle)]/60 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-1 overflow-x-auto">
            {FILTER_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setKind(tab.id)}
                className={`px-2.5 py-1 rounded-lg text-xs whitespace-nowrap transition-colors ${
                  kind === tab.id
                    ? 'bg-[var(--text-primary)] text-[var(--bg-page)] font-medium'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          {isReady && (
            <span className="text-[11px] text-[var(--text-muted)] shrink-0 hidden sm:inline">
              {toFa(docCount)} سند ایندکس‌شده در Web Worker
            </span>
          )}
        </div>

        {/* Results List */}
        <div
          className="overflow-y-auto overscroll-contain flex-1 divide-y divide-[var(--border-subtle)]"
          style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
          data-testid="search-palette-results"
        >
          {query.trim().length < 2 ? (
            <div className="py-12 px-6 text-center space-y-2">
              <p className="text-sm text-[var(--text-secondary)]">
                حداقل ۲ حرف تایپ کنید تا جستجوی آنی بدون لگ در کل پایگاه دانش انجام شود.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-1.5 pt-2">
                {['CCR7', 'Selectin', 'LFA-1', 'مهاجرت', 'نوتروفیل', 'S1PR1'].map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setQuery(chip)}
                    className="px-2.5 py-1 rounded-lg text-xs bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] transition-colors"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>
          ) : results.length === 0 && !searching ? (
            <div className="py-12 text-center text-sm text-[var(--text-muted)]">
              نتیجه‌ای برای «{query}» یافت نشد.
            </div>
          ) : (
            results.map((item, idx) => {
              const meta = getKindMeta(item.kind);
              const Icon = meta.icon;
              const isSelected = idx === activeIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => {
                    onSelectResult(item);
                    onClose();
                  }}
                  data-testid="search-result-item"
                  className={`w-full text-right px-4 py-3 flex items-start gap-3 transition-colors ${
                    isSelected ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-subtle)]/70'
                  }`}
                >
                  <span className="mt-0.5 p-1.5 rounded-lg bg-[var(--bg-subtle)] text-[var(--accent-text)] shrink-0">
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-sm font-semibold text-[var(--text-primary)] truncate"
                        dangerouslySetInnerHTML={{ __html: formatBidiPlainText(item.title) }}
                      />
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--bg-subtle)] text-[var(--text-muted)] shrink-0">
                        {meta.label}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      {item.subtitle}
                    </div>
                    {item.body && (
                      <p
                        className="text-xs text-[var(--text-secondary)] line-clamp-2 leading-6"
                        dangerouslySetInnerHTML={{
                          __html: formatBidiPlainText(item.body.slice(0, 180)),
                        }}
                      />
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Quiet Shortcut Footer */}
        <div className="hidden sm:flex items-center justify-between px-4 py-2 text-[11px] text-[var(--text-muted)] bg-[var(--bg-subtle)]/40 border-t border-[var(--border-subtle)]">
          <span>↑↓ جابه‌جایی · Enter انتخاب · Esc بستن</span>
          <span dir="ltr">Cmd/Ctrl + K</span>
        </div>
      </div>
    </div>
  );
}
