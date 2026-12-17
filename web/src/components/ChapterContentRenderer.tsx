import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Stethoscope,
  Sparkles,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  CheckCircle2,
  X,
  Highlighter,
  StickyNote,
  Trash2,
} from 'lucide-react';
import type {
  AnnotationRecord,
  CalloutBlock,
  CaseBlock,
  ChapterBlock,
  HighlightColor,
  LayerId,
} from '../types';
import { highlightSearchInHtml, toFa } from '../utils/bidi';
import { rewriteCompiledHtmlUrls } from '../utils/url';
import InteractiveSvgDiagram from './InteractiveSvgDiagram';

interface CaseAccordionProps {
  block: CaseBlock;
  searchQuery: string;
  forceExpandAll: boolean;
  inGrid?: boolean;
  onSelectMolecule?: (id: string) => void;
}

function CaseAccordion({
  block,
  searchQuery,
  forceExpandAll,
  inGrid = false,
  onSelectMolecule,
}: CaseAccordionProps) {
  const [caseOpen, setCaseOpen] = useState(false);
  const [answerOpen, setAnswerOpen] = useState(false);

  const isCaseOpen = forceExpandAll || caseOpen;
  const isAnswerOpen = forceExpandAll || answerOpen;

  const titleHtml = useMemo(
    () => highlightSearchInHtml(rewriteCompiledHtmlUrls(block.titleHtml), searchQuery),
    [block.titleHtml, searchQuery]
  );
  const stemHtml = useMemo(
    () => highlightSearchInHtml(rewriteCompiledHtmlUrls(block.stemHtml), searchQuery),
    [block.stemHtml, searchQuery]
  );
  const answerHtml = useMemo(
    () => highlightSearchInHtml(rewriteCompiledHtmlUrls(block.answerHtml), searchQuery),
    [block.answerHtml, searchQuery]
  );

  const handleMolClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const molEl = target?.closest?.('[data-molecule-id]');
    if (molEl) {
      const id = molEl.getAttribute('data-molecule-id');
      if (id) onSelectMolecule?.(id);
    }
  };

  return (
    <div
      className={`${
        inGrid ? 'my-0' : 'my-5'
      } rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden transition-colors`}
    >
      <button
        type="button"
        onClick={() => setCaseOpen((o) => !o)}
        className="w-full px-4 sm:px-5 py-3.5 text-right flex items-center justify-between gap-3 hover:bg-[var(--bg-subtle)] transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <HelpCircle className="w-4 h-4 text-[var(--accent)] shrink-0" />
          <span className="text-xs font-semibold text-[var(--text-muted)] shrink-0">
            کیس {toFa(block.caseNumber)}
          </span>
          <span className="text-[var(--border-strong)] shrink-0">·</span>
          <span
            className="font-medium text-sm text-[var(--text-primary)] leading-6 [&>p]:m-0"
            dangerouslySetInnerHTML={{ __html: titleHtml }}
          />
        </div>
        <span className="text-[var(--text-muted)] shrink-0">
          {isCaseOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </span>
      </button>

      {isCaseOpen && (
        <div className="border-t border-[var(--border-subtle)] animate-fade-in">
          <div
            onClick={handleMolClick}
            className="px-4 sm:px-5 py-4 abbas-prose text-[0.95em]"
            dangerouslySetInnerHTML={{ __html: stemHtml }}
          />

          {block.answerHtml && (
            <div className="border-t border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => setAnswerOpen((o) => !o)}
                className="w-full flex items-center justify-between px-4 sm:px-5 py-3 text-xs sm:text-sm font-medium text-[var(--accent-text)] hover:bg-[var(--bg-subtle)] transition-colors"
              >
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4" />
                  {isAnswerOpen ? 'پنهان کردن پاسخ تشریحی' : 'نمایش پاسخ تشریحی و تحلیل مکانیسم'}
                </span>
                {isAnswerOpen ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>

              {isAnswerOpen && (
                <div className="px-4 sm:px-5 py-4 bg-[var(--bg-subtle)] border-t border-[var(--border-subtle)] animate-fade-in">
                  <div
                    onClick={handleMolClick}
                    className="abbas-prose text-[0.94em]"
                    dangerouslySetInnerHTML={{ __html: answerHtml }}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const CALLOUT_CONFIG = {
  'at-a-glance': {
    icon: Sparkles,
    barColor: 'var(--glance-bar)',
    bgColor: 'var(--glance-bg)',
    labelColor: 'var(--text-secondary)',
  },
  'exam-trap': {
    icon: AlertCircle,
    barColor: 'var(--trap-bar)',
    bgColor: 'var(--trap-bg)',
    labelColor: 'var(--trap-bar)',
  },
  'clinical-pearl': {
    icon: Stethoscope,
    barColor: 'var(--pearl-bar)',
    bgColor: 'var(--pearl-bg)',
    labelColor: 'var(--pearl-bar)',
  },
} as const;

interface CalloutCardProps {
  block: CalloutBlock;
  searchQuery: string;
  inGrid?: boolean;
  onSelectMolecule?: (id: string) => void;
}

function CalloutCard({ block, searchQuery, inGrid = false, onSelectMolecule }: CalloutCardProps) {
  const cfg = CALLOUT_CONFIG[block.type];
  const Icon = cfg.icon;
  const isGlance = block.type === 'at-a-glance';

  const titleHtml = useMemo(
    () => highlightSearchInHtml(rewriteCompiledHtmlUrls(block.titleHtml), searchQuery),
    [block.titleHtml, searchQuery]
  );
  const bodyHtml = useMemo(
    () => highlightSearchInHtml(rewriteCompiledHtmlUrls(block.html), searchQuery),
    [block.html, searchQuery]
  );

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const molEl = target?.closest?.('[data-molecule-id]');
    if (molEl) {
      const id = molEl.getAttribute('data-molecule-id');
      if (id) onSelectMolecule?.(id);
    }
  };

  return (
    <aside
      style={{
        borderRight: `2.5px solid ${cfg.barColor}`,
        backgroundColor: cfg.bgColor,
      }}
      className={`${
        inGrid ? 'my-0 h-full' : isGlance ? 'my-4' : 'my-5'
      } ${isGlance ? 'py-3 px-4' : 'py-4 px-5'} rounded-l-lg`}
    >
      <div
        style={{ color: cfg.labelColor }}
        className="flex items-center gap-2 text-xs font-semibold mb-1.5"
      >
        <Icon className="w-3.5 h-3.5 shrink-0" />
        <span className="[&>p]:m-0" dangerouslySetInnerHTML={{ __html: titleHtml }} />
      </div>
      <div
        onClick={handleClick}
        className={`abbas-prose ${
          isGlance
            ? 'text-[0.92em] [&>p]:mb-0 text-[var(--text-secondary)]'
            : 'text-[0.94em] [&>p:last-child]:mb-0 [&>ul:last-child]:mb-0'
        }`}
        dangerouslySetInnerHTML={{ __html: bodyHtml }}
      />
    </aside>
  );
}

type LayoutItem =
  | ChapterBlock
  | { type: 'case-grid'; id: string; items: CaseBlock[] }
  | { type: 'callout-grid'; id: string; items: CalloutBlock[] };

function groupBlocksForWideLayout(blocks: ChapterBlock[]): LayoutItem[] {
  const grouped: LayoutItem[] = [];
  let i = 0;

  while (i < blocks.length) {
    const b = blocks[i];

    if (b.type === 'case') {
      const items: CaseBlock[] = [];
      while (i < blocks.length && blocks[i].type === 'case') {
        items.push(blocks[i] as CaseBlock);
        i += 1;
      }
      if (items.length >= 2) {
        grouped.push({ type: 'case-grid', id: `cg-${items[0].id}`, items });
      } else {
        grouped.push(items[0]);
      }
      continue;
    }

    if (b.type === 'exam-trap' || b.type === 'clinical-pearl') {
      const items: CalloutBlock[] = [];
      while (
        i < blocks.length &&
        (blocks[i].type === 'exam-trap' || blocks[i].type === 'clinical-pearl')
      ) {
        items.push(blocks[i] as CalloutBlock);
        i += 1;
      }
      if (items.length >= 2) {
        grouped.push({ type: 'callout-grid', id: `clg-${items[0].id}`, items });
      } else {
        grouped.push(items[0]);
      }
      continue;
    }

    grouped.push(b);
    i += 1;
  }

  return grouped;
}

const HIGHLIGHT_SWATCHES: { id: HighlightColor; label: string; bg: string; border: string }[] = [
  { id: 'amber', label: 'کهربایی', bg: 'bg-amber-200/70 dark:bg-amber-700/40', border: 'border-amber-500' },
  { id: 'teal', label: 'فیروزه‌ای', bg: 'bg-teal-200/70 dark:bg-teal-700/40', border: 'border-teal-500' },
  { id: 'rose', label: 'مرجانی', bg: 'bg-rose-200/70 dark:bg-rose-700/40', border: 'border-rose-500' },
  { id: 'slate', label: 'کبود', bg: 'bg-slate-200/80 dark:bg-slate-600/40', border: 'border-slate-500' },
];

interface ChapterContentRendererProps {
  blocks: ChapterBlock[];
  chapterCode: string;
  layer: LayerId;
  searchQuery: string;
  forceExpandAll: boolean;
  annotationMode: boolean;
  annotations: AnnotationRecord[];
  onSelectMolecule: (moleculeId: string) => void;
  onSaveAnnotation: (input: {
    blockId: string;
    selectedText?: string;
    note: string;
    color: HighlightColor;
  }) => Promise<void>;
  onDeleteAnnotation: (id: string) => Promise<void>;
}

export default function ChapterContentRenderer({
  blocks,
  searchQuery,
  forceExpandAll,
  annotationMode,
  annotations,
  onSelectMolecule,
  onSaveAnnotation,
  onDeleteAnnotation,
}: ChapterContentRendererProps) {
  const [lightboxImg, setLightboxImg] = useState<{ src: string; alt: string } | null>(null);
  const [editingBlock, setEditingBlock] = useState<{
    blockId: string;
    preview: string;
    existingId?: string;
  } | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [draftColor, setDraftColor] = useState<HighlightColor>('amber');
  const [savingNote, setSavingNote] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);

  const layoutItems = useMemo(() => groupBlocksForWideLayout(blocks), [blocks]);

  const annotationByBlock = useMemo(() => {
    const map = new Map<string, AnnotationRecord>();
    for (const a of annotations) {
      map.set(a.blockId, a);
    }
    return map;
  }, [annotations]);

  // Apply calm highlight styling directly to annotated [data-block-id] elements
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const allBlocks = root.querySelectorAll<HTMLElement>('[data-block-id]');
    allBlocks.forEach((el) => {
      const bid = el.getAttribute('data-block-id') || '';
      const ann = annotationByBlock.get(bid);
      el.classList.remove(
        'user-highlight',
        'user-highlight-amber',
        'user-highlight-teal',
        'user-highlight-rose',
        'user-highlight-slate'
      );
      if (ann) {
        el.setAttribute('data-annotated', 'true');
        el.classList.add('user-highlight', `user-highlight-${ann.color}`);
      } else {
        el.removeAttribute('data-annotated');
      }
    });
  }, [annotationByBlock, layoutItems, searchQuery]);

  const openEditorForBlock = (blockEl: HTMLElement) => {
    const blockId = blockEl.getAttribute('data-block-id');
    if (!blockId) return;
    const existing = annotationByBlock.get(blockId);
    const preview = (blockEl.textContent || '').trim().slice(0, 140);
    setEditingBlock({ blockId, preview, existingId: existing?.id });
    setDraftNote(existing?.note || '');
    setDraftColor(existing?.color || 'amber');
  };

  const handleProseClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    // 1. Auto-linked molecule span click (highest priority)
    const molEl = target.closest?.('[data-molecule-id]');
    if (molEl) {
      const molId = molEl.getAttribute('data-molecule-id');
      if (molId) {
        e.stopPropagation();
        onSelectMolecule(molId);
        return;
      }
    }

    // 2. Book figure zoom lightbox
    if (target.tagName === 'IMG') {
      const src = target.getAttribute('src') || '';
      if (src) {
        setLightboxImg({ src, alt: target.getAttribute('alt') || '' });
        return;
      }
    }

    // 3. Highlight / Note click when annotation mode is active OR block already annotated
    const blockEl = target.closest?.('[data-block-id]') as HTMLElement | null;
    if (blockEl && (annotationMode || blockEl.hasAttribute('data-annotated'))) {
      openEditorForBlock(blockEl);
    }
  };

  const handleProseKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const target = e.target as HTMLElement | null;
    const molEl = target?.closest?.('[data-molecule-id]');
    if (molEl) {
      const molId = molEl.getAttribute('data-molecule-id');
      if (molId) {
        e.preventDefault();
        onSelectMolecule(molId);
      }
    }
  };

  const handleCommitAnnotation = async () => {
    if (!editingBlock) return;
    setSavingNote(true);
    try {
      await onSaveAnnotation({
        blockId: editingBlock.blockId,
        selectedText: editingBlock.preview,
        note: draftNote.trim(),
        color: draftColor,
      });
      setEditingBlock(null);
    } finally {
      setSavingNote(false);
    }
  };

  const handleRemoveAnnotation = async () => {
    if (!editingBlock?.existingId) {
      setEditingBlock(null);
      return;
    }
    await onDeleteAnnotation(editingBlock.existingId);
    setEditingBlock(null);
  };

  return (
    <div
      ref={rootRef}
      className={`space-y-2 w-full ${annotationMode ? 'annotation-mode-active' : ''}`}
    >
      {/* Saved Personal Notes & Highlights Strip (persisted in Dexie IndexedDB) */}
      {annotations.length > 0 && (
        <section
          className="mb-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 p-3.5 space-y-2.5"
          data-testid="saved-annotations-panel"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <StickyNote className="w-3.5 h-3.5 text-[var(--accent)]" />
              هایلایت‌ها و یادداشت‌های شخصی شما ({toFa(annotations.length)})
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {annotations.map((ann) => (
              <div
                key={ann.id}
                data-testid="saved-annotation-item"
                className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 py-2.5 flex items-start justify-between gap-2"
              >
                <button
                  type="button"
                  onClick={() => {
                    const targetEl = rootRef.current?.querySelector<HTMLElement>(
                      `[data-block-id="${ann.blockId}"]`
                    );
                    if (targetEl) {
                      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      openEditorForBlock(targetEl);
                    }
                  }}
                  className="text-right min-w-0 flex-1 space-y-1"
                >
                  {ann.note && (
                    <div className="text-xs font-medium text-[var(--text-primary)] leading-6">
                      {ann.note}
                    </div>
                  )}
                  {ann.selectedText && (
                    <div className="text-[11px] text-[var(--text-muted)] line-clamp-1">
                      «{ann.selectedText}»
                    </div>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void onDeleteAnnotation(ann.id)}
                  className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--bg-subtle)] shrink-0"
                  title="حذف یادداشت"
                  aria-label="حذف یادداشت"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {layoutItems.map((item) => {
        if (item.type === 'markdown') {
          const finalHtml = highlightSearchInHtml(
            rewriteCompiledHtmlUrls(item.html),
            searchQuery
          );
          return (
            <div
              key={item.id}
              onClick={handleProseClick}
              onKeyDown={handleProseKeyDown}
              className="abbas-prose"
              dangerouslySetInnerHTML={{ __html: finalHtml }}
            />
          );
        }

        if (item.type === 'callout-grid') {
          return (
            <div
              key={item.id}
              className="my-6 grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch"
            >
              {item.items.map((sub) => (
                <CalloutCard
                  key={sub.id}
                  block={sub}
                  searchQuery={searchQuery}
                  inGrid
                  onSelectMolecule={onSelectMolecule}
                />
              ))}
            </div>
          );
        }

        if (
          item.type === 'at-a-glance' ||
          item.type === 'exam-trap' ||
          item.type === 'clinical-pearl'
        ) {
          return (
            <CalloutCard
              key={item.id}
              block={item}
              searchQuery={searchQuery}
              onSelectMolecule={onSelectMolecule}
            />
          );
        }

        if (item.type === 'case-grid') {
          return (
            <div
              key={item.id}
              className="my-6 grid grid-cols-1 xl:grid-cols-2 gap-4 items-start"
            >
              {item.items.map((sub) => (
                <CaseAccordion
                  key={sub.id}
                  block={sub}
                  searchQuery={searchQuery}
                  forceExpandAll={forceExpandAll}
                  inGrid
                  onSelectMolecule={onSelectMolecule}
                />
              ))}
            </div>
          );
        }

        if (item.type === 'case') {
          return (
            <CaseAccordion
              key={item.id}
              block={item}
              searchQuery={searchQuery}
              forceExpandAll={forceExpandAll}
              onSelectMolecule={onSelectMolecule}
            />
          );
        }

        if (item.type === 'diagram') {
          return (
            <InteractiveSvgDiagram
              key={item.id}
              src={item.src}
              title={item.title}
              captionHtml={item.captionHtml}
              initialNodeIds={item.nodeIds}
              onSelectMolecule={onSelectMolecule}
            />
          );
        }

        return null;
      })}

      {/* Highlight & Personal Note Modal */}
      {editingBlock && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px] animate-fade-in"
          onClick={() => setEditingBlock(null)}
          role="dialog"
          aria-modal="true"
          data-testid="annotation-editor-modal"
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border-subtle)]">
              <span className="inline-flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                <Highlighter className="w-4 h-4 text-[var(--accent)]" />
                هایلایت و یادداشت شخصی
              </span>
              <button
                type="button"
                onClick={() => setEditingBlock(null)}
                className="p-1 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {editingBlock.preview && (
                <div className="text-xs text-[var(--text-secondary)] bg-[var(--bg-subtle)] rounded-lg px-3 py-2 leading-6 line-clamp-2">
                  «{editingBlock.preview}»
                </div>
              )}

              <div>
                <div className="text-xs font-medium text-[var(--text-muted)] mb-2">
                  رنگ هایلایت:
                </div>
                <div className="flex items-center gap-2">
                  {HIGHLIGHT_SWATCHES.map((sw) => (
                    <button
                      key={sw.id}
                      type="button"
                      onClick={() => setDraftColor(sw.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs border transition-all ${sw.bg} ${
                        draftColor === sw.id
                          ? `${sw.border} font-semibold text-[var(--text-primary)] ring-1 ring-[var(--accent)]`
                          : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {sw.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-muted)] mb-1.5">
                  یادداشت شخصی شما (ذخیره در IndexedDB):
                </label>
                <textarea
                  rows={3}
                  value={draftNote}
                  onChange={(e) => setDraftNote(e.target.value)}
                  placeholder="نکته امتحانی، رمز به خاطر سپردن یا مقایسه کلیدی..."
                  className="w-full rounded-xl bg-[var(--bg-page)] border border-[var(--border-subtle)] px-3 py-2.5 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                  data-testid="annotation-note-input"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                {editingBlock.existingId ? (
                  <button
                    type="button"
                    onClick={() => void handleRemoveAnnotation()}
                    className="inline-flex items-center gap-1 text-xs text-[var(--danger)] hover:underline"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> حذف هایلایت
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingBlock(null)}
                    className="px-3.5 py-2 rounded-lg text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                  >
                    انصراف
                  </button>
                  <button
                    type="button"
                    disabled={savingNote}
                    onClick={() => void handleCommitAnnotation()}
                    data-testid="annotation-save-btn"
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)] hover:opacity-90 disabled:opacity-50"
                  >
                    {savingNote ? 'در حال ذخیره...' : 'ذخیره هایلایت'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Clean Minimal Lightbox */}
      {lightboxImg && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setLightboxImg(null)}
        >
          <div
            className="relative max-w-6xl w-full bg-[var(--bg-surface)] rounded-2xl p-5 border border-[var(--border-subtle)]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxImg(null)}
              className="absolute top-3.5 left-3.5 p-2 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
              aria-label="بستن"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={lightboxImg.src}
              alt={lightboxImg.alt}
              className="max-h-[80vh] mx-auto object-contain rounded-lg bg-white p-2"
            />
            {lightboxImg.alt && (
              <p className="mt-3 text-xs sm:text-sm text-[var(--text-secondary)] text-center leading-7">
                {lightboxImg.alt}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
