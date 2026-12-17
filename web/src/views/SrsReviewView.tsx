import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Brain,
  CheckCircle2,
  BookOpen,
  Dna,
  RefreshCw,
  Eye,
  Sparkles,
  Clock,
} from 'lucide-react';
import { Rating } from 'ts-fsrs';
import type { FsrsCardRecord, Manifest } from '../types';
import { appDb, importAnkiCardsToFsrs, saveFsrsCardUpdate } from '../db/appDb';
import {
  applyFsrsRating,
  FSRS_RATING_OPTIONS,
  previewFsrsIntervals,
  type FsrsRatingChoice,
} from '../db/fsrsEngine';
import { useAnkiCardsQuery } from '../hooks/useDataQueries';
import { useSwipe } from '../hooks/useSwipe';
import { formatAnkiCloze, formatBidiPlainText, toFa } from '../utils/bidi';

interface SrsReviewViewProps {
  manifest: Manifest | undefined;
  onOpenChapter: (chNum: number) => void;
  onSelectMolecule: (moleculeId: string) => void;
}

export default function SrsReviewView({
  manifest,
  onOpenChapter,
  onSelectMolecule,
}: SrsReviewViewProps) {
  const [sourceFilter, setSourceFilter] = useState<'all' | 'qbank_wrong' | 'anki'>('all');
  const [chapterFilter, setChapterFilter] = useState<string>('ALL');
  const [revealed, setRevealed] = useState(false);
  const [importing, setImporting] = useState(false);
  const [sessionReviewed, setSessionReviewed] = useState(0);

  const { data: ankiSource } = useAnkiCardsQuery();
  const allCards = useLiveQuery(() => appDb.fsrs_cards.toArray(), []) ?? [];

  // Auto-seed Anki flashcards into Dexie once available (idempotent)
  useEffect(() => {
    if (!ankiSource || ankiSource.length === 0) return;
    void importAnkiCardsToFsrs(ankiSource);
  }, [ankiSource]);

  const nowMs = Date.now();
  const filteredCards = useMemo(() => {
    return allCards.filter((c) => {
      if (sourceFilter !== 'all' && c.sourceType !== sourceFilter) return false;
      if (chapterFilter !== 'ALL' && c.chapterCode !== chapterFilter) return false;
      return true;
    });
  }, [allCards, sourceFilter, chapterFilter]);

  const dueCards = useMemo(() => {
    return filteredCards
      .filter((c) => new Date(c.due).getTime() <= nowMs)
      .sort((a, b) => {
        // Prioritize QBank mistakes first, then earliest due date
        if (a.sourceType !== b.sourceType) {
          return a.sourceType === 'qbank_wrong' ? -1 : 1;
        }
        return new Date(a.due).getTime() - new Date(b.due).getTime();
      });
  }, [filteredCards, nowMs]);

  const currentCard: FsrsCardRecord | null = dueCards[0] ?? null;

  const intervals = useMemo(() => {
    if (!currentCard) return null;
    return previewFsrsIntervals(currentCard, new Date());
  }, [currentCard]);

  const handleRate = useCallback(
    async (rating: FsrsRatingChoice) => {
      if (!currentCard) return;
      const updated = applyFsrsRating(currentCard, rating, new Date());
      await saveFsrsCardUpdate(updated);
      setRevealed(false);
      setSessionReviewed((c) => c + 1);
    },
    [currentCard]
  );

  // Keyboard shortcuts: Space to reveal, 1-4 to grade
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.code === 'Space' && currentCard && !revealed) {
        e.preventDefault();
        setRevealed(true);
        return;
      }
      if (revealed && currentCard) {
        if (e.key === '1') {
          e.preventDefault();
          void handleRate(Rating.Again);
        } else if (e.key === '2') {
          e.preventDefault();
          void handleRate(Rating.Hard);
        } else if (e.key === '3') {
          e.preventDefault();
          void handleRate(Rating.Good);
        } else if (e.key === '4') {
          e.preventDefault();
          void handleRate(Rating.Easy);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentCard, revealed, handleRate]);

  // Mobile swipe: swipe left = Good (when revealed) or Reveal; swipe right = Again
  const swipeHandlers = useSwipe({
    onSwipeLeft: () => {
      if (!currentCard) return;
      if (!revealed) setRevealed(true);
      else void handleRate(Rating.Good);
    },
    onSwipeRight: () => {
      if (!currentCard || !revealed) return;
      void handleRate(Rating.Again);
    },
  });

  const handleManualSyncAnki = async () => {
    if (!ankiSource?.length) return;
    setImporting(true);
    try {
      await importAnkiCardsToFsrs(ankiSource);
    } finally {
      setImporting(false);
    }
  };

  const processedChapters = useMemo(
    () => (manifest?.chapters || []).filter((c) => c.processed),
    [manifest]
  );

  const wrongCardsCount = allCards.filter((c) => c.sourceType === 'qbank_wrong').length;
  const ankiCardsCount = allCards.filter((c) => c.sourceType === 'anki').length;

  const chapterNumFromCode = (code: string): number | null => {
    const m = code.match(/\d+/);
    return m ? Number(m[0]) : null;
  };

  const renderCardFrontHtml = (card: FsrsCardRecord): string => {
    if (card.sourceType === 'anki') {
      return formatAnkiCloze(card.front, false);
    }
    return formatBidiPlainText(card.front, true);
  };

  const renderCardBackHtml = (card: FsrsCardRecord): string => {
    if (card.sourceType === 'anki') {
      return formatAnkiCloze(card.back, true);
    }
    return formatBidiPlainText(card.back, true);
  };

  return (
    <div className="w-full space-y-6 pb-14 animate-fade-in" data-testid="srs-review-view">
      {/* Header & KPI Bar */}
      <header className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <Brain className="w-4 h-4 text-[var(--accent)]" />
            <span>الگوریتم مرور فاصله‌دار نسل جدید (FSRS — Free Spaced Repetition Scheduler)</span>
          </div>
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            مرور هوشمند فلش‌کارت‌ها و تست‌های غلط
          </h1>
          <p className="text-xs text-[var(--text-secondary)] leading-6">
            فلش‌کارت‌های Anki هر فصل به‌صورت خودکار وارد می‌شوند و هر تستی که در QBank اشتباه بزنید مستقیماً در صف مرور امروز قرار می‌گیرد.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="px-3.5 py-2 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-center min-w-[88px]">
            <div className="text-[11px] text-[var(--text-muted)]">آماده مرور</div>
            <div className="text-base font-bold text-[var(--accent-text)]" data-testid="srs-due-count">
              {toFa(dueCards.length)}
            </div>
          </div>
          <div className="px-3.5 py-2 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-center min-w-[88px]">
            <div className="text-[11px] text-[var(--text-muted)]">غلط‌های QBank</div>
            <div className="text-base font-bold text-[var(--danger)]" data-testid="srs-wrong-count">
              {toFa(wrongCardsCount)}
            </div>
          </div>
          <div className="px-3.5 py-2 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-center min-w-[88px]">
            <div className="text-[11px] text-[var(--text-muted)]">کارت Anki</div>
            <div className="text-base font-bold text-[var(--text-primary)]">
              {toFa(ankiCardsCount)}
            </div>
          </div>
          <div className="px-3.5 py-2 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-center min-w-[88px]">
            <div className="text-[11px] text-[var(--text-muted)]">مرور امروز</div>
            <div className="text-base font-bold text-[var(--success)]">
              {toFa(sessionReviewed)}
            </div>
          </div>
        </div>
      </header>

      {/* Filter Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
            {[
              { id: 'all' as const, label: 'همه کارت‌ها' },
              { id: 'qbank_wrong' as const, label: `تست‌های غلط (${toFa(wrongCardsCount)})` },
              { id: 'anki' as const, label: `فلش‌کارت Anki (${toFa(ankiCardsCount)})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setSourceFilter(tab.id);
                  setRevealed(false);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs transition-colors ${
                  sourceFilter === tab.id
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-sm'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            value={chapterFilter}
            onChange={(e) => {
              setChapterFilter(e.target.value);
              setRevealed(false);
            }}
            className="px-3 py-2 text-xs rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
          >
            <option value="ALL">همه فصل‌ها</option>
            {processedChapters.map((ch) => (
              <option key={ch.code} value={ch.code}>
                فصل {toFa(ch.chapter)}: {ch.title_fa}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          disabled={importing}
          onClick={() => void handleManualSyncAnki()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${importing ? 'animate-spin' : ''}`} />
          به‌روزرسانی کارت‌های Anki
        </button>
      </div>

      {/* Active FSRS Review Card */}
      {!currentCard ? (
        <div className="py-16 px-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-center space-y-3">
          <CheckCircle2 className="w-10 h-10 text-[var(--success)] mx-auto" />
          <h3 className="text-base font-bold text-[var(--text-primary)]">
            همه کارت‌های سررسید این فیلتر مرور شدند!
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            مجموع {toFa(filteredCards.length)} کارت در حافظه FSRS زمان‌بندی شده است.
          </p>
        </div>
      ) : (
        <div
          className="max-w-4xl mx-auto rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden shadow-sm"
          {...swipeHandlers}
          data-testid="srs-active-card"
        >
          {/* Card Meta Bar */}
          <div className="px-5 py-3 bg-[var(--bg-subtle)]/65 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                  currentCard.sourceType === 'qbank_wrong'
                    ? 'bg-[var(--danger-bg)] text-[var(--danger)]'
                    : 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                }`}
              >
                {currentCard.sourceType === 'qbank_wrong' ? 'تست غلط QBank' : 'فلش‌کارت Anki'}
              </span>
              <span className="text-[var(--text-muted)]">·</span>
              <span className="text-[var(--text-secondary)]">{currentCard.subtopic}</span>
              <span className="text-[var(--text-muted)]">·</span>
              <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                <Clock className="w-3 h-3" /> مرور {toFa(currentCard.reps)} بار
              </span>
            </div>

            {chapterNumFromCode(currentCard.chapterCode) && (
              <button
                type="button"
                onClick={() => onOpenChapter(chapterNumFromCode(currentCard.chapterCode)!)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)] hover:underline"
              >
                <BookOpen className="w-3.5 h-3.5" />
                رفتن به فصل {toFa(chapterNumFromCode(currentCard.chapterCode))}
              </button>
            )}
          </div>

          {/* Front Prompt */}
          <div className="p-6 sm:p-8 space-y-6">
            <div
              className="text-sm sm:text-base leading-8 sm:leading-9 text-[var(--text-primary)] font-medium"
              dangerouslySetInnerHTML={{ __html: renderCardFrontHtml(currentCard) }}
            />

            {!revealed ? (
              <div className="pt-4">
                <button
                  type="button"
                  onClick={() => setRevealed(true)}
                  data-testid="srs-reveal-btn"
                  className="w-full py-3.5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-bold hover:opacity-90 inline-flex items-center justify-center gap-2"
                >
                  <Eye className="w-4 h-4" /> نمایش پاسخ و تحلیل (Space)
                </button>
              </div>
            ) : (
              <div className="space-y-6 pt-5 border-t border-[var(--border-subtle)] animate-fade-in">
                <div className="rounded-xl bg-[var(--bg-subtle)]/75 border border-[var(--border-subtle)] p-5 space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-text)]">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>پاسخ کلیدی و تحلیل علمی</span>
                  </div>
                  <div
                    className="text-xs sm:text-sm leading-8 text-[var(--text-primary)]"
                    dangerouslySetInnerHTML={{ __html: renderCardBackHtml(currentCard) }}
                  />
                </div>

                {/* Linked Molecules */}
                {Array.isArray(currentCard.relatedMolecules) &&
                  currentCard.relatedMolecules.length > 0 && (
                    <div className="flex items-center flex-wrap gap-1.5">
                      <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] ml-1">
                        <Dna className="w-3.5 h-3.5" /> مولکول‌های مرتبط:
                      </span>
                      {currentCard.relatedMolecules.map((mid) => (
                        <button
                          key={mid}
                          type="button"
                          onClick={() => onSelectMolecule(mid)}
                          dir="ltr"
                          className="px-2.5 py-0.5 rounded-md text-xs bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--accent-text)] hover:border-[var(--accent)]"
                        >
                          {mid}
                        </button>
                      ))}
                    </div>
                  )}

                {/* 4 FSRS Rating Buttons with Exact Next Interval */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {FSRS_RATING_OPTIONS.map((opt) => {
                    const toneCls =
                      opt.tone === 'danger'
                        ? 'border-[var(--danger)]/50 bg-[var(--danger-bg)] text-[var(--danger)]'
                        : opt.tone === 'warn'
                          ? 'border-[var(--trap-bar)]/50 bg-[var(--trap-bg)] text-[var(--trap-bar)]'
                          : opt.tone === 'accent'
                            ? 'border-[var(--accent)]/50 bg-[var(--accent-soft)] text-[var(--accent-text)]'
                            : 'border-[var(--success)]/50 bg-[var(--success-bg)] text-[var(--success)]';
                    return (
                      <button
                        key={opt.rating}
                        type="button"
                        onClick={() => void handleRate(opt.rating)}
                        data-testid={`srs-rate-${opt.keyHint}`}
                        className={`rounded-xl border px-3 py-3 text-center transition-transform active:scale-[0.98] hover:opacity-90 ${toneCls}`}
                      >
                        <div className="text-sm font-bold">
                          {opt.label} <span className="text-[11px] opacity-75">({opt.keyHint})</span>
                        </div>
                        <div className="text-[11px] mt-1 opacity-90">
                          {intervals ? intervals[opt.rating] : '—'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
