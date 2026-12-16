import { toFa } from './storage';

export const PDF_LAYER_META = [
  {
    key: 'full',
    label: 'جزوه کامل',
    shortLabel: 'جزوه کامل',
    desc: 'پوشش ۱۰۰٪ متن ابولعباس، شکل‌های ۳۰۰ DPI، دیاگرام‌های SVG رنگی، جداول مقایسه‌ای و کیس‌های بالینی با پاسخنامه.',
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

export function formatFileSizeFa(bytes) {
  if (!bytes || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) {
    const mb = (bytes / (1024 * 1024)).toFixed(1);
    return `${toFa(mb)} MB`;
  }
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${toFa(kb)} KB`;
}

export function buildPdfFilename(chapterCode, layerKey) {
  const numPart = String(chapterCode || '').replace(/^ch/i, '').padStart(2, '0');
  return `Abbas-Ch${numPart}-${layerKey}.pdf`;
}

/**
 * Direct client-side PDF download via fetch -> Blob -> ObjectURL -> <a download>.
 * Never navigates away or opens an external viewer tab.
 */
export async function downloadPdfDirect(url, filename) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const blob = await res.blob();
  const pdfBlob =
    blob.type === 'application/pdf'
      ? blob
      : new Blob([blob], { type: 'application/pdf' });
  const objectUrl = URL.createObjectURL(pdfBlob);

  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 15000);
  }
}
