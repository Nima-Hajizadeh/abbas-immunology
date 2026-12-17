import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Play,
  Timer,
  GraduationCap,
  BookmarkX,
  Download,
  CheckCircle2,
  XCircle,
  Flag,
  ChevronRight,
  ChevronLeft,
  RotateCcw,
  Trash2,
  LayoutGrid,
  BookOpen,
  ListFilter,
  Search,
  Sparkles,
} from 'lucide-react';
import type {
  QBankAttemptRecord,
  QBankIndexEntry,
  QBankQuestion,
  QBankQuestionType,
} from '../types';
import {
  appDb,
  exportWrongBankToAnkiCsv,
  recordQBankAttempt,
  removeQuestionFromWrongBank,
  toggleQuestionFlag,
} from '../db/appDb';
import { fetchChapterQBank } from '../hooks/useDataQueries';
import { useSwipe } from '../hooks/useSwipe';
import { formatBidiPlainText, normalizePersian, toFa } from '../utils/bidi';

const QTYPE_LABELS: Record<QBankQuestionType, string> = {
  clinical: 'سناریوی بالینی',
  experimental: 'آزمایش فکری / تجربی',
  conceptual: 'تله مفهومی و مقایسه‌ای',
  data_analysis: 'تحلیل شکل و داده',
};

const ALL_TYPES: QBankQuestionType[] = ['clinical', 'experimental', 'conceptual', 'data_analysis'];
const OPTION_LETTERS: ('A' | 'B' | 'C' | 'D')[] = ['A', 'B', 'C', 'D'];

function formatClock(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

interface QuizQuestionItem {
  q: QBankQuestion;
  chapterCode: string;
}

interface QuizSession {
  mode: 'tutor' | 'timed';
  questions: QuizQuestionItem[];
  index: number;
  answers: Record<string, 'A' | 'B' | 'C' | 'D'>;
  flags: Record<string, boolean>;
  submitted: boolean;
  secondsLeft: number;
  questionStartedAt: number;
}

interface QBankViewProps {
  qbankIndex: QBankIndexEntry[];
  initialSubTab?: 'practice' | 'wrong' | 'browse';
  initialChapter?: string;
  initialType?: QBankQuestionType;
  initialQuestionId?: string;
  onSelectMolecule: (moleculeId: string) => void;
  onOpenSrs: () => void;
}

export default function QBankView({
  qbankIndex,
  initialSubTab = 'practice',
  initialChapter,
  initialType,
  initialQuestionId,
  onSelectMolecule,
  onOpenSrs,
}: QBankViewProps) {
  const [subTab, setSubTab] = useState<'practice' | 'wrong' | 'browse'>(initialSubTab);
  const [selectedChapter, setSelectedChapter] = useState(initialChapter || 'ALL');
  const [selectedTypes, setSelectedTypes] = useState<QBankQuestionType[]>(
    initialType ? [initialType] : ALL_TYPES
  );
  const [selectedDiff, setSelectedDiff] = useState<'ALL' | 'hard' | 'very_hard'>('ALL');
  const [mode, setMode] = useState<'tutor' | 'timed'>('tutor');
  const [questionLimit, setQuestionLimit] = useState(20);
  const [shuffleOrder, setShuffleOrder] = useState(false);

  const [session, setSession] = useState<QuizSession | null>(null);
  const [loadingSession, setLoadingSession] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);

  // Virtualized Browse state
  const [browsePool, setBrowsePool] = useState<QuizQuestionItem[]>([]);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [browseSearch, setBrowseSearch] = useState('');
  const browseScrollRef = useRef<HTMLDivElement | null>(null);
  const wrongScrollRef = useRef<HTMLDivElement | null>(null);

  const attempts = useLiveQuery(() => appDb.qbank_attempts.toArray(), []) ?? [];

  const attemptMap = useMemo(() => {
    const m = new Map<string, QBankAttemptRecord>();
    for (const a of attempts) m.set(a.questionId, a);
    return m;
  }, [attempts]);

  const wrongItems = useMemo(
    () =>
      attempts
        .filter((a) => a.inWrongBank && a.questionSnapshot)
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()),
    [attempts]
  );

  // Sync external route filters (e.g. clicking a Heatmap cell or Cmd+K question hit)
  useEffect(() => {
    if (initialSubTab) setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (initialChapter) setSelectedChapter(initialChapter);
  }, [initialChapter]);

  useEffect(() => {
    if (initialType) setSelectedTypes([initialType]);
  }, [initialType]);

  // Jump directly to a specific question (from Cmd+K search)
  useEffect(() => {
    if (!initialQuestionId || !qbankIndex.length) return;
    let alive = true;
    const chCode = initialChapter || (initialQuestionId.match(/ch\d{2}/i)?.[0]?.toLowerCase() ?? '');
    if (!chCode) return;
    void fetchChapterQBank(chCode).then((qs) => {
      if (!alive) return;
      const found = qs.find((item) => item.id === initialQuestionId);
      if (found) {
        setSession({
          mode: 'tutor',
          questions: [{ q: found, chapterCode: chCode }],
          index: 0,
          answers: {},
          flags: {},
          submitted: false,
          secondsLeft: 75,
          questionStartedAt: Date.now(),
        });
      }
    });
    return () => {
      alive = false;
    };
  }, [initialQuestionId, initialChapter, qbankIndex.length]);

  // Load questions for virtualized Browse tab
  useEffect(() => {
    if (subTab !== 'browse' || !qbankIndex.length) return;
    let alive = true;
    setBrowseLoading(true);
    const targets =
      selectedChapter === 'ALL'
        ? qbankIndex
        : qbankIndex.filter((entry) => entry.code === selectedChapter);
    void Promise.all(
      targets.map((t) =>
        fetchChapterQBank(t.code).then((qs) => qs.map((q) => ({ q, chapterCode: t.code })))
      )
    )
      .then((nested) => {
        if (!alive) return;
        setBrowsePool(nested.flat());
      })
      .finally(() => {
        if (alive) setBrowseLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [subTab, selectedChapter, qbankIndex]);

  const filteredBrowse = useMemo(() => {
    const q = normalizePersian(browseSearch).toLowerCase();
    return browsePool.filter(({ q: item }) => {
      if (!selectedTypes.includes(item.type)) return false;
      if (selectedDiff !== 'ALL' && item.difficulty !== selectedDiff) return false;
      if (q) {
        const hay = normalizePersian(
          `${item.id} ${item.subtopic} ${item.stem} ${item.abbas_ref}`
        ).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [browsePool, selectedTypes, selectedDiff, browseSearch]);

  const browseVirtualizer = useVirtualizer({
    count: filteredBrowse.length,
    getScrollElement: () => browseScrollRef.current,
    estimateSize: () => 104,
    overscan: 8,
  });

  const wrongVirtualizer = useVirtualizer({
    count: wrongItems.length,
    getScrollElement: () => wrongScrollRef.current,
    estimateSize: () => 136,
    overscan: 6,
  });

  const finalizeTimedSession = useCallback((curr: QuizSession): QuizSession => {
    void Promise.all(
      curr.questions.map((item) => {
        const chosen = curr.answers[item.q.id];
        if (chosen) {
          return recordQBankAttempt(item.q, chosen, item.chapterCode, 0);
        }
        return Promise.resolve();
      })
    );
    return { ...curr, submitted: true, index: 0 };
  }, []);

  // Countdown clock for Timed Exam mode
  useEffect(() => {
    if (!session || session.mode !== 'timed' || session.submitted) return;
    const id = window.setInterval(() => {
      setSession((prev) => {
        if (!prev || prev.submitted) return prev;
        if (prev.secondsLeft <= 1) {
          return finalizeTimedSession({ ...prev, secondsLeft: 0 });
        }
        return { ...prev, secondsLeft: prev.secondsLeft - 1 };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [session?.mode, session?.submitted, finalizeTimedSession]);

  const handleChooseOption = useCallback(
    (optLetter: 'A' | 'B' | 'C' | 'D') => {
      setSession((prev) => {
        if (!prev) return prev;
        const current = prev.questions[prev.index];
        if (!current) return prev;
        const q = current.q;
        if (prev.mode === 'tutor' && prev.answers[q.id]) return prev;
        if (prev.submitted) return prev;

        const elapsed = Math.max(0, Date.now() - prev.questionStartedAt);
        if (prev.mode === 'tutor') {
          void recordQBankAttempt(q, optLetter, current.chapterCode, elapsed);
        }
        return {
          ...prev,
          answers: { ...prev.answers, [q.id]: optLetter },
        };
      });
    },
    []
  );

  const goNextQuestion = useCallback(() => {
    setSession((prev) => {
      if (!prev || prev.index >= prev.questions.length - 1) return prev;
      return { ...prev, index: prev.index + 1, questionStartedAt: Date.now() };
    });
  }, []);

  const goPrevQuestion = useCallback(() => {
    setSession((prev) => {
      if (!prev || prev.index <= 0) return prev;
      return { ...prev, index: prev.index - 1, questionStartedAt: Date.now() };
    });
  }, []);

  // Keyboard shortcuts during active quiz (J/K, 1-4, Space)
  useEffect(() => {
    if (!session) return;
    const onKeyDown = (e: KeyboardEvent) => {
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
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === 'j') {
        e.preventDefault();
        goNextQuestion();
      } else if (key === 'k') {
        e.preventDefault();
        goPrevQuestion();
      } else if (key === '1' || key === '2' || key === '3' || key === '4') {
        e.preventDefault();
        const letter = OPTION_LETTERS[Number(key) - 1];
        if (letter) handleChooseOption(letter);
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (session.mode === 'timed' && !session.submitted) {
          setSession((prev) => (prev ? finalizeTimedSession(prev) : prev));
        } else {
          goNextQuestion();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [session, goNextQuestion, goPrevQuestion, handleChooseOption, finalizeTimedSession]);

  const swipeHandlers = useSwipe({
    onSwipeLeft: goNextQuestion,
    onSwipeRight: goPrevQuestion,
  });

  const toggleType = (t: QBankQuestionType) => {
    setSelectedTypes((prev) =>
      prev.includes(t) ? (prev.length > 1 ? prev.filter((x) => x !== t) : prev) : [...prev, t]
    );
  };

  const startSession = async (
    customItems: QuizQuestionItem[] | null = null,
    customMode: 'tutor' | 'timed' | null = null,
    overrideChapter: string | null = null
  ) => {
    setLoadingSession(true);
    try {
      let pool: QuizQuestionItem[] = [];
      if (customItems) {
        pool = customItems;
      } else {
        const chTarget = overrideChapter || selectedChapter;
        const targets =
          chTarget === 'ALL'
            ? qbankIndex
            : qbankIndex.filter((entry) => entry.code === chTarget);

        const fetched = await Promise.all(
          targets.map((t) =>
            fetchChapterQBank(t.code).then((qs) => qs.map((q) => ({ q, chapterCode: t.code })))
          )
        );
        pool = fetched.flat().filter(({ q }) => {
          if (!selectedTypes.includes(q.type)) return false;
          if (selectedDiff !== 'ALL' && q.difficulty !== selectedDiff) return false;
          return true;
        });
      }

      if (shuffleOrder && !customItems) {
        pool = [...pool].sort(() => Math.random() - 0.5);
      }
      const chosen = customItems ? pool : pool.slice(0, questionLimit);
      if (chosen.length === 0) return;

      setSession({
        mode: customMode || mode,
        questions: chosen,
        index: 0,
        answers: {},
        flags: {},
        submitted: false,
        secondsLeft: chosen.length * 75,
        questionStartedAt: Date.now(),
      });
      setSubTab('practice');
    } finally {
      setLoadingSession(false);
    }
  };

  // ===========================================================================
  // Active Quiz Session UI (Full-Width 2-Col Desktop + Touch-Swipe Mobile)
  // ===========================================================================
  if (session) {
    const current = session.questions[session.index];
    const q = current.q;
    const chosen = session.answers[q.id];
    const showFeedback = session.mode === 'tutor' ? Boolean(chosen) : session.submitted;
    const answeredCount = Object.keys(session.answers).length;
    const correctCount = session.questions.filter(
      (item) => session.answers[item.q.id] === item.q.correct
    ).length;

    const toggleFlag = () => {
      setSession((prev) =>
        prev ? { ...prev, flags: { ...prev.flags, [q.id]: !prev.flags[q.id] } } : prev
      );
      void toggleQuestionFlag(q.id);
    };

    const renderQuestionMap = () => (
      <div className="flex flex-wrap gap-1.5">
        {session.questions.map((item, idx) => {
          const ans = session.answers[item.q.id];
          const isCurr = idx === session.index;
          const isFlagged = session.flags[item.q.id];
          let style = 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]';
          if (ans) {
            if (session.mode === 'tutor' || session.submitted) {
              style =
                ans === item.q.correct
                  ? 'bg-[var(--success)] text-white'
                  : 'bg-[var(--danger)] text-white';
            } else {
              style = 'bg-[var(--accent)] text-[var(--accent-fg)]';
            }
          }
          return (
            <button
              key={item.q.id}
              type="button"
              onClick={() =>
                setSession((prev) =>
                  prev ? { ...prev, index: idx, questionStartedAt: Date.now() } : prev
                )
              }
              className={`relative w-8 h-8 rounded-lg text-xs font-medium transition-all ${style} ${
                isCurr ? 'ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--bg-page)]' : ''
              }`}
            >
              {toFa(idx + 1)}
              {isFlagged && (
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[var(--trap-bar)]" />
              )}
            </button>
          );
        })}
      </div>
    );

    return (
      <div
        className="w-full space-y-5 pb-14 animate-fade-in"
        {...swipeHandlers}
        data-testid="qbank-active-session"
      >
        {/* Top Session Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-4 sm:px-5 py-3">
          <div className="flex items-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => setSession(null)}
              className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2.5 py-1.5 rounded-lg bg-[var(--bg-subtle)]"
            >
              ← خروج از آزمون
            </button>
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              سوال {toFa(session.index + 1)} از {toFa(session.questions.length)}
            </span>
            <span className="text-xs text-[var(--text-muted)]">
              پاسخ‌داده‌شده: {toFa(answeredCount)}
            </span>
            {(session.mode === 'tutor' || session.submitted) && answeredCount > 0 && (
              <span className="text-xs font-medium text-[var(--success)]">
                صحیح: {toFa(correctCount)} ({toFa(Math.round((correctCount / answeredCount) * 100))}٪)
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {session.mode === 'timed' && !session.submitted && (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-subtle)] text-xs font-mono text-[var(--text-primary)]"
                dir="ltr"
              >
                <Timer className="w-3.5 h-3.5 text-[var(--accent)]" />
                {formatClock(session.secondsLeft)}
              </span>
            )}
            {session.mode === 'timed' && !session.submitted && (
              <button
                type="button"
                onClick={() => setSession((prev) => (prev ? finalizeTimedSession(prev) : prev))}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)]"
              >
                پایان و تصحیح
              </button>
            )}
            <button
              type="button"
              onClick={toggleFlag}
              className={`p-1.5 rounded-lg border transition-colors ${
                session.flags[q.id]
                  ? 'border-[var(--trap-bar)] bg-[var(--trap-bg)] text-[var(--trap-bar)]'
                  : 'border-[var(--border-subtle)] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]'
              }`}
              title="نشان‌گذاری سوال"
            >
              <Flag className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setMapOpen((o) => !o)}
              className="lg:hidden p-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-muted)]"
              aria-label="نقشه سوالات"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {mapOpen && (
          <div className="lg:hidden rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4">
            {renderQuestionMap()}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_270px] gap-6 items-start">
          {/* Question Card */}
          <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 sm:p-7 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] pb-3 border-b border-[var(--border-subtle)]">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono" dir="ltr" data-testid="qbank-question-id">
                  {q.id}
                </span>
                <span>·</span>
                <span>{QTYPE_LABELS[q.type] || q.type}</span>
                <span>·</span>
                <span>{q.difficulty === 'very_hard' ? 'بسیار سخت' : 'سخت'}</span>
              </div>
              <span className="text-[11px]" dir="ltr">
                {q.subtopic}
              </span>
            </div>

            <div
              className="text-sm sm:text-[15.5px] leading-8 sm:leading-9 text-[var(--text-primary)] font-medium"
              dangerouslySetInnerHTML={{ __html: formatBidiPlainText(q.stem, true) }}
            />

            {/* Options */}
            <div className="space-y-2.5">
              {OPTION_LETTERS.map((letter, idx) => {
                const isChosen = chosen === letter;
                const isCorrect = q.correct === letter;
                let borderCls =
                  'border-[var(--border-subtle)] bg-[var(--bg-page)]/60 hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]/70';

                if (showFeedback) {
                  if (isCorrect) {
                    borderCls = 'border-[var(--success)] bg-[var(--success-bg)]';
                  } else if (isChosen && !isCorrect) {
                    borderCls = 'border-[var(--danger)] bg-[var(--danger-bg)]';
                  } else {
                    borderCls = 'border-[var(--border-subtle)] opacity-75';
                  }
                } else if (isChosen) {
                  borderCls = 'border-[var(--accent)] bg-[var(--accent-soft)]';
                }

                return (
                  <button
                    key={letter}
                    type="button"
                    disabled={showFeedback}
                    onClick={() => handleChooseOption(letter)}
                    data-testid={`qbank-option-${letter}`}
                    data-is-correct={String(isCorrect)}
                    className={`w-full text-right rounded-xl border px-4 py-3.5 transition-all flex items-start gap-3 ${borderCls}`}
                  >
                    <span
                      className="w-7 h-7 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center text-xs font-bold shrink-0 mt-0.5"
                      dir="ltr"
                    >
                      {letter}
                    </span>
                    <span
                      className="flex-1 text-xs sm:text-sm leading-7 text-[var(--text-primary)]"
                      dangerouslySetInnerHTML={{
                        __html: formatBidiPlainText(q.options[letter] || ''),
                      }}
                    />
                    <span className="hidden sm:inline text-[10px] font-mono text-[var(--text-muted)] mt-1">
                      {idx + 1}
                    </span>
                    {showFeedback && isCorrect && (
                      <CheckCircle2 className="w-4 h-4 text-[var(--success)] shrink-0 mt-1" />
                    )}
                    {showFeedback && isChosen && !isCorrect && (
                      <XCircle className="w-4 h-4 text-[var(--danger)] shrink-0 mt-1" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Detailed Explanation & Distractor Analysis */}
            {showFeedback && (
              <div
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 p-5 space-y-4 animate-fade-in"
                data-testid="qbank-explanation"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold">
                    {chosen === q.correct ? (
                      <span className="text-[var(--success)]">پاسخ صحیح! (گزینه {q.correct})</span>
                    ) : (
                      <span className="text-[var(--danger)]">
                        پاسخ نادرست — گزینه صحیح: {q.correct} (به‌طور خودکار به صف مرور FSRS اضافه شد)
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-[var(--text-muted)]" dir="ltr">
                    {q.abbas_ref}
                  </span>
                </div>

                <p
                  className="text-xs sm:text-sm leading-8 text-[var(--text-primary)]"
                  dangerouslySetInnerHTML={{ __html: formatBidiPlainText(q.explanation, true) }}
                />

                {q.distractor_notes && Object.keys(q.distractor_notes).length > 0 && (
                  <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
                    <div className="text-xs font-semibold text-[var(--text-muted)]">
                      تحلیل گزینه‌های غلط:
                    </div>
                    <ul className="space-y-1.5 text-xs leading-7 text-[var(--text-secondary)]">
                      {Object.entries(q.distractor_notes).map(([opt, note]) => (
                        <li key={opt} className="flex items-start gap-2">
                          <span className="font-bold text-[var(--text-primary)] shrink-0" dir="ltr">
                            {opt}:
                          </span>
                          <span
                            dangerouslySetInnerHTML={{ __html: formatBidiPlainText(note || '') }}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {Array.isArray(q.related_molecules) && q.related_molecules.length > 0 && (
                  <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center flex-wrap gap-1.5">
                    <span className="text-[11px] text-[var(--text-muted)] ml-1">
                      مولکول‌های مرتبط:
                    </span>
                    {q.related_molecules.map((mid) => (
                      <button
                        key={mid}
                        type="button"
                        onClick={() => onSelectMolecule(mid)}
                        dir="ltr"
                        className="px-2 py-0.5 rounded-md text-[11px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--accent-text)] hover:border-[var(--accent)]"
                      >
                        {mid}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Navigation Bar */}
            <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                disabled={session.index === 0}
                onClick={goPrevQuestion}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-[var(--bg-subtle)] text-[var(--text-primary)] disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" /> سوال قبلی (K)
              </button>

              <span className="hidden sm:inline text-[11px] text-[var(--text-muted)]">
                کلیدهای میانبر: ۱-۴ انتخاب · J/K جابه‌جایی · Space بعدی
              </span>

              <button
                type="button"
                disabled={session.index >= session.questions.length - 1}
                onClick={goNextQuestion}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)] disabled:opacity-40"
              >
                سوال بعدی (J) <ChevronLeft className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Desktop Question Navigator Rail */}
          <aside className="hidden lg:block sticky top-20 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 space-y-3">
            <div className="text-xs font-semibold text-[var(--text-muted)]">
              نقشه سوالات ({toFa(session.questions.length)})
            </div>
            <div className="max-h-[60vh] overflow-y-auto">{renderQuestionMap()}</div>
          </aside>
        </div>
      </div>
    );
  }

  // ===========================================================================
  // QBank Setup / Wrong Bank / Virtualized Browse UI
  // ===========================================================================
  return (
    <div className="w-full space-y-6 pb-14 animate-fade-in">
      {/* Sub-Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => setSubTab('practice')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs transition-colors ${
              subTab === 'practice'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-sm'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <Play className="w-3.5 h-3.5" /> ساخت آزمون
          </button>
          <button
            type="button"
            onClick={() => setSubTab('wrong')}
            data-testid="qbank-wrong-tab"
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs transition-colors ${
              subTab === 'wrong'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-sm'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <BookmarkX className="w-3.5 h-3.5" /> بانک غلط‌ها ({toFa(wrongItems.length)})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('browse')}
            data-testid="qbank-browse-tab"
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs transition-colors ${
              subTab === 'browse'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-sm'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <ListFilter className="w-3.5 h-3.5" /> فهرست کامل تست‌ها
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenSrs}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-[var(--accent-soft)] text-[var(--accent-text)] hover:opacity-90"
        >
          <Sparkles className="w-3.5 h-3.5" /> مرور هوشمند FSRS
        </button>
      </div>

      {/* Practice Builder */}
      {subTab === 'practice' && (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.25fr)_minmax(300px,0.75fr)] gap-6 items-start">
          <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 sm:p-6 space-y-6">
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-[var(--text-primary)]">
                طراحی آزمون مفهومی و ترکیبی ایمونولوژی ابولعباس
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                تمام پاسخ‌ها در دیتابیس محلی IndexedDB ذخیره می‌شوند و هر پاسخ غلط به‌صورت خودکار وارد صف مرور هوشمند FSRS می‌گردد.
              </p>
            </div>

            {/* Chapter & Mode */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text-muted)]">فصل هدف</label>
                <select
                  value={selectedChapter}
                  onChange={(e) => setSelectedChapter(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl text-sm bg-[var(--bg-page)] border border-[var(--border-subtle)]"
                >
                  <option value="ALL">
                    همه فصل‌های آماده ({toFa(qbankIndex.reduce((a, b) => a + b.count, 0))} تست)
                  </option>
                  {qbankIndex.map((entry) => (
                    <option key={entry.code} value={entry.code}>
                      فصل {toFa(entry.chapter)}: {entry.title_fa} ({toFa(entry.count)} تست)
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text-muted)]">حالت اجرا</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMode('tutor')}
                    className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-medium border ${
                      mode === 'tutor'
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)] font-semibold'
                        : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <GraduationCap className="w-4 h-4" /> آموزشی (Tutor)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('timed')}
                    className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-medium border ${
                      mode === 'timed'
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)] font-semibold'
                        : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <Timer className="w-4 h-4" /> زمان‌دار (Timed)
                  </button>
                </div>
              </div>
            </div>

            {/* Question Types */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--text-muted)]">تیپ سوالات</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {ALL_TYPES.map((t) => {
                  const active = selectedTypes.includes(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => toggleType(t)}
                      className={`px-3.5 py-2.5 rounded-xl text-xs text-right border transition-colors ${
                        active
                          ? 'bg-[var(--bg-subtle)] border-[var(--accent)] text-[var(--text-primary)] font-semibold'
                          : 'border-[var(--border-subtle)] text-[var(--text-muted)]'
                      }`}
                    >
                      {QTYPE_LABELS[t]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Difficulty, Count, Shuffle */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text-muted)]">سطح سختی</label>
                <select
                  value={selectedDiff}
                  onChange={(e) => setSelectedDiff(e.target.value as 'ALL' | 'hard' | 'very_hard')}
                  className="w-full px-3 py-2 rounded-xl text-xs bg-[var(--bg-page)] border border-[var(--border-subtle)]"
                >
                  <option value="ALL">همه (سخت و بسیار سخت)</option>
                  <option value="hard">فقط سخت (Hard)</option>
                  <option value="very_hard">فقط بسیار سخت (Very Hard)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text-muted)]">تعداد سوالات</label>
                <div className="grid grid-cols-4 gap-1">
                  {[10, 20, 40, 100].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setQuestionLimit(n)}
                      className={`py-2 rounded-lg text-xs border ${
                        questionLimit === n
                          ? 'bg-[var(--text-primary)] text-[var(--bg-page)] border-transparent font-semibold'
                          : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {toFa(n)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text-muted)]">ترتیب سوالات</label>
                <button
                  type="button"
                  onClick={() => setShuffleOrder((s) => !s)}
                  className={`w-full py-2 px-3 rounded-xl text-xs border ${
                    shuffleOrder
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)] font-medium'
                      : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  {shuffleOrder ? 'تصادفی (Shuffle فعال)' : 'ترتیب منظم فصل'}
                </button>
              </div>
            </div>

            <button
              type="button"
              disabled={loadingSession || qbankIndex.length === 0}
              onClick={() => void startSession()}
              data-testid="start-qbank-btn"
              className="w-full py-3 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-bold hover:opacity-90 disabled:opacity-50 inline-flex items-center justify-center gap-2"
            >
              <Play className="w-4 h-4" />
              {loadingSession ? 'در حال بارگذاری سوالات...' : 'شروع جلسه آزمون'}
            </button>
          </section>

          {/* Ready Chapters Quick-Launch Cards */}
          <aside className="space-y-3">
            <div className="text-xs font-semibold text-[var(--text-muted)]">
              شروع سریع به تفکیک فصل ({toFa(qbankIndex.length)} فصل آماده)
            </div>
            {qbankIndex.map((entry) => (
              <div
                key={entry.code}
                className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 space-y-3"
              >
                <div>
                  <div className="text-xs font-semibold text-[var(--accent-text)]">
                    فصل {toFa(entry.chapter)} · {toFa(entry.count)} تست
                  </div>
                  <div className="text-sm font-bold text-[var(--text-primary)] mt-0.5">
                    {entry.title_fa}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]" dir="ltr">
                    {entry.title_en}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void startSession(null, 'tutor', entry.code)}
                    className="flex-1 py-2 rounded-xl text-xs font-semibold bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
                  >
                    تمرین آموزشی ({toFa(questionLimit)} تست)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedChapter(entry.code);
                      setSubTab('browse');
                    }}
                    className="px-3 py-2 rounded-xl text-xs border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                  >
                    فهرست
                  </button>
                </div>
              </div>
            ))}
          </aside>
        </div>
      )}

      {/* Wrong Bank (Virtualized) */}
      {subTab === 'wrong' && (
        <section className="space-y-4" data-testid="wrong-bank-section">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-[var(--text-secondary)]">
              {toFa(wrongItems.length)} سوال غلط ذخیره‌شده در IndexedDB (تمامی این موارد به‌صورت خودکار وارد صف مرور FSRS نیز شده‌اند)
            </div>
            {wrongItems.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void startSession(
                      wrongItems
                        .filter((w) => w.questionSnapshot)
                        .map((w) => ({ q: w.questionSnapshot!, chapterCode: w.chapterCode })),
                      'tutor'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)]"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> آزمون مجدد غلط‌ها
                </button>
                <button
                  type="button"
                  onClick={() => exportWrongBankToAnkiCsv(wrongItems)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                >
                  <Download className="w-3.5 h-3.5" /> خروجی Anki CSV
                </button>
              </div>
            )}
          </div>

          {wrongItems.length === 0 ? (
            <div className="py-16 text-center rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-sm text-[var(--text-muted)]">
              بانک غلط‌ها خالی است — آفرین!
            </div>
          ) : (
            <div
              ref={wrongScrollRef}
              className="h-[62vh] min-h-[340px] overflow-y-auto rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
            >
              <div
                style={{
                  height: `${wrongVirtualizer.getTotalSize()}px`,
                  width: '100%',
                  position: 'relative',
                }}
              >
                {wrongVirtualizer.getVirtualItems().map((vRow) => {
                  const item = wrongItems[vRow.index];
                  const q = item?.questionSnapshot;
                  if (!item || !q) return null;
                  return (
                    <div
                      key={item.questionId}
                      data-index={vRow.index}
                      ref={wrongVirtualizer.measureElement}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        transform: `translateY(${vRow.start}px)`,
                      }}
                      data-testid="wrong-bank-item"
                      className="p-4 sm:p-5 border-b border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                    >
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap text-xs text-[var(--text-muted)]">
                          <span className="font-mono text-[var(--danger)]" dir="ltr">
                            {q.id}
                          </span>
                          <span>·</span>
                          <span>{QTYPE_LABELS[q.type]}</span>
                          <span>·</span>
                          <span>{toFa(item.wrongCount)} بار اشتباه</span>
                        </div>
                        <p
                          className="text-xs sm:text-sm text-[var(--text-primary)] leading-7 line-clamp-2"
                          dangerouslySetInnerHTML={{ __html: formatBidiPlainText(q.stem) }}
                        />
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void startSession([{ q, chapterCode: item.chapterCode }], 'tutor')
                          }
                          className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
                        >
                          مرور سوال
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeQuestionFromWrongBank(item.questionId)}
                          className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--bg-subtle)]"
                          title="حذف از بانک غلط‌ها"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Virtualized Full Question Browser (60fps up to 4,200+ questions) */}
      {subTab === 'browse' && (
        <section className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_220px] gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={browseSearch}
                onChange={(e) => setBrowseSearch(e.target.value)}
                placeholder="جستجو در متن، زیرمبحث یا شناسه تست..."
                className="w-full pr-10 pl-3 py-2.5 text-sm rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
              />
            </div>
            <select
              value={selectedChapter}
              onChange={(e) => setSelectedChapter(e.target.value)}
              className="px-3 py-2.5 text-sm rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
            >
              <option value="ALL">همه فصل‌ها</option>
              {qbankIndex.map((entry) => (
                <option key={entry.code} value={entry.code}>
                  فصل {toFa(entry.chapter)} ({toFa(entry.count)})
                </option>
              ))}
            </select>
          </div>

          <div className="text-xs text-[var(--text-muted)]">
            {browseLoading
              ? 'در حال بارگذاری سوالات...'
              : `نمایش مجازی‌سازی‌شده ${toFa(filteredBrowse.length)} تست (برای حل روی هر سوال کلیک کنید)`}
          </div>

          <div
            ref={browseScrollRef}
            className="h-[64vh] min-h-[420px] overflow-y-auto rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
            data-testid="qbank-virtual-list"
          >
            <div
              style={{
                height: `${browseVirtualizer.getTotalSize()}px`,
                width: '100%',
                position: 'relative',
              }}
            >
              {browseVirtualizer.getVirtualItems().map((vRow) => {
                const entry = filteredBrowse[vRow.index];
                if (!entry) return null;
                const { q, chapterCode } = entry;
                const att = attemptMap.get(q.id);
                return (
                  <button
                    key={q.id}
                    type="button"
                    data-index={vRow.index}
                    ref={browseVirtualizer.measureElement}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${vRow.start}px)`,
                    }}
                    onClick={() => void startSession([{ q, chapterCode }], 'tutor')}
                    className="text-right p-4 border-b border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]/70 transition-colors flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap text-[11px] text-[var(--text-muted)]">
                        <span className="font-mono font-semibold text-[var(--accent-text)]" dir="ltr">
                          {q.id}
                        </span>
                        <span>·</span>
                        <span>{QTYPE_LABELS[q.type]}</span>
                        <span>·</span>
                        <span dir="ltr">{q.subtopic}</span>
                      </div>
                      <p
                        className="text-xs sm:text-sm text-[var(--text-primary)] leading-6 line-clamp-2"
                        dangerouslySetInnerHTML={{ __html: formatBidiPlainText(q.stem) }}
                      />
                    </div>
                    <div className="shrink-0 flex items-center gap-1.5 pt-1">
                      {att ? (
                        att.isCorrect ? (
                          <CheckCircle2 className="w-4 h-4 text-[var(--success)]" />
                        ) : (
                          <XCircle className="w-4 h-4 text-[var(--danger)]" />
                        )
                      ) : (
                        <BookOpen className="w-4 h-4 text-[var(--text-muted)] opacity-50" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
