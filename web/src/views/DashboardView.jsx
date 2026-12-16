import React, { useMemo } from 'react';
import { ArrowLeft, Trash2, FileDown } from 'lucide-react';
import { toFa, clearQBankProgress } from '../utils/storage';

const TYPE_LABELS = {
  clinical: 'سناریوی بالینی',
  experimental: 'آزمایش فکری / تجربی',
  conceptual: 'مفهومی و مقایسه‌ای',
  data_analysis: 'تحلیل شکل و داده',
};

export default function DashboardView({
  manifest,
  history,
  wrongBank,
  onOpenChapter,
  onNavigate,
  onProgressUpdated,
}) {
  const stats = useMemo(() => {
    const entries = Object.values(history || {});
    const totalAnswered = entries.length;
    const totalCorrect = entries.filter((e) => e.isCorrect).length;
    const accuracy = totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0;

    const byType = {};
    Object.keys(TYPE_LABELS).forEach((t) => {
      const subset = entries.filter((e) => e.type === t);
      const corr = subset.filter((e) => e.isCorrect).length;
      byType[t] = {
        total: subset.length,
        correct: corr,
        pct: subset.length > 0 ? Math.round((corr / subset.length) * 100) : 0,
      };
    });

    return {
      totalAnswered,
      totalCorrect,
      accuracy,
      wrongCount: Object.keys(wrongBank || {}).length,
      byType,
    };
  }, [history, wrongBank]);

  const chapters = manifest?.chapters || [];

  const totalPdfs = useMemo(
    () =>
      chapters.reduce((acc, ch) => {
        const outs = ch.pdf_outputs || {};
        return acc + Object.values(outs).filter(Boolean).length;
      }, 0),
    [chapters]
  );

  const kpis = [
    {
      label: 'فصل‌های آماده',
      value: `${toFa(manifest?.processed_chapters || 0)} از ${toFa(manifest?.total_chapters || 0)}`,
    },
    {
      label: 'تست‌های موجود',
      value: toFa(manifest?.total_questions || 0),
      onClick: () => onNavigate('qbank'),
    },
    {
      label: 'فایل‌های PDF آماده',
      value: toFa(totalPdfs),
      sub: 'دانلود مستقیم درون سایت',
      onClick: () => onNavigate('pdfs'),
    },
    {
      label: 'دقت پاسخ‌گویی',
      value: stats.totalAnswered > 0 ? `${toFa(stats.accuracy)}٪` : '—',
      sub:
        stats.totalAnswered > 0
          ? `${toFa(stats.totalCorrect)} از ${toFa(stats.totalAnswered)}`
          : 'هنوز آزمونی ثبت نشده',
    },
    {
      label: 'مولکول‌ها / کارت Anki',
      value: `${toFa(manifest?.total_molecules || 0)} / ${toFa(manifest?.total_anki_cards || 0)}`,
      onClick: () => onNavigate('molecules'),
    },
    {
      label: 'بانک غلط‌ها',
      value: toFa(stats.wrongCount),
      onClick: () => onNavigate('qbank'),
    },
  ];

  return (
    <div className="w-full space-y-8 pb-12 animate-fade-in">
      {/* Full-Width Quiet KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
        {kpis.map((card, i) => (
          <div
            key={i}
            onClick={card.onClick}
            className={`rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-4 py-4 ${
              card.onClick ? 'cursor-pointer hover:border-[var(--border-strong)] transition-colors' : ''
            }`}
          >
            <div className="text-xs text-[var(--text-muted)]">{card.label}</div>
            <div className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] mt-2">
              {card.value}
            </div>
            {card.sub && (
              <div className="text-[11px] text-[var(--text-muted)] mt-1">{card.sub}</div>
            )}
          </div>
        ))}
      </div>

      {/* Accuracy by Question Type */}
      <section className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            عملکرد به تفکیک تیپ سوال
          </h3>
          {stats.totalAnswered > 0 && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm('آیا تمام آمار پاسخ‌گویی و بانک غلط‌ها پاک شود؟')) {
                  clearQBankProgress();
                  onProgressUpdated();
                }
              }}
              className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--danger)]"
            >
              <Trash2 className="w-3.5 h-3.5" /> ریست آمار
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {Object.entries(TYPE_LABELS).map(([key, label]) => {
            const info = stats.byType[key];
            return (
              <div key={key} className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">{label}</span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {info.total > 0 ? `${toFa(info.pct)}٪` : '—'}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                    style={{ width: `${info.pct}%` }}
                  />
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  {toFa(info.correct)} درست از {toFa(info.total)} پاسخ
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Full-Width Clean Chapter Roadmap */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            فهرست کامل فصل‌های ایمونولوژی ابولعباس (ویرایش ۱۱)
          </h3>
          <span className="text-xs text-[var(--text-muted)]">
            {toFa(chapters.length)} فصل
          </span>
        </div>

        <div className="overflow-x-auto rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
          <table className="w-full text-sm text-right border-collapse">
            <thead className="text-xs text-[var(--text-muted)] border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40">
              <tr>
                <th className="px-5 py-3 font-semibold">فصل</th>
                <th className="px-5 py-3 font-semibold">عنوان</th>
                <th className="px-4 py-3 font-semibold">صفحات کتاب</th>
                <th className="px-4 py-3 font-semibold">وضعیت</th>
                <th className="px-4 py-3 font-semibold">بانک تست</th>
                <th className="px-4 py-3 font-semibold">فایل‌های PDF</th>
                <th className="px-5 py-3 font-semibold"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {chapters.map((ch) => {
                const pdfCount = Object.values(ch.pdf_outputs || {}).filter(Boolean).length;
                return (
                  <tr
                    key={ch.code}
                    className="hover:bg-[var(--bg-subtle)]/60 transition-colors"
                  >
                    <td className="px-5 py-3.5 text-xs font-semibold text-[var(--text-secondary)] whitespace-nowrap">
                      فصل {toFa(ch.chapter)}
                    </td>
                    <td className="px-5 py-3.5">
                      {ch.title_fa && (
                        <div className="font-medium text-[var(--text-primary)]">
                          {ch.title_fa}
                        </div>
                      )}
                      <div className="text-xs text-[var(--text-muted)] mt-0.5" dir="ltr">
                        {ch.title_en}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[var(--text-muted)] whitespace-nowrap" dir="ltr">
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
