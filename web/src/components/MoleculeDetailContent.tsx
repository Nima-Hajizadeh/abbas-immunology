import { BookOpen, Stethoscope } from 'lucide-react';
import type { Molecule } from '../types';
import { formatBidiPlainText, toFa } from '../utils/bidi';

interface MoleculeDetailContentProps {
  molecule: Molecule | null;
  fallbackId?: string | null;
  compact?: boolean;
  onJumpChapter?: (chapterNum: number) => void;
}

export default function MoleculeDetailContent({
  molecule,
  fallbackId,
  compact = false,
  onJumpChapter,
}: MoleculeDetailContentProps) {
  if (!molecule) {
    return (
      <div className="text-sm text-[var(--text-secondary)] leading-7">
        شناسه مولکول{' '}
        <span dir="ltr" className="en-term font-semibold text-[var(--text-primary)]">
          {fallbackId}
        </span>{' '}
        هنوز در دیتابیس مولکول‌ها ثبت نشده است.
      </div>
    );
  }

  return (
    <div className={compact ? 'space-y-3.5 text-xs' : 'space-y-5 text-sm'}>
      {/* Source & Target Cells */}
      <div className={compact ? 'space-y-2.5' : 'grid grid-cols-1 sm:grid-cols-2 gap-4'}>
        <div>
          <div className="text-[11px] font-semibold text-[var(--text-muted)] mb-1">
            سلول‌های مبدا (Source)
          </div>
          <p className="text-xs text-[var(--text-primary)] leading-6" dir="ltr">
            {(molecule.source_cells || []).length > 0
              ? molecule.source_cells!.join(' · ')
              : '—'}
          </p>
        </div>
        <div>
          <div className="text-[11px] font-semibold text-[var(--text-muted)] mb-1">
            سلول‌های هدف (Target)
          </div>
          <p className="text-xs text-[var(--text-primary)] leading-6" dir="ltr">
            {(molecule.target_cells || []).length > 0
              ? molecule.target_cells!.join(' · ')
              : '—'}
          </p>
        </div>
      </div>

      {/* Key Function */}
      <div className="pt-3 border-t border-[var(--border-subtle)]">
        <h4 className="text-[11px] font-semibold text-[var(--text-muted)] mb-1">
          عملکرد کلیدی و مکانیسم اثر
        </h4>
        <p
          className={`${compact ? 'text-xs leading-6' : 'text-sm leading-8'} text-[var(--text-primary)]`}
          dangerouslySetInnerHTML={{
            __html: formatBidiPlainText(molecule.key_function || '—'),
          }}
        />
      </div>

      {/* Clinical Note */}
      {molecule.clinical_note && (
        <div
          style={{
            borderRight: '2.5px solid var(--pearl-bar)',
            backgroundColor: 'var(--pearl-bg)',
          }}
          className="py-2.5 px-3.5 rounded-l-lg"
        >
          <h4
            style={{ color: 'var(--pearl-bar)' }}
            className="flex items-center gap-1.5 text-[11px] font-semibold mb-1"
          >
            <Stethoscope className="w-3.5 h-3.5 shrink-0" />
            <span>نکته بالینی</span>
          </h4>
          <p
            className={`${compact ? 'text-xs leading-6' : 'text-xs sm:text-sm leading-7'} text-[var(--text-primary)]`}
            dangerouslySetInnerHTML={{
              __html: formatBidiPlainText(molecule.clinical_note),
            }}
          />
        </div>
      )}

      {/* Related Chapters */}
      {Array.isArray(molecule.chapters) && molecule.chapters.length > 0 && onJumpChapter && (
        <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between flex-wrap gap-2">
          <span className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            <BookOpen className="w-3.5 h-3.5" />
            فصل‌های مرتبط:
          </span>
          <div className="flex flex-wrap gap-1.5">
            {molecule.chapters.map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => onJumpChapter(Number(ch))}
                className="text-xs font-medium px-2.5 py-1 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] transition-colors"
              >
                فصل {toFa(ch)}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
