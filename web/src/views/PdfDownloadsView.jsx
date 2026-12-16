import React, { useMemo, useState } from 'react';
import {
  FileDown,
  Loader2,
  Check,
  AlertCircle,
  BookOpen,
  FileText,
  Zap,
  ClipboardCheck,
  Search,
  ArrowLeft,
} from 'lucide-react';
import { syncedUrl } from '../utils/markdownParser';
import { toFa } from '../utils/storage';
import {
  PDF_LAYER_META,
  buildPdfFilename,
  downloadPdfDirect,
  formatFileSizeFa,
} from '../utils/pdfDownload';

const LAYER_ICONS = {
  full: BookOpen,
  quick: Zap,
  'exam-sheet': FileText,
  qbank: ClipboardCheck,
};

export default function PdfDownloadsView({ manifest, onOpenChapter }) {
  const [filterText, setFilterText] = useState('');
  const [downloadingKey, setDownloadingKey] = useState(null);
  const [downloadedKeys, setDownloadedKeys] = useState({});
  const [errorMsg, setErrorMsg] = useState('');

  const chapters = manifest?.chapters || [];
  const readyChapters = useMemo(
    () =>
      chapters.filter(
        (ch) =>
          ch.processed &&
          ch.pdf_outputs &&
          Object.values(ch.pdf_outputs).some(Boolean)
      ),
    [chapters]
  );

  const pendingChapters = useMemo(
    () =>
      chapters.filter(
        (ch) =>
          !(
            ch.processed &&
            ch.pdf_outputs &&
            Object.values(ch.pdf_outputs).some(Boolean)
          )
      ),
    [chapters]
  );

  const filteredReady = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return readyChapters;
    return readyChapters.filter(
      (ch) =>
        String(ch.chapter).includes(q) ||
        (ch.title_fa || '').toLowerCase().includes(q) ||
        (ch.title_en || '').toLowerCase().includes(q)
    );
  }, [readyChapters, filterText]);

  const summary = useMemo(() => {
    let totalFiles = 0;
    let totalBytes = 0;
    readyChapters.forEach((ch) => {
      Object.entries(ch.pdf_outputs || {}).forEach(([k, exists]) => {
        if (exists) {
          totalFiles += 1;
          totalBytes += Number(ch.pdf_sizes?.[k] || 0);
        }
      });
    });
    return { totalFiles, totalBytes };
  }, [readyChapters]);

  const handleDownload = async (chapter, layerKey) => {
    const relPath =
      chapter.pdf_paths?.[layerKey] || `pdfs/${chapter.code}/${layerKey}.pdf`;
    const url = syncedUrl(relPath);
    const filename = buildPdfFilename(chapter.code, layerKey);
    const btnId = `${chapter.code}-${layerKey}`;

    setErrorMsg('');
    setDownloadingKey(btnId);
    try {
      await downloadPdfDirect(url, filename);
      setDownloadedKeys((prev) => ({ ...prev, [btnId]: true }));
      window.setTimeout(() => {
        setDownloadedKeys((prev) => {
          const next = { ...prev };
          delete next[btnId];
          return next;
        });
      }, 2800);
    } catch (err) {
      setErrorMsg(
        `خطا در دانلود مستقیم فایل ${filename}: لطفاً اتصال اینترنت را بررسی کرده و دوباره تلاش کنید.`
      );
    } finally {
      setDownloadingKey(null);
    }
  };

  return (
    <div className="w-full space-y-6 pb-14 animate-fade-in">
      {/* Full-Width Editorial Header & Summary Bar */}
      <header className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <FileDown className="w-4 h-4 text-[var(--accent)]" />
            <span>نسخه‌های چاپی استاندارد دانشگاهی (سفیدومشکی مینیمال + شکل‌ها و SVGهای رنگی)</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
            مرکز دانلود مستقیم PDF جزوه‌ها و دفترچه‌های تست
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-7">
            با کلیک روی هر دکمه، فایل PDF مستقیماً روی دستگاه شما ذخیره می‌شود — بدون باز شدن تب یا صفحه جداگانه.
          </p>
        </div>

        {/* Summary KPI Strip + Quick Search */}
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="px-4 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-center min-w-[100px]">
            <div className="text-[11px] text-[var(--text-muted)]">فصل‌های آماده</div>
            <div className="text-base font-bold text-[var(--text-primary)] mt-0.5">
              {toFa(readyChapters.length)} فصل
            </div>
          </div>
          <div className="px-4 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-center min-w-[100px]">
            <div className="text-[11px] text-[var(--text-muted)]">تعداد فایل PDF</div>
            <div className="text-base font-bold text-[var(--text-primary)] mt-0.5">
              {toFa(summary.totalFiles)} فایل
            </div>
          </div>
          {summary.totalBytes > 0 && (
            <div className="px-4 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-center min-w-[110px]">
              <div className="text-[11px] text-[var(--text-muted)]">حجم کل آرشیو</div>
              <div className="text-base font-bold text-[var(--text-primary)] mt-0.5" dir="ltr">
                {formatFileSizeFa(summary.totalBytes)}
              </div>
            </div>
          )}
        </div>
      </header>

      {/* Filter Bar (helpful as more chapters are added) */}
      {readyChapters.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full sm:w-96">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="فیلتر سریع بر اساس شماره یا عنوان فصل..."
              className="w-full pr-10 pl-3 py-2 text-xs sm:text-sm rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:outline-none focus:border-[var(--border-strong)]"
            />
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            نمایش {toFa(filteredReady.length)} از {toFa(readyChapters.length)} فصل آماده دانلود
          </div>
        </div>
      )}

      {/* Download Error Banner */}
      {errorMsg && (
        <div className="rounded-xl px-4 py-3 border border-[var(--danger)] bg-[var(--danger-bg)] text-[var(--danger)] text-xs sm:text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Ready Chapters Full-Width Download Cards */}
      {filteredReady.length === 0 ? (
        <div className="py-16 text-center text-sm text-[var(--text-muted)] rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
          هیچ فصلی با این جستجو یافت نشد.
        </div>
      ) : (
        <div className="space-y-5">
          {filteredReady.map((ch) => (
            <section
              key={ch.code}
              className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden"
            >
              {/* Chapter Header Band */}
              <div className="px-5 sm:px-6 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                    <span className="font-semibold text-[var(--accent-text)]">
                      فصل {toFa(ch.chapter)}
                    </span>
                    <span>·</span>
                    <span>
                      صفحات ابولعباس:{' '}
                      <span dir="ltr">
                        {ch.book_start_page || ch.pdf_start_page}–
                        {ch.book_end_page || ch.pdf_end_page}
                      </span>
                    </span>
                    {ch.figure_count > 0 && (
                      <>
                        <span>·</span>
                        <span>{toFa(ch.figure_count)} شکل کتاب</span>
                      </>
                    )}
                    {ch.diagram_count > 0 && (
                      <>
                        <span>·</span>
                        <span>{toFa(ch.diagram_count)} دیاگرام SVG</span>
                      </>
                    )}
                    {ch.qbank_count > 0 && (
                      <>
                        <span>·</span>
                        <span>{toFa(ch.qbank_count)} تست</span>
                      </>
                    )}
                  </div>
                  <h2 className="text-base sm:text-lg font-bold text-[var(--text-primary)] leading-snug">
                    {ch.title_fa || ch.title_en}
                  </h2>
                  {ch.title_fa && (
                    <p className="text-xs text-[var(--text-secondary)]" dir="ltr">
                      {ch.title_en}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onOpenChapter?.(ch.chapter)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors shrink-0"
                >
                  <span>مطالعه آنلاین فصل</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* 4-Column Direct PDF Download Grid */}
              <div className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {PDF_LAYER_META.map((layer) => {
                  const available = Boolean(ch.pdf_outputs?.[layer.key]);
                  const sizeBytes = ch.pdf_sizes?.[layer.key] || 0;
                  const pageCount = ch.pdf_pages?.[layer.key] || 0;
                  const btnId = `${ch.code}-${layer.key}`;
                  const isBusy = downloadingKey === btnId;
                  const isDone = Boolean(downloadedKeys[btnId]);
                  const Icon = LAYER_ICONS[layer.key] || FileDown;
                  const filename = buildPdfFilename(ch.code, layer.key);

                  return (
                    <div
                      key={layer.key}
                      className={`rounded-xl border p-4 flex flex-col justify-between gap-4 transition-colors ${
                        available
                          ? 'border-[var(--border-subtle)] bg-[var(--bg-page)]/55 hover:border-[var(--border-strong)]'
                          : 'border-[var(--border-subtle)]/60 bg-[var(--bg-subtle)]/30 opacity-60'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="p-1.5 rounded-lg bg-[var(--bg-subtle)] text-[var(--accent)]">
                              <Icon className="w-4 h-4" />
                            </span>
                            <h3 className="text-sm font-bold text-[var(--text-primary)]">
                              {layer.label}
                            </h3>
                          </div>
                          {available && sizeBytes > 0 && (
                            <span
                              className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[var(--bg-subtle)] text-[var(--text-secondary)] shrink-0"
                              dir="ltr"
                            >
                              {formatFileSizeFa(sizeBytes)}
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-[var(--text-secondary)] leading-6">
                          {layer.desc}
                        </p>
                      </div>

                      <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
                        <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                          <span>
                            {available
                              ? pageCount > 0
                                ? `${toFa(pageCount)} صفحه`
                                : 'آماده دانلود'
                              : 'هنوز تولید نشده'}
                          </span>
                          <span className="font-mono text-[10px] truncate max-w-[145px]" dir="ltr">
                            {filename}
                          </span>
                        </div>

                        <button
                          type="button"
                          disabled={!available || isBusy}
                          onClick={() => handleDownload(ch, layer.key)}
                          className={`w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg text-xs font-semibold transition-all ${
                            !available
                              ? 'bg-[var(--bg-subtle)] text-[var(--text-muted)] cursor-not-allowed'
                              : isDone
                                ? 'bg-[var(--success)] text-white'
                                : 'bg-[var(--accent)] hover:opacity-92 text-[var(--accent-fg)]'
                          }`}
                        >
                          {isBusy ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>در حال دانلود فایل...</span>
                            </>
                          ) : isDone ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>دانلود آغاز شد</span>
                            </>
                          ) : (
                            <>
                              <FileDown className="w-3.5 h-3.5" />
                              <span>دانلود مستقیم PDF</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Compact Upcoming Chapters Note */}
      {pendingChapters.length > 0 && (
        <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-5 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
          <span>
            سایر فصل‌های ابولعباس ({toFa(pendingChapters.length)} فصل باقی‌مانده) به‌محض پردازش به‌طور خودکار در همین صفحه با فایل‌های PDF تفکیک‌شده اضافه می‌شوند.
          </span>
          <span className="text-[var(--text-muted)]">
            کل کتاب: {toFa(chapters.length)} فصل
          </span>
        </div>
      )}
    </div>
  );
}
