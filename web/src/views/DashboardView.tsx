import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, Trash2, FileDown, Flame, Timer, Brain, Bookmark } from 'lucide-react';
import type { LayerId, Manifest, QBankQuestionType, RouteTab } from '../types';
import { appDb, clearAllQBankStats, deleteBookmark } from '../db/appDb';
import { toFa } from '../utils/bidi';

const TYPE_LABELS: Record<QBankQuestionType, string> = {
  clinical: 'سناریوی بالینی',
  experimental: 'آزمایشی / Knockout',
  conceptual: 'مفهومی و مقایسه‌ای',
  data_analysis: 'تحلیل نمودار و داده',
};

const TYPE_KEYS: QBankQuestionType[] = ['clinical', 'experimental', 'conceptual', 'data_analysis'];

interface DashboardViewProps {
  manifest: Manifest | undefined;
  onOpenChapter: (chNum: number, layer?: LayerId, headingId?: string) => void;
  onNavigate: (tab: RouteTab) => void;
  onPracticeWeakCell: (chapterCode: string, qType: QBankQuestionType) => void;
}

export default function DashboardView({
  manifest,
  onOpenChapter,
  onNavigate,
  onPracticeWeakCell,
}: DashboardViewProps) {
  const attempts = useLiveQuery(() => appDb.qbank_attempts.toArray(), []) ?? [];
  const fsrsCards = useLiveQuery(() => appDb.fsrs_cards.toArray(), []) ?? [];
  const progressRows = useLiveQuery(() => appDb.study_progress.toArray(), []) ?? [];
  const bookmarks =
    useLiveQuery(() => appDb.bookmarks.orderBy('updatedAt').reverse().toArray(), []) ?? [];

  const chapters = manifest?.chapters || [];
  const processedChapters = useMemo(() => chapters.filter((c) => c.processed), [chapters]);

  const stats = useMemo(() => {
    const totalAnswered = attempts.length;
    const totalCorrect = attempts.filter((a) => a.isCorrect).length;
    const accuracy = totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0;
    const wrongCount = attempts.filter((a) => a.inWrongBank).length;

    const nowMs = Date.now();
    const dueFsrs = fsrsCards.filter((c) => new Date(c.due).getTime() <= nowMs).length;

    const byType: Record<QBankQuestionType, { total: number; correct: number; pct: number }> = {
      clinical: { total: 0, correct: 0, pct: 0 },
      experimental: { total: 0, correct: 0, pct: 0 },
      conceptual: { total: 0, correct: 0, pct: 0 },
      data_analysis: { total: 0, correct: 0, pct: 0 },
    };

    for (const a of attempts) {
      if (byType[a.type]) {
        byType[a.type].total += 1;
        if (a.isCorrect) byType[a.type].correct += 1;
      }
    }
    for (const k of TYPE_KEYS) {
      byType[k].pct =
        byType[k].total > 0 ? Math.round((byType[k].correct / byType[k].total) * 100) : 0;
    }

    // Heatmap matrix: chapterCode -> type -> { total, correct, pct }
    const heatmap: Record<
      string,
      Record<QBankQuestionType, { total: number; correct: number; pct: number | null }>
    > = {};
    for (const ch of processedChapters) {
      heatmap[ch.code] = {
        clinical: { total: 0, correct: 0, pct: null },
        experimental: { total: 0, correct: 0, pct: null },
        conceptual: { total: 0, correct: 0, pct: null },
        data_analysis: { total: 0, correct: 0, pct: null },
      };
    }
    for (const a of attempts) {
      const row = heatmap[a.chapterCode];
      if (row && row[a.type]) {
        row[a.type].total += 1;
        if (a.isCorrect) row[a.type].correct += 1;
      }
    }
    for (const code of Object.keys(heatmap)) {
      for (const t of TYPE_KEYS) {
        const cell = heatmap[code][t];
        cell.pct = cell.total > 0 ? Math.round((cell.correct / cell.total) * 100) : null;
      }
    }

    // Pomodoro logs
    const todayKey = new Date().toISOString().slice(0, 10);
    const pomodoroLogs = progressRows
      .filter((r) => r.kind === 'pomodoro' && r.dateKey)
      .sort((a, b) => String(b.dateKey).localeCompare(String(a.dateKey)));
    const todayPomodoro = pomodoroLogs.find((r) => r.dateKey === todayKey);
    const totalPomodoroMins = pomodoroLogs.reduce((acc, r) => acc + (r.pomodoroMinutes || 0), 0);
    const totalPomodoroSessions = pomodoroLogs.reduce((acc, r) => acc + (r.sessionsCount || 0), 0);

    return {
      totalAnswered,
      totalCorrect,
      accuracy,
      wrongCount,
      dueFsrs,
      byType,
      heatmap,
      todayPomodoroMins: todayPomodoro?.pomodoroMinutes ?? 0,
      totalPomodoroMins,
      totalPomodoroSessions,
      recentPomodoro: pomodoroLogs.slice(0, 7).reverse(),
    };
  }, [attempts, fsrsCards, progressRows, processedChapters]);

  const totalPdfs = useMemo(
    () =>
      chapters.reduce((acc, ch) => {
        const outs = ch.pdf_outputs || {};
        return acc + Object.values(outs).filter(Boolean).length;
      }, 0),
    [chapters]
  );

  const heatCellStyle = (pct: number | null): string => {
    if (pct === null) {
      return 'bg-[var(--bg-subtle)]/70 text-[var(--text-muted)] border-[var(--border-subtle)]';
    }
    if (pct >= 80) {
      return 'bg-[var(--success-bg)] text-[var(--success)] border-[var(--success)]/35';
    }
    if (pct >= 55) {
      return 'bg-[var(--trap-bg)] text-[var(--trap-bar)] border-[var(--trap-bar)]/35';
    }
    return 'bg-[var(--danger-bg)] text-[var(--danger)] border-[var(--danger)]/40';
  };

  const kpis = [
    {
      label: 'فصل‌های آماده',
      value: `${toFa(manifest?.processed_chapters || 0)} از ${toFa(manifest?.total_chapters || 0)}`,
      onClick: () => onNavigate('study'),
    },
    {
      label: 'دقت کل پاسخ‌گویی',
      value: stats.totalAnswered > 0 ? `${toFa(stats.accuracy)}٪` : '—',
      sub:
        stats.totalAnswered > 0
          ? `${toFa(stats.totalCorrect)} از ${toFa(stats.totalAnswered)} تست`
          : 'هنوز تستی پاسخ نداده‌اید',
      onClick: () => onNavigate('qbank'),
    },
    {
      label: 'صف مرور هوشمند FSRS',
      value: toFa(stats.dueFsrs),
      sub: `${toFa(fsrsCards.length)} کل کارت‌ها`,
      onClick: () => onNavigate('srs'),
    },
    {
      label: 'بانک غلط‌ها',
      value: toFa(stats.wrongCount),
      sub: 'ذخیره در IndexedDB',
      onClick: () => onNavigate('qbank'),
    },
    {
      label: 'مطالعه پومودورو',
      value: `${toFa(Math.round(stats.totalPomodoroMins))} دقیقه`,
      sub: `امروز: ${toFa(stats.todayPomodoroMins.toFixed(1))} دق · ${toFa(stats.totalPomodoroSessions)} جلسه`,
    },
    {
      label: 'فایل‌های PDF آماده',
      value: toFa(totalPdfs),
      sub: `${toFa(manifest?.total_molecules || 0)} مولکول`,
      onClick: () => onNavigate('pdfs'),
    },
  ];

  return (
    <div className="w-full space-y-7 pb-14 animate-fade-in" data-testid="dashboard-view">
      {/* KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
        {kpis.map((card, i) => (
          <div
            key={i}
            onClick={card.onClick}
            className={`rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-4 py-4 ${
              card.onClick
                ? 'cursor-pointer hover:border-[var(--border-strong)] transition-colors'
                : ''
            }`}
          >
            <div className="text-xs text-[var(--text-muted)]">{card.label}</div>
            <div className="text-lg sm:text-xl font-bold text-[var(--text-primary)] mt-2">
              {card.value}
            </div>
            {card.sub && (
              <div className="text-[11px] text-[var(--text-muted)] mt-1 truncate">{card.sub}</div>
            )}
          </div>
        ))}
      </div>

      {/* Weakness Heatmap Matrix (Chapters x 4 Question Types) + Pomodoro Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.45fr)_minmax(290px,0.55fr)] gap-6 items-start">
        <section
          className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 sm:p-6 space-y-4"
          data-testid="weakness-heatmap"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                <Flame className="w-4 h-4 text-[var(--trap-bar)]" />
                نقشه حرارتی نقاط ضعف (Weakness Heatmap)
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                دقت شما به تفکیک هر فصل و ۴ تیپ تست — برای تمرین فوری روی هر خانه کلیک کنید
              </p>
            </div>
            {stats.totalAnswered > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm('آیا تمام آمار پاسخ‌گویی و بانک غلط‌ها پاک شود؟')) {
                    void clearAllQBankStats();
                  }
                }}
                className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--danger)]"
              >
                <Trash2 className="w-3.5 h-3.5" /> ریست آمار
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right border-separate border-spacing-2">
              <thead>
                <tr className="text-[var(--text-muted)]">
                  <th className="py-1 px-2 font-semibold">فصل</th>
                  {TYPE_KEYS.map((t) => (
                    <th key={t} className="py-1 px-2 font-semibold text-center whitespace-nowrap">
                      {TYPE_LABELS[t]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {processedChapters.map((ch) => (
                  <tr key={ch.code}>
                    <td className="py-1.5 px-2 font-medium text-[var(--text-primary)] whitespace-nowrap">
                      فصل {toFa(ch.chapter)}{' '}
                      <span className="text-[var(--text-muted)] font-normal hidden sm:inline">
                        · {(ch.title_fa || ch.title_en).slice(0, 26)}
                      </span>
                    </td>
                    {TYPE_KEYS.map((t) => {
                      const cell = stats.heatmap[ch.code]?.[t] ?? {
                        total: 0,
                        correct: 0,
                        pct: null,
                      };
                      return (
                        <td key={t} className="p-0">
                          <button
                            type="button"
                            onClick={() => onPracticeWeakCell(ch.code, t)}
                            className={`w-full rounded-xl border px-3 py-2.5 text-center transition-transform hover:scale-[1.02] ${heatCellStyle(cell.pct)}`}
                            title={`تمرین ${TYPE_LABELS[t]} فصل ${ch.chapter}`}
                          >
                            <div className="text-sm font-bold">
                              {cell.pct !== null ? `${toFa(cell.pct)}٪` : '—'}
                            </div>
                            <div className="text-[10px] opacity-80 mt-0.5">
                              {cell.total > 0
                                ? `${toFa(cell.correct)}/${toFa(cell.total)}`
                                : 'شروع تمرین'}
                            </div>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Pomodoro & FSRS Summary Card */}
        <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 space-y-5">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Timer className="w-4 h-4 text-[var(--accent)]" />
              گزارش تمرکز پومودورو و FSRS
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              زمان ثبت‌شده توسط تایمر هدر در دیتابیس محلی IndexedDB
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-[var(--bg-subtle)] p-3.5">
              <div className="text-[11px] text-[var(--text-muted)]">مطالعه امروز</div>
              <div className="text-lg font-bold text-[var(--text-primary)] mt-1" data-testid="dashboard-pomodoro-today">
                {toFa(stats.todayPomodoroMins.toFixed(1))} دق
              </div>
            </div>
            <div className="rounded-xl bg-[var(--bg-subtle)] p-3.5">
              <div className="text-[11px] text-[var(--text-muted)]">کارت‌های آماده FSRS</div>
              <div className="text-lg font-bold text-[var(--accent-text)] mt-1">
                {toFa(stats.dueFsrs)} کارت
              </div>
            </div>
          </div>

          {stats.recentPomodoro.length > 0 ? (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                روزهای اخیر:
              </div>
              {stats.recentPomodoro.map((r) => (
                <div key={r.id} className="flex items-center justify-between text-xs gap-2">
                  <span className="font-mono text-[var(--text-muted)]" dir="ltr">
                    {r.dateKey}
                  </span>
                  <div className="flex-1 h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--accent)]"
                      style={{
                        width: `${Math.min(100, Math.max(8, ((r.pomodoroMinutes || 0) / 60) * 100))}%`,
                      }}
                    />
                  </div>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {toFa((r.pomodoroMinutes || 0).toFixed(1))} دق
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-[var(--text-muted)] bg-[var(--bg-subtle)]/50 rounded-xl p-3.5 leading-6">
              برای ثبت خودکار زمان مطالعه، تایمر پومودورو در نوار بالا را روشن کنید.
            </div>
          )}

          <button
            type="button"
            onClick={() => onNavigate('srs')}
            className="w-full py-2.5 rounded-xl text-xs font-semibold bg-[var(--accent-soft)] text-[var(--accent-text)] hover:opacity-90 inline-flex items-center justify-center gap-1.5"
          >
            <Brain className="w-4 h-4" /> شروع مرور هوشمند امروز ({toFa(stats.dueFsrs)})
          </button>
        </section>
      </div>

      {/* Saved Study Bookmarks Card */}
      <section
        className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 sm:p-6 space-y-3.5"
        data-testid="dashboard-bookmarks"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Bookmark className="w-4 h-4 text-[var(--accent)]" />
              بوکمارک‌های مطالعه شما ({toFa(bookmarks.length)})
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              با یک کلیک دقیقاً به همان زیربخش و محل نشانه‌گذاری‌شده در جزوه برگردید.
            </p>
          </div>
        </div>

        {bookmarks.length === 0 ? (
          <div className="rounded-xl bg-[var(--bg-subtle)]/55 p-4 text-xs text-[var(--text-muted)] leading-6">
            هنوز بخشی را بوکمارک نکرده‌اید. کنار هر تیتر در صفحه مطالعه روی آیکون بوکمارک کلیک کنید تا اینجا ثبت شود.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {bookmarks.map((bm) => (
              <div
                key={bm.id}
                data-testid="dashboard-bookmark-item"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)]/70 p-3.5 flex items-start justify-between gap-2.5"
              >
                <div className="min-w-0 space-y-1 flex-1">
                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--accent-text)] font-semibold">
                    <span>فصل {toFa(bm.chapterNum)}</span>
                    {bm.chapterTitle && (
                      <span className="text-[var(--text-muted)] font-normal truncate">
                        · {bm.chapterTitle}
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-semibold text-[var(--text-primary)] leading-6 line-clamp-2">
                    {bm.headingTitle}
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenChapter(bm.chapterNum, bm.layer, bm.headingId)}
                    data-testid={`dashboard-jump-bm-${bm.headingId}`}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent-text)] hover:underline pt-1"
                  >
                    <span>رفتن به بوکمارک</span>
                    <ArrowLeft className="w-3 h-3" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void deleteBookmark(bm.id)}
                  className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--bg-subtle)] shrink-0"
                  title="حذف بوکمارک"
                  aria-label="حذف بوکمارک"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Full 21-Chapter Roadmap */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            فهرست کامل فصل‌های ایمونولوژی ابولعباس (ویرایش ۱۱)
          </h3>
          <span className="text-xs text-[var(--text-muted)]">{toFa(chapters.length)} فصل</span>
        </div>

        <div className="overflow-x-auto rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
          <table className="w-full text-sm text-right border-collapse">
            <thead className="text-xs text-[var(--text-muted)] border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40">
              <tr>
                <th className="px-5 py-3 font-semibold">فصل</th>
                <th className="px-5 py-3 font-semibold">عنوان</th>
                <th className="px-4 py-3 font-semibold">صفحات کتاب</th>
                <th className="px-4 py-3 font-semibold">وضعیت</th>
                <th className="px-4 py-3 font-semibold">بانک تست</th>
                <th className="px-4 py-3 font-semibold">PDF</th>
                <th className="px-5 py-3 font-semibold"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {chapters.map((ch) => {
                const pdfCount = Object.values(ch.pdf_outputs || {}).filter(Boolean).length;
                return (
                  <tr key={ch.code} className="hover:bg-[var(--bg-subtle)]/60 transition-colors">
                    <td className="px-5 py-3.5 text-xs font-semibold text-[var(--text-secondary)] whitespace-nowrap">
                      فصل {toFa(ch.chapter)}
                    </td>
                    <td className="px-5 py-3.5">
                      {ch.title_fa && (
                        <div className="font-medium text-[var(--text-primary)]">{ch.title_fa}</div>
                      )}
                      <div className="text-xs text-[var(--text-muted)] mt-0.5" dir="ltr">
                        {ch.title_en}
                      </div>
                    </td>
                    <td
                      className="px-4 py-3.5 text-xs text-[var(--text-muted)] whitespace-nowrap"
                      dir="ltr"
                    >
                      {ch.book_start_page && ch.book_end_page
                        ? `${ch.book_start_page}–${ch.book_end_page}`
                        : '—'}
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                      {ch.processed ? (
                        <span className="text-[var(--success)] font-medium">آماده مطالعه</span>
                      ) : (
                        <span className="text-[var(--text-muted)]">در انتظار</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[var(--text-secondary)] whitespace-nowrap">
                      {ch.qbank_count > 0 ? `${toFa(ch.qbank_count)} تست` : '—'}
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                      {pdfCount > 0 ? (
                        <button
                          type="button"
                          onClick={() => onNavigate('pdfs')}
                          className="inline-flex items-center gap-1 text-[var(--accent-text)] hover:underline"
                        >
                          <FileDown className="w-3.5 h-3.5" />
                          <span>{toFa(pdfCount)} فایل</span>
                        </button>
                      ) : (
                        <span className="text-[var(--text-muted)]">—</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap text-left">
                      {ch.processed && (
                        <button
                          type="button"
                          onClick={() => onOpenChapter(ch.chapter)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)] hover:underline"
                        >
                          مطالعه <ArrowLeft className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
