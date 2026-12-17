import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { Molecule } from '../types';
import { useScrollLock } from '../hooks/useScrollLock';
import BottomSheet from './BottomSheet';
import MoleculeDetailContent from './MoleculeDetailContent';

interface MoleculeModalProps {
  molecule: Molecule | null;
  fallbackId: string | null;
  onClose: () => void;
  onJumpChapter: (chNum: number) => void;
}

export default function MoleculeModal({
  molecule,
  fallbackId,
  onClose,
  onJumpChapter,
}: MoleculeModalProps) {
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 768
  );

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!molecule && !fallbackId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [molecule, fallbackId, onClose]);

  const open = Boolean(molecule || fallbackId);
  useScrollLock(open && !isMobile);

  if (!open) return null;

  const title = molecule ? molecule.name : fallbackId || '';
  const subtitle = `${molecule?.category || 'Molecule'} · ${molecule ? molecule.id : fallbackId}`;

  const handleJump = (chNum: number) => {
    onJumpChapter(chNum);
    onClose();
  };

  if (isMobile) {
    return (
      <BottomSheet
        open={open}
        onClose={onClose}
        title={title}
        subtitle={subtitle}
        titleDir="ltr"
      >
        <MoleculeDetailContent
          molecule={molecule}
          fallbackId={fallbackId}
          onJumpChapter={handleJump}
        />
      </BottomSheet>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px] animate-fade-in"
      style={{ touchAction: 'none', overscrollBehavior: 'none' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      data-testid="molecule-modal"
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[var(--border-subtle)]">
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-bold text-[var(--text-primary)]" dir="ltr">
              {title}
            </h3>
            <div className="text-xs text-[var(--text-muted)] mt-1" dir="ltr">
              {subtitle}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
            aria-label="بستن"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          className="p-6 max-h-[75vh] overflow-y-auto overscroll-contain"
          style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
        >
          <MoleculeDetailContent
            molecule={molecule}
            fallbackId={fallbackId}
            onJumpChapter={handleJump}
          />
        </div>
      </div>
    </div>
  );
}
