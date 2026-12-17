import type { ChapterManifestEntry, PdfLayerKey } from '../types';
import { toFa } from './bidi';
import { syncedUrl } from './url';

export interface PdfLayerMeta {
  key: PdfLayerKey;
  label: string;
  shortLabel: string;
  desc: string;
}

export const PDF_LAYER_META: PdfLayerMeta[] = [
  {
    key: 'full',
    label: 'جزوه کامل',
    shortLabel: 'جزوه کامل',
    desc: 'پوشش ۱۰۰٪ متن ابولعباس، شکل‌های رنگی شارپ، دیاگرام‌های SVG برداری، جداول مقایسه‌ای و کیس‌های بالینی با پاسخنامه.',
  },
  {
    key: 'quick',
    label: 'مرور سریع',
    shortLabel: 'مرور سریع',
    desc: 'خلاصه ۱۰ دقیقه‌ای مسیرهای سیگنالینگ، سلول‌ها و جداول کلیدی برای تثبیت و دوره سریع.',
  },
  {
    key: 'exam-sheet',
    label: 'برگه شب امتحان',
    shortLabel: 'شب امتحان',
    desc: 'چکیده متراکم ۱ تا ۲ صفحه‌ای شامل تله‌های امتحانی، نقایص ژنتیکی و روابط علت‌ومعلولی.',
  },
  {
    key: 'qbank',
    label: 'دفترچه ۲۰۰ تستی',
    shortLabel: 'دفترچه تست',
    desc: 'نیمه اول ۲۰۰ سوال خام برای حل روی کاغذ + نیمه دوم کلید سریع و پاسخنامه تشریحی با تحلیل گزینه‌های غلط.',
  },
];

export function formatFileSizeFa(bytes: number | undefined | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) {
    const mb = (bytes / (1024 * 1024)).toFixed(1);
    return `${toFa(mb)} MB`;
  }
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${toFa(kb)} KB`;
}

export function buildPdfFilename(chapterCode: string, layerKey: PdfLayerKey): string {
  const numPart = String(chapterCode || '').replace(/^ch/i, '').padStart(2, '0');
  return `Abbas-Ch${numPart}-${layerKey}.pdf`;
}

/**
 * Resolve Direct Streaming Download URL for a chapter PDF.
 * Prefers GitHub Releases (`pdf_release_urls`, which serves `Content-Disposition: attachment`
 * for instant native browser streaming downloads without navigating away), while using local
 * `synced-data/pdfs/` on localhost dev/preview or whenever no Release URL is configured.
 */
export function resolvePdfUrl(chapter: ChapterManifestEntry, layerKey: PdfLayerKey): string {
  const relPath = chapter.pdf_paths?.[layerKey] || `pdfs/${chapter.code}/${layerKey}.pdf`;
  const isLocalHost =
    typeof window !== 'undefined' &&
    (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost');

  const releaseUrl = chapter.pdf_release_urls?.[layerKey];
  if (!isLocalHost && releaseUrl && /^https?:\/\//i.test(releaseUrl)) {
    return releaseUrl;
  }
  if (chapter.pdf_paths?.[layerKey]) {
    return syncedUrl(relPath);
  }
  if (releaseUrl && /^https?:\/\//i.test(releaseUrl)) {
    return releaseUrl;
  }
  return syncedUrl(relPath);
}

/**
 * Trigger an instant native browser streaming download (zero RAM fetch->Blob buffering,
 * never opens a separate viewer tab).
 */
export function triggerStreamingPdfDownload(url: string, filename: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
