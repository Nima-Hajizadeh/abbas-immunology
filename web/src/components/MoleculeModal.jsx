import React, { useEffect } from 'react';
import { X, BookOpen, Stethoscope } from 'lucide-react';
import { toFa } from '../utils/storage';
import { formatBidiPlainText } from '../utils/markdownParser';

export default function MoleculeModal({ molecule, fallbackId, onClose, onJumpChapter }) {
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  if (!molecule && !fallbackId) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px] animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Minimal Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[var(--border-subtle)]">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-[var(--text-primary)]" dir="ltr">
              {molecule ? molecule.name : fallbackId}
            </h3>
            <div className="flex items-center gap-2 mt-1 text-xs text-[var(--text-muted)]">
              <span dir="ltr">{molecule?.category || 'Molecule'}</span>
              <span>·</span>
              <span className="font-mono" dir="ltr">
                {molecule ? molecule.id : fallbackId}
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
            aria-label="بستن"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        {!molecule ? (
          <div className="p-6 text-sm text-[var(--text-secondary)] leading-7">
            شناسه مولکول <span dir="ltr" className="font-medium text-[var(--text-primary)]">{fallbackId}</span> هنوز در دیتابیس مولکول‌ها ثبت نشده است.
          </div>
        ) : (
          <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto text-sm">
            {/* Source & Target Cells */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="text-xs font-semibold text-[var(--text-muted)] mb-1.5">
                  سلول‌های مبدا (Source)
                </div>
                <p className="text-xs sm:text-[13px] text-[var(--text-primary)] leading-6" dir="ltr">
                  {(molecule.source_cells || []).length > 0
                    ? molecule.source_cells.join(' · ')
                    : '—'}
                </p>
              </div>
              <div>
                <div className="text-xs font-semibold text-[var(--text-muted)] mb-1.5">
                  سلول‌های هدف (Target)
                </div>
                <p className="text-xs sm:text-[13px] text-[var(--text-primary)] leading-6" dir="ltr">
                  {(molecule.target_cells || []).length > 0
                    ? molecule.target_cells.join(' · ')
                    : '—'}
                </p>
              </div>
            </div>

            {/* Key Function */}
            <div className="pt-4 border-t border-[var(--border-subtle)]">
              <h4 className="text-xs font-semibold text-[var(--text-muted)] mb-1.5">
                عملکرد کلیدی و مکانیسم اثر
              </h4>
              <p
                className="text-sm text-[var(--text-primary)] leading-8"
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
                className="py-3 px-4 rounded-l-lg"
              >
                <h4
                  style={{ color: 'var(--pearl-bar)' }}
                  className="flex items-center gap-1.5 text-xs font-semibold mb-1"
                >
                  <Stethoscope className="w-3.5 h-3.5" />
                  <span>نکته بالینی</span>
                </h4>
                <p
                  className="text-xs sm:text-sm text-[var(--text-primary)] leading-7"
                  dangerouslySetInnerHTML={{
                    __html: formatBidiPlainText(molecule.clinical_note),
                  }}
                />
              </div>
            )}

            {/* Chapters */}
            {Array.isArray(molecule.chapters) && molecule.chapters.length > 0 && (
              <div className="pt-4 border-t border-[var(--border-subtle)] flex items-center justify-between flex-wrap gap-2">
                <span className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                  <BookOpen className="w-3.5 h-3.5" />
                  فصل‌های مرتبط:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {molecule.chapters.map((ch) => (
                    <button
                      key={ch}
                      onClick={() => {
                        onJumpChapter?.(Number(ch));
                        onClose();
                      }}
                      className="text-xs font-medium px-2.5 py-1 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] transition-colors"
                    >
                      فصل {toFa(ch)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
