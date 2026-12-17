import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { useScrollLock } from '../hooks/useScrollLock';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  titleDir?: 'rtl' | 'ltr';
  testId?: string;
  children: React.ReactNode;
}

export default function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  titleDir = 'rtl',
  testId = 'bottom-sheet',
  children,
}: BottomSheetProps) {
  useScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-[2px] animate-fade-in"
      style={{ touchAction: 'none', overscrollBehavior: 'none' }}
      onClick={onClose}
      onTouchMove={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault();
        }
      }}
      role="dialog"
      aria-modal="true"
      data-testid={testId}
    >
      <div
        className="w-full max-w-xl rounded-t-2xl bg-[var(--bg-surface)] border-t border-x border-[var(--border-subtle)] shadow-2xl max-h-[84dvh] flex flex-col animate-sheet-up"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle indicator */}
        <div
          className="pt-2.5 pb-1 flex justify-center shrink-0"
          style={{ touchAction: 'none' }}
        >
          <div className="w-10 h-1 rounded-full bg-[var(--border-strong)]" />
        </div>

        {/* Sheet Header */}
        <div
          className="flex items-start justify-between gap-3 px-5 py-3 border-b border-[var(--border-subtle)] shrink-0"
          style={{ touchAction: 'none' }}
        >
          <div className="min-w-0">
            {title && (
              <h3
                className="text-base font-bold text-[var(--text-primary)] leading-snug"
                dir={titleDir}
              >
                {title}
              </h3>
            )}
            {subtitle && (
              <div className="text-xs text-[var(--text-muted)] mt-0.5" dir="ltr">
                {subtitle}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] shrink-0"
            aria-label="بستن"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Sheet Body — isolated iOS Safari momentum scrolling */}
        <div
          className="p-5 overflow-y-auto overscroll-contain flex-1 min-h-0 sheet-scroll-body"
          style={{
            WebkitOverflowScrolling: 'touch',
            overscrollBehavior: 'contain',
            touchAction: 'pan-y',
          }}
          data-testid={`${testId}-body`}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
