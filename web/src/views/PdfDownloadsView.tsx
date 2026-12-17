import { useMemo, useState } from 'react';
import {
  FileDown,
  Check,
  BookOpen,
  FileText,
  Zap,
  ClipboardCheck,
  Search,
  ArrowLeft,
  Cloud,
} from 'lucide-react';
import type { Manifest, PdfLayerKey } from '../types';
import { toFa } from '../utils/bidi';
import {
  PDF_LAYER_META,
  buildPdfFilename,
  formatFileSizeFa,
  resolvePdfUrl,
} from '../utils/pdfDownload';

const LAYER_ICONS: Record<PdfLayerKey, typeof BookOpen> = {
  full: BookOpen,
  quick: Zap,
  'exam-sheet': FileText,
  qbank: ClipboardCheck,
};

interface PdfDownloadsViewProps {
  manifest: Manifest | undefined;
  onOpenChapter: (chNum: number) => void;
}

export default function PdfDownloadsView({ manifest, onOpenChapter }: PdfDownloadsViewProps) {
  const [filterText, setFilterText] = useState('');
  const [startedKeys, setStartedKeys] = useState<Record<string, boolean>>({});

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
      (Object.entries(ch.pdf_outputs || {}) as [PdfLayerKey, boolean][]).forEach(([k, exists]) => {
        if (exists) {
          totalFiles += 1;
          totalBytes += Number(ch.pdf_sizes?.[k] || 0);
        }
      });
    });
    return { totalFiles, totalBytes };
  }, [readyChapters]);

  const markDownloadStarted = (btnId: string) => {
    setStartedKeys((prev) => ({ ...prev, [btnId]: true }));
    window.setTimeout(() => {
      setStartedKeys((prev) => {
        const next = { ...prev };
        delete next[btnId];
        return next;
      });
    }, 2600);
  };

  return (
    <div className="w-full space-y-6 pb-14 animate-fade-in">
      {/* Header */}
      <header className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <FileDown className="w-4 h-4 text-[var(--accent)]" />
            <span>نسخه‌های چاپی کم‌حجم و شارپ (سفیدومشکی مینیمال + شکل‌ها و SVGهای رنگی)</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
            مرکز دانلود مستقیم PDF جزوه‌ها و دفترچه‌های تست
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-7">
            دانلود مستقیم جریانی (Direct Streaming) — به محض لمس یا کلیک، دانلود منیجر مرورگر فوراً سرعت و درصد را نشان می‌دهد بدون توقف، بافرینگ یا باز شدن صفحه جدید.
          </p>
        </div>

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

      {/* Filter Bar */}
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
                  onClick={() => onOpenChapter(ch.chapter)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors shrink-0"
                >
                  <span>مطالعه آنلاین فصل</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {PDF_LAYER_META.map((meta) => {
                  const available = Boolean(ch.pdf_outputs?.[meta.key]);
                  const btnId = `${ch.code}-${meta.key}`;
                  const isStarted = Boolean(startedKeys[btnId]);
                  const Icon = LAYER_ICONS[meta.key];
                  const sizeStr = formatFileSizeFa(ch.pdf_sizes?.[meta.key]);
                  const pages = ch.pdf_pages?.[meta.key];
                  const isReleaseHosted = Boolean(ch.pdf_release_urls?.[meta.key]);
                  const downloadUrl = available ? resolvePdfUrl(ch, meta.key) : '';
                  const filename = buildPdfFilename(ch.code, meta.key);

                  return (
                    <div
                      key={meta.key}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)]/70 p-4 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                            <Icon className="w-4 h-4 text-[var(--accent)]" />
                            {meta.label}
                          </span>
                          {isReleaseHosted && (
                            <span
                              className="inline-flex items-center gap-0.5 text-[10px] text-[var(--text-muted)]"
                              title="میزبانی مستقیم جریانی روی GitHub Releases"
                            >
                              <Cloud className="w-3 h-3" /> Release
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[var(--text-secondary)] leading-6">
                          {meta.desc}
                        </p>
                      </div>

                      <div className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
                        <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                          <span>{pages ? `${toFa(pages)} صفحه` : '—'}</span>
                          <span dir="ltr">{sizeStr || '—'}</span>
                        </div>
                        {available ? (
                          <a
                            href={downloadUrl}
                            download={filename}
                            rel="noopener"
                            onClick={() => markDownloadStarted(btnId)}
                            data-testid={`pdf-download-${ch.code}-${meta.key}`}
                            data-download-mode="streaming"
                            className={`w-full inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-semibold transition-colors ${
                              isStarted
                                ? 'bg-[var(--success)] text-white'
                                : 'bg-[var(--accent)] text-[var(--accent-fg)] hover:opacity-90'
                            }`}
                          >
                            {isStarted ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                دانلود شروع شد
                              </>
                            ) : (
                              <>
                                <FileDown className="w-3.5 h-3.5" />
                                دانلود مستقیم PDF
                              </>
                            )}
                          </a>
                        ) : (
                          <span className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-semibold bg-[var(--bg-subtle)] text-[var(--text-muted)] cursor-not-allowed">
                            موجود نیست
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {pendingChapters.length > 0 && (
        <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 space-y-3">
          <div className="text-xs font-semibold text-[var(--text-muted)]">
            فصل‌های در انتظار تولید PDF ({toFa(pendingChapters.length)} فصل)
          </div>
          <div className="flex flex-wrap gap-2">
            {pendingChapters.map((ch) => (
              <span
                key={ch.code}
                className="px-2.5 py-1 rounded-lg text-xs bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
              >
                فصل {toFa(ch.chapter)}: {ch.title_fa || ch.title_en}
              </span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
