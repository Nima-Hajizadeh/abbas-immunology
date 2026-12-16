import React, { useEffect, useMemo, useState } from 'react';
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
} from 'lucide-react';
import {
  toFa,
  recordQuestionAttempt,
  removeFromWrongBank,
  exportWrongBankToAnkiCsv,
} from '../utils/storage';
import { formatBidiPlainText, syncedUrl } from '../utils/markdownParser';

const QTYPE_LABELS = {
  clinical: 'سناریوی بالینی',
  experimental: 'آزمایش فکری / تجربی',
  conceptual: 'تله مفهومی و مقایسه‌ای',
  data_analysis: 'تحلیل شکل و داده',
};

function formatClock(sec) {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export default function QBankView({
  qbankIndex,
  wrongBank,
  onProgressUpdated,
  onSelectMolecule,
}) {
  const [subTab, setSubTab] = useState('practice');
  const [selectedChapter, setSelectedChapter] = useState('ALL');
  const [selectedTypes, setSelectedTypes] = useState(Object.keys(QTYPE_LABELS));
  const [selectedDiff, setSelectedDiff] = useState('ALL');
  const [mode, setMode] = useState('tutor');
  const [questionLimit, setQuestionLimit] = useState(20);
  const [shuffleOrder, setShuffleOrder] = useState(true);

  const [session, setSession] = useState(null);
  const [loadingSession, setLoadingSession] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);

  useEffect(() => {
    if (!session || session.mode !== 'timed' || session.submitted) return;
    const id = setInterval(() => {
      setSession((prev) => {
        if (!prev || prev.submitted) return prev;
        if (prev.secondsLeft <= 1) {
          return finalizeTimedSession({ ...prev, secondsLeft: 0 });
        }
        return { ...prev, secondsLeft: prev.secondsLeft - 1 };
      });
    }, 1000);
    return () => clearInterval(id);
  }, [session?.mode, session?.submitted]);

  const finalizeTimedSession = (curr) => {
    curr.questions.forEach((item) => {
      const chosen = curr.answers[item.q.id];
      if (chosen) {
        recordQuestionAttempt(item.q, chosen, item.chapterCode);
      }
    });
    onProgressUpdated();
    return { ...curr, submitted: true, index: 0 };
  };

  const toggleType = (t) => {
    setSelectedTypes((prev) =>
      prev.includes(t) ? (prev.length > 1 ? prev.filter((x) => x !== t) : prev) : [...prev, t]
    );
  };

  const startSession = async (customItems = null, customMode = null, overrideChapter = null) => {
    setLoadingSession(true);
    try {
      let pool = [];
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
            fetch(syncedUrl(`qbank/${t.code}.json`))
              .then((r) => (r.ok ? r.json() : []))
              .then((qs) => qs.map((q) => ({ q, chapterCode: t.code })))
          )
        );
        pool = fetched.flat().filter(({ q }) => {
          if (!selectedTypes.includes(q.type)) return false;
          if (selectedDiff !== 'ALL' && q.difficulty !== selectedDiff) return false;
          return true;
        });
      }

      if (shuffleOrder) {
        pool = [...pool].sort(() => Math.random() - 0.5);
      }
      const chosen = customItems ? pool : pool.slice(0, questionLimit);
      if (chosen.length === 0) {
        setLoadingSession(false);
        return;
      }

      const activeMode = customMode || mode;
      setSession({
        mode: activeMode,
        questions: chosen,
        index: 0,
        answers: {},
        flags: {},
        submitted: false,
        secondsLeft: chosen.length * 75,
      });
      setSubTab('practice');
    } finally {
      setLoadingSession(false);
    }
  };

  const wrongItems = useMemo(
    () =>
      Object.values(wrongBank || {}).sort(
        (a, b) => new Date(b.lastWrongAt || 0) - new Date(a.lastWrongAt || 0)
      ),
    [wrongBank]
  );

  // ========================================================
  // Full-Width Two-Column Focus Quiz Session
  // ========================================================
  if (session) {
    const current = session.questions[session.index];
    const q = current.q;
    const chosen = session.answers[q.id];
    const showFeedback = session.mode === 'tutor' ? Boolean(chosen) : session.submitted;
    const answeredCount = Object.keys(session.answers).length;
    const correctCount = session.questions.filter(
      (item) => session.answers[item.q.id] === item.q.correct
    ).length;

    const handleChoose = (optLetter) => {
      if (session.mode === 'tutor' && chosen) return;
      if (session.submitted) return;

      if (session.mode === 'tutor') {
        recordQuestionAttempt(q, optLetter, current.chapterCode);
        onProgressUpdated();
      }
      setSession((prev) => ({
        ...prev,
        answers: { ...prev.answers, [q.id]: optLetter },
      }));
    };

    const toggleFlag = () => {
      setSession((prev) => ({
        ...prev,
        flags: { ...prev.flags, [q.id]: !prev.flags[q.id] },
      }));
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
              onClick={() => setSession((p) => ({ ...p, index: idx }))}
              className={`w-8 h-8 rounded-lg text-xs font-medium relative transition-opacity ${style} ${
                isCurr
                  ? 'ring-2 ring-offset-2 ring-[var(--accent)] ring-offset-[var(--bg-surface)]'
                  : ''
              }`}
            >
              {toFa(idx + 1)}
              {isFlagged && (
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--trap-bar)] absolute top-1 right-1" />
              )}
            </button>
          );
        })}
      </div>
    );

    return (
      <div className="w-full space-y-5 pb-12 animate-fade-in">
        {/* Full-Width Quiet Session Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-[var(--border-subtle)] text-xs">
          <div className="flex items-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => setSession(null)}
              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium"
            >
              ← بازگشت به تنظیمات آزمون
            </button>
            <span className="text-[var(--border-strong)]">|</span>
            <span className="font-semibold text-[var(--text-primary)]">
              سوال {toFa(session.index + 1)} از {toFa(session.questions.length)}
            </span>
            <span className="text-[var(--text-muted)]">
              ({session.mode === 'tutor' ? 'حالت آموزشی' : 'آزمون زمان‌دار'})
            </span>
          </div>

          <div className="flex items-center gap-3">
            {session.mode === 'timed' && !session.submitted && (
              <span
                className={`inline-flex items-center gap-1 font-mono ${
                  session.secondsLeft < 60
                    ? 'text-[var(--danger)] font-bold'
                    : 'text-[var(--text-secondary)]'
                }`}
                dir="ltr"
              >
                <Timer className="w-3.5 h-3.5" />
                {formatClock(session.secondsLeft)}
              </span>
            )}

            {(session.submitted || session.mode === 'tutor') && answeredCount > 0 && (
              <span className="text-[var(--success)] font-medium">
                دقت: {toFa(Math.round((correctCount / answeredCount) * 100))}٪ (
                {toFa(correctCount)}/{toFa(answeredCount)})
              </span>
            )}

            <button
              type="button"
              onClick={() => setMapOpen((o) => !o)}
              className="xl:hidden inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>نقشه</span>
            </button>

            {session.mode === 'timed' && !session.submitted && (
              <button
                type="button"
                onClick={() => setSession((prev) => finalizeTimedSession(prev))}
                className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] font-medium"
              >
                تصحیح آزمون
              </button>
            )}
          </div>
        </div>

        {/* Mobile/Tablet Collapsible Navigator */}
        {mapOpen && (
          <div className="xl:hidden p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] animate-fade-in">
            {renderQuestionMap()}
          </div>
        )}

        {/* Two-Column Full-Width Active Exam Workspace */}
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.4fr)_minmax(340px,0.95fr)] gap-6 items-start">
          {/* Primary Column: Spacious Question Card */}
          <article className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-6 sm:p-8 space-y-6">
            {/* Quiet Metadata Line */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-[var(--accent-text)]">
                  {QTYPE_LABELS[q.type] || q.type}
                </span>
                <span>·</span>
                <span>{q.difficulty === 'very_hard' ? 'بسیار سخت' : 'سخت'}</span>
                <span>·</span>
                <span className="truncate max-w-[340px]" dir="ltr">
                  {q.subtopic}
                </span>
              </div>

              <button
                type="button"
                onClick={toggleFlag}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors ${
                  session.flags[q.id]
                    ? 'text-[var(--trap-bar)] bg-[var(--trap-bg)] font-medium'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Flag className="w-3.5 h-3.5" />
                <span>نشان‌گذاری</span>
              </button>
            </div>

            {/* Spacious Stem */}
            <div
              className="text-base sm:text-[17px] text-[var(--text-primary)] leading-[2.05] font-normal"
              dangerouslySetInnerHTML={{ __html: formatBidiPlainText(q.stem, true) }}
            />

            {/* Calm Options */}
            <div className="space-y-3 pt-1">
              {['A', 'B', 'C', 'D'].map((letter) => {
                const isSelected = chosen === letter;
                const isCorrect = q.correct === letter;

                let optionStyle =
                  'border-[var(--border-subtle)] bg-transparent hover:bg-[var(--bg-subtle)]';

                if (showFeedback) {
                  if (isCorrect) {
                    optionStyle = 'border-[var(--success)] bg-[var(--success-bg)]';
                  } else if (isSelected && !isCorrect) {
                    optionStyle = 'border-[var(--danger)] bg-[var(--danger-bg)]';
                  } else {
                    optionStyle = 'border-[var(--border-subtle)] opacity-60';
                  }
                } else if (isSelected) {
                  optionStyle = 'border-[var(--accent)] bg-[var(--accent-soft)]';
                }

                return (
                  <button
                    key={letter}
                    type="button"
                    onClick={() => handleChoose(letter)}
                    className={`w-full text-right px-4 py-3.5 rounded-xl border transition-colors flex items-start gap-3.5 ${optionStyle}`}
                  >
                    <span
                      className="w-6 h-6 rounded-md text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5 bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                      dir="ltr"
                    >
                      {letter}
                    </span>
                    <span
                      className="flex-1 text-sm sm:text-[15px] text-[var(--text-primary)] leading-[1.9]"
                      dangerouslySetInnerHTML={{ __html: formatBidiPlainText(q.options?.[letter]) }}
                    />
                    {showFeedback && isCorrect && (
                      <CheckCircle2 className="w-4 h-4 text-[var(--success)] shrink-0 mt-1" />
                    )}
                    {showFeedback && isSelected && !isCorrect && (
                      <XCircle className="w-4 h-4 text-[var(--danger)] shrink-0 mt-1" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Footer Navigation */}
            <div className="flex items-center justify-between pt-4 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                disabled={session.index === 0}
                onClick={() => setSession((p) => ({ ...p, index: Math.max(0, p.index - 1) }))}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg text-xs sm:text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-35 transition-colors"
              >
                <ChevronRight className="w-4 h-4" /> سوال قبلی
              </button>

              <button
                type="button"
                disabled={session.index >= session.questions.length - 1}
                onClick={() =>
                  setSession((p) => ({
                    ...p,
                    index: Math.min(p.questions.length - 1, p.index + 1),
                  }))
                }
                className="inline-flex items-center gap-1 px-4 py-2 rounded-lg text-xs sm:text-sm bg-[var(--accent)] text-[var(--accent-fg)] font-medium disabled:opacity-35 transition-opacity hover:opacity-90"
              >
                سوال بعدی <ChevronLeft className="w-4 h-4" />
              </button>
            </div>
          </article>

          {/* Secondary Sticky Column: Explanation Panel + Persistent Desktop Question Map */}
          <aside className="xl:sticky xl:top-20 space-y-4">
            {/* Explanation / Feedback Panel */}
            <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 sm:p-6 space-y-4">
              {showFeedback ? (
                <div className="space-y-4 animate-fade-in">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs pb-3 border-b border-[var(--border-subtle)]">
                    <span className="font-semibold text-[var(--success)]">
                      پاسخ صحیح: گزینه <span dir="ltr">{q.correct}</span>
                    </span>
                    <span className="text-[var(--text-muted)]" dir="ltr">
                      {q.abbas_ref}
                    </span>
                  </div>

                  <p
                    className="text-sm text-[var(--text-primary)] leading-[1.95]"
                    dangerouslySetInnerHTML={{ __html: formatBidiPlainText(q.explanation) }}
                  />

                  <div className="space-y-2.5 pt-3 border-t border-[var(--border-subtle)]">
                    <h5 className="text-xs font-semibold text-[var(--text-muted)]">
                      تحلیل گزینه‌های نادرست
                    </h5>
                    <ul className="space-y-2 text-xs sm:text-[13px] text-[var(--text-secondary)]">
                      {Object.entries(q.distractor_notes || {}).map(([k, note]) => (
                        <li key={k} className="flex items-start gap-2.5 leading-7">
                          <span
                            className="font-semibold text-[var(--danger)] shrink-0 w-4 text-center"
                            dir="ltr"
                          >
                            {k}
                          </span>
                          <span
                            dangerouslySetInnerHTML={{ __html: formatBidiPlainText(note) }}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>

                  {Array.isArray(q.related_molecules) && q.related_molecules.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[var(--border-subtle)] text-xs">
                      <span className="text-[var(--text-muted)]">مولکول‌های مرتبط:</span>
                      {q.related_molecules.map((mid) => (
                        <button
                          key={mid}
                          type="button"
                          onClick={() => onSelectMolecule(mid)}
                          dir="ltr"
                          className="px-2 py-0.5 rounded-md bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] transition-colors"
                        >
                          {mid}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-8 text-center space-y-2">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    پنل پاسخنامه و تحلیل مکانیسم
                  </div>
                  <p className="text-xs text-[var(--text-muted)] leading-6">
                    {session.mode === 'tutor'
                      ? 'با انتخاب یکی از ۴ گزینه، توضیح علمی دقیق، تحلیل ۳ گزینه انحرافی و ارجاع ابولعباس بلافاصله در این پنل نمایش داده می‌شود.'
                      : 'در حالت زمان‌دار، پس از کلیک روی «تصحیح آزمون» پاسخنامه کامل تمام سوالات اینجا فعال می‌شود.'}
                  </p>
                </div>
              )}
            </div>

            {/* Persistent Desktop Question Map */}
            <div className="hidden xl:block rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--text-muted)] flex items-center gap-1.5">
                  <LayoutGrid className="w-3.5 h-3.5" />
                  نقشه سوالات
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  پاسخ‌داده‌شده: {toFa(answeredCount)} / {toFa(session.questions.length)}
                </span>
              </div>
              {renderQuestionMap()}
            </div>
          </aside>
        </div>
      </div>
    );
  }

  // ========================================================
  // Full-Width Exam Setup & Wrong Bank View
  // ========================================================
  return (
    <div className="w-full space-y-6 pb-12 animate-fade-in">
      {/* Header & Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
        <div className="inline-flex p-0.5 rounded-lg bg-[var(--bg-subtle)] gap-0.5">
          <button
            type="button"
            onClick={() => setSubTab('practice')}
            className={`px-4 py-1.5 rounded-md text-xs sm:text-sm transition-colors flex items-center gap-1.5 ${
              subTab === 'practice'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold border border-[var(--border-subtle)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <GraduationCap className="w-4 h-4 opacity-80" />
            شروع آزمون
          </button>
          <button
            type="button"
            onClick={() => setSubTab('wrong-bank')}
            className={`px-4 py-1.5 rounded-md text-xs sm:text-sm transition-colors flex items-center gap-1.5 ${
              subTab === 'wrong-bank'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold border border-[var(--border-subtle)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <BookmarkX className="w-4 h-4 opacity-80" />
            بانک غلط‌ها ({toFa(wrongItems.length)})
          </button>
        </div>

        {subTab === 'wrong-bank' && wrongItems.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                startSession(
                  wrongItems.map((w) => ({ q: w.question, chapterCode: w.chapterCode })),
                  'tutor'
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--accent)] text-[var(--accent-fg)]"
            >
              <RotateCcw className="w-3.5 h-3.5" /> مرور مجدد
            </button>
            <button
              type="button"
              onClick={() => exportWrongBankToAnkiCsv(wrongItems)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            >
              <Download className="w-3.5 h-3.5" /> خروجی Anki CSV
            </button>
          </div>
        )}
      </div>

      {subTab === 'practice' ? (
        qbankIndex.length === 0 ? (
          <div className="py-16 text-center text-sm text-[var(--text-secondary)]">
            هنوز بانک تست فصلی تولید نشده است.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.45fr)_minmax(320px,0.9fr)] gap-6 items-start">
            {/* Primary Exam Builder Card */}
            <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-6 sm:p-8 space-y-7">
              {/* Mode Selector */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <button
                  type="button"
                  onClick={() => setMode('tutor')}
                  className={`p-4 rounded-xl border text-right transition-colors ${
                    mode === 'tutor'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold text-sm text-[var(--text-primary)] mb-1">
                    <GraduationCap className="w-4 h-4 text-[var(--accent)]" />
                    حالت آموزشی (Tutor)
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-6">
                    نمایش فوری پاسخ، تحلیل مکانیسم و علت غلط بودن گزینه‌های انحرافی پس از هر سوال.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setMode('timed')}
                  className={`p-4 rounded-xl border text-right transition-colors ${
                    mode === 'timed'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold text-sm text-[var(--text-primary)] mb-1">
                    <Timer className="w-4 h-4 text-[var(--accent)]" />
                    آزمون زمان‌دار (Timed)
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-6">
                    تایمر ۷۵ ثانیه‌ای به ازای هر سوال و نمایش کارنامه و پاسخنامه پس از پایان آزمون.
                  </p>
                </button>
              </div>

              {/* Clean Filters */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1.5">فصل</label>
                  <select
                    value={selectedChapter}
                    onChange={(e) => setSelectedChapter(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-[var(--bg-page)] border border-[var(--border-subtle)] focus:outline-none focus:border-[var(--border-strong)]"
                  >
                    <option value="ALL">همه فصل‌های موجود</option>
                    {qbankIndex.map((entry) => (
                      <option key={entry.code} value={entry.code}>
                        فصل {toFa(entry.chapter)}: {entry.title_fa} ({toFa(entry.count)})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1.5">سطح دشواری</label>
                  <select
                    value={selectedDiff}
                    onChange={(e) => setSelectedDiff(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-[var(--bg-page)] border border-[var(--border-subtle)] focus:outline-none focus:border-[var(--border-strong)]"
                  >
                    <option value="ALL">سخت و بسیار سخت</option>
                    <option value="hard">فقط سخت</option>
                    <option value="very_hard">فقط بسیار سخت</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1.5">تعداد سوالات</label>
                  <select
                    value={questionLimit}
                    onChange={(e) => setQuestionLimit(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-[var(--bg-page)] border border-[var(--border-subtle)] focus:outline-none focus:border-[var(--border-strong)]"
                  >
                    {[10, 20, 40, 60, 100, 200].map((n) => (
                      <option key={n} value={n}>
                        {toFa(n)} سوال
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Quiet Type Toggles */}
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-2">تیپ سوالات</label>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(QTYPE_LABELS).map(([key, label]) => {
                    const active = selectedTypes.includes(key);
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => toggleType(key)}
                        className={`px-3.5 py-1.5 rounded-lg text-xs border transition-colors ${
                          active
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)] font-medium'
                            : 'bg-transparent text-[var(--text-secondary)] border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[var(--border-subtle)]">
                <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shuffleOrder}
                    onChange={(e) => setShuffleOrder(e.target.checked)}
                    className="rounded border-[var(--border-strong)]"
                  />
                  ترتیب تصادفی سوالات
                </label>

                <button
                  type="button"
                  disabled={loadingSession}
                  onClick={() => startSession()}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[var(--accent)] hover:opacity-90 text-[var(--accent-fg)] font-medium text-sm transition-opacity"
                >
                  <Play className="w-4 h-4" />
                  {loadingSession ? 'در حال آماده‌سازی...' : 'شروع آزمون'}
                </button>
              </div>
            </div>

            {/* Side Column: Available Chapter Banks Overview */}
            <aside className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[var(--accent)]" />
                  <span>بانک‌های تست آماده</span>
                </h3>
                <span className="text-xs text-[var(--text-muted)]">
                  مجموع {toFa(qbankIndex.reduce((s, e) => s + (e.count || 0), 0))} تست
                </span>
              </div>

              <div className="space-y-3">
                {qbankIndex.map((entry) => {
                  const isActive = selectedChapter === entry.code;
                  return (
                    <div
                      key={entry.code}
                      className={`rounded-xl border p-4 space-y-2.5 transition-colors ${
                        isActive
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]/60'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-page)]/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[var(--text-primary)]">
                            فصل {toFa(entry.chapter)}: {entry.title_fa}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5" dir="ltr">
                            {entry.title_en}
                          </div>
                        </div>
                        <span className="text-xs font-bold text-[var(--accent-text)] shrink-0">
                          {toFa(entry.count)} تست
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 text-[11px] text-[var(--text-secondary)]">
                        <span>بالینی: {toFa(entry.types?.clinical || 0)}</span>
                        <span>آزمایش فکری: {toFa(entry.types?.experimental || 0)}</span>
                        <span>مفهومی: {toFa(entry.types?.conceptual || 0)}</span>
                        <span>تحلیل داده: {toFa(entry.types?.data_analysis || 0)}</span>
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedChapter(entry.code);
                            startSession(null, null, entry.code);
                          }}
                          className="text-xs font-medium text-[var(--accent-text)] hover:underline"
                        >
                          شروع سریع این فصل ←
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </aside>
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {wrongItems.length === 0 ? (
            <div className="xl:col-span-2 py-16 text-center space-y-2 text-sm text-[var(--text-secondary)] rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              <p className="font-semibold text-[var(--text-primary)]">بانک غلط‌های شما خالی است</p>
              <p className="text-xs text-[var(--text-muted)]">
                سوالاتی که در آزمون اشتباه پاسخ دهید به‌طور خودکار اینجا ثبت می‌شوند.
              </p>
            </div>
          ) : (
            wrongItems.map((entry) => {
              const q = entry.question;
              return (
                <div
                  key={q.id}
                  className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                    <div className="flex items-center gap-2">
                      <span className="text-[var(--danger)] font-medium">
                        {toFa(entry.wrongCount)} بار غلط
                      </span>
                      <span>·</span>
                      <span dir="ltr">{q.subtopic}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        removeFromWrongBank(q.id);
                        onProgressUpdated();
                      }}
                      className="inline-flex items-center gap-1 text-[var(--text-muted)] hover:text-[var(--success)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> حذف
                    </button>
                  </div>

                  <p
                    className="text-sm text-[var(--text-primary)] leading-8"
                    dangerouslySetInnerHTML={{ __html: formatBidiPlainText(q.stem, true) }}
                  />

                  <div className="pt-3 border-t border-[var(--border-subtle)] text-xs sm:text-sm space-y-1.5">
                    <div className="font-semibold text-[var(--success)]">
                      پاسخ صحیح (<span dir="ltr">{q.correct}</span>):{' '}
                      <span
                        className="font-normal text-[var(--text-primary)]"
                        dangerouslySetInnerHTML={{
                          __html: formatBidiPlainText(q.options?.[q.correct]),
                        }}
                      />
                    </div>
                    <p
                      className="text-[var(--text-secondary)] leading-7"
                      dangerouslySetInnerHTML={{ __html: formatBidiPlainText(q.explanation) }}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
