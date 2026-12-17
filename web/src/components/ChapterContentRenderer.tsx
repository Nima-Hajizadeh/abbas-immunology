import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Navigation,
  Pencil,
} from 'lucide-react';
import type {
  AnnotationRecord,
  BookmarkRecord,
  CalloutBlock,
  CaseBlock,
  ChapterBlock,
  HighlightColor,
  LayerId,
} from '../types';
import { highlightSearchInHtml, toFa } from '../utils/bidi';
import { rewriteCompiledHtmlUrls } from '../utils/url';
import { useScrollLock } from '../hooks/useScrollLock';
import InteractiveSvgDiagram from './InteractiveSvgDiagram';

export interface ExpandAllCommand {
  open: boolean;
  version: number;
}

interface CaseAccordionProps {
  block: CaseBlock;
  searchQuery: string;
  expandAllCommand: ExpandAllCommand;
  inGrid?: boolean;
  onSelectMolecule?: (id: string) => void;
}

function CaseAccordion({
  block,
  searchQuery,
  expandAllCommand,
  inGrid = false,
  onSelectMolecule,
}: CaseAccordionProps) {
  const [caseOpen, setCaseOpen] = useState(expandAllCommand.open);
  const [answerOpen, setAnswerOpen] = useState(expandAllCommand.open);

  // Sync only when header "باز کردن / بستن همه کیس‌ها" is explicitly triggered,
  // so individual case & answer buttons ALWAYS toggle independently afterwards!
  useEffect(() => {
    if (expandAllCommand.version === 0) return;
    setCaseOpen(expandAllCommand.open);
    setAnswerOpen(expandAllCommand.open);
  }, [expandAllCommand.open, expandAllCommand.version]);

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
      data-testid={`case-card-${block.id}`}
    >
      <button
        type="button"
        aria-expanded={caseOpen}
        onClick={() => setCaseOpen((o) => !o)}
        data-testid={`case-toggle-${block.id}`}
        style={{ touchAction: 'manipulation' }}
        className="w-full px-4 sm:px-5 py-3.5 text-right flex items-center justify-between gap-3 hover:bg-[var(--bg-subtle)] transition-colors select-none cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0 pointer-events-none">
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
        <span className="text-[var(--text-muted)] shrink-0 pointer-events-none">
          {caseOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </span>
      </button>

      {caseOpen && (
        <div
          className="border-t border-[var(--border-subtle)] animate-fade-in"
          data-testid={`case-body-${block.id}`}
        >
          <div
            onClick={handleMolClick}
            className="px-4 sm:px-5 py-4 abbas-prose text-[0.95em]"
            dangerouslySetInnerHTML={{ __html: stemHtml }}
          />

          {block.answerHtml && (
            <div className="border-t border-[var(--border-subtle)]">
              <button
                type="button"
                aria-expanded={answerOpen}
                onClick={() => setAnswerOpen((o) => !o)}
                data-testid={`case-answer-toggle-${block.id}`}
                style={{ touchAction: 'manipulation' }}
                className="w-full flex items-center justify-between px-4 sm:px-5 py-3 text-xs sm:text-sm font-medium text-[var(--accent-text)] hover:bg-[var(--bg-subtle)] transition-colors select-none cursor-pointer"
              >
                <span className="flex items-center gap-2 pointer-events-none">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {answerOpen ? 'پنهان کردن پاسخ تشریحی' : 'نمایش پاسخ تشریحی و تحلیل مکانیسم'}
                </span>
                <span className="pointer-events-none shrink-0">
                  {answerOpen ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </span>
              </button>

              {answerOpen && (
                <div
                  className="px-4 sm:px-5 py-4 bg-[var(--bg-subtle)] border-t border-[var(--border-subtle)] animate-fade-in"
                  data-testid={`case-answer-body-${block.id}`}
                >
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

const HIGHLIGHT_SWATCHES: {
  id: HighlightColor;
  label: string;
  dot: string;
  bg: string;
  border: string;
}[] = [
  {
    id: 'amber',
    label: 'کهربایی',
    dot: 'bg-[#D9A441]',
    bg: 'bg-amber-200/70 dark:bg-amber-700/35',
    border: 'border-amber-500',
  },
  {
    id: 'teal',
    label: 'فیروزه‌ای',
    dot: 'bg-[#3B9B91]',
    bg: 'bg-teal-200/70 dark:bg-teal-700/35',
    border: 'border-teal-500',
  },
  {
    id: 'rose',
    label: 'مرجانی',
    dot: 'bg-[#CF6666]',
    bg: 'bg-rose-200/70 dark:bg-rose-700/35',
    border: 'border-rose-500',
  },
  {
    id: 'slate',
    label: 'کبود',
    dot: 'bg-[#5A80A8]',
    bg: 'bg-slate-200/80 dark:bg-slate-600/40',
    border: 'border-slate-500',
  },
];

/**
 * Safely unwrap previously applied inline <mark data-annotation-id> tags inside a root container.
 */
function clearInlineMarks(root: HTMLElement): void {
  const marks = root.querySelectorAll<HTMLElement>('mark[data-annotation-id]');
  marks.forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    while (mark.firstChild) {
      parent.insertBefore(mark.firstChild, mark);
    }
    parent.removeChild(mark);
    parent.normalize();
  });
}

/**
 * Apply an inline <mark> around the first occurrence of `quoteText` inside `blockEl`,
 * handling spans cleanly when the match lies within a text node, and falling back to
 * highlighting the block if the quote crosses nested elements.
 */
function applyInlineMarkInBlock(
  blockEl: HTMLElement,
  quoteText: string,
  ann: AnnotationRecord
): boolean {
  const needle = quoteText.trim();
  if (needle.length < 2) return false;

  const walker = document.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_SKIP;
      const p = node.parentElement;
      if (!p || p.closest('mark[data-annotation-id]') || p.closest('button')) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const textNodes: Text[] = [];
  let cur: Node | null;
  while ((cur = walker.nextNode())) {
    textNodes.push(cur as Text);
  }

  // Try exact match inside a single text node first
  for (const tn of textNodes) {
    const val = tn.nodeValue || '';
    const idx = val.indexOf(needle);
    if (idx !== -1) {
      const range = document.createRange();
      range.setStart(tn, idx);
      range.setEnd(tn, idx + needle.length);
      const mark = document.createElement('mark');
      mark.className = `inline-user-hl inline-user-hl-${ann.color}`;
      mark.setAttribute('data-annotation-id', ann.id);
      if (ann.note) mark.setAttribute('title', ann.note);
      try {
        range.surroundContents(mark);
        return true;
      } catch {
        return false;
      }
    }
  }

  // Try normalized whitespace cross-node single-block match on shorter prefix
  const combined = textNodes.map((n) => n.nodeValue || '').join('');
  const matchIdx = combined.indexOf(needle);
  if (matchIdx === -1) return false;

  let offset = 0;
  let startNode: Text | null = null;
  let startOff = 0;
  let endNode: Text | null = null;
  let endOff = 0;
  const endTarget = matchIdx + needle.length;

  for (const tn of textNodes) {
    const len = (tn.nodeValue || '').length;
    if (!startNode && matchIdx < offset + len) {
      startNode = tn;
      startOff = matchIdx - offset;
    }
    if (startNode && endTarget <= offset + len) {
      endNode = tn;
      endOff = endTarget - offset;
      break;
    }
    offset += len;
  }

  if (startNode && endNode && startNode === endNode) {
    const range = document.createRange();
    range.setStart(startNode, startOff);
    range.setEnd(endNode, endOff);
    const mark = document.createElement('mark');
    mark.className = `inline-user-hl inline-user-hl-${ann.color}`;
    mark.setAttribute('data-annotation-id', ann.id);
    if (ann.note) mark.setAttribute('title', ann.note);
    try {
      range.surroundContents(mark);
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

interface FloatingSelectionBar {
  blockId: string;
  quoteText: string;
  top: number;
  left: number;
}

interface ChapterContentRendererProps {
  blocks: ChapterBlock[];
  chapterCode: string;
  layer: LayerId;
  searchQuery: string;
  expandAllCommand: ExpandAllCommand;
  annotationMode: boolean;
  annotations: AnnotationRecord[];
  bookmarks: BookmarkRecord[];
  annotationsDrawerOpen: boolean;
  onCloseAnnotationsDrawer: () => void;
  onSelectMolecule: (moleculeId: string) => void;
  onToggleBookmarkHeading: (headingId: string, headingTitle: string) => void;
  onSaveAnnotation: (input: {
    id?: string;
    blockId: string;
    selectedText?: string;
    quoteText?: string;
    note: string;
    color: HighlightColor;
  }) => Promise<void>;
  onDeleteAnnotation: (id: string) => Promise<void>;
}

export default function ChapterContentRenderer({
  blocks,
  searchQuery,
  expandAllCommand,
  annotationMode,
  annotations,
  bookmarks,
  annotationsDrawerOpen,
  onCloseAnnotationsDrawer,
  onSelectMolecule,
  onToggleBookmarkHeading,
  onSaveAnnotation,
  onDeleteAnnotation,
}: ChapterContentRendererProps) {
  const [lightboxImg, setLightboxImg] = useState<{ src: string; alt: string } | null>(null);
  const [editingBlock, setEditingBlock] = useState<{
    blockId: string;
    preview: string;
    quoteText?: string;
    existingId?: string;
  } | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [draftColor, setDraftColor] = useState<HighlightColor>('amber');
  const [savingNote, setSavingNote] = useState(false);
  const [drawerColorFilter, setDrawerColorFilter] = useState<'all' | HighlightColor>('all');
  const [selectionBar, setSelectionBar] = useState<FloatingSelectionBar | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);

  useScrollLock(Boolean(editingBlock || lightboxImg || annotationsDrawerOpen));

  const layoutItems = useMemo(() => groupBlocksForWideLayout(blocks), [blocks]);

  const bookmarkedHeadingSet = useMemo(
    () => new Set(bookmarks.map((b) => b.headingId)),
    [bookmarks]
  );

  const annotationById = useMemo(() => {
    const map = new Map<string, AnnotationRecord>();
    for (const a of annotations) {
      map.set(a.id, a);
    }
    return map;
  }, [annotations]);

  const annotationsByBlock = useMemo(() => {
    const map = new Map<string, AnnotationRecord[]>();
    for (const a of annotations) {
      const arr = map.get(a.blockId) || [];
      arr.push(a);
      map.set(a.blockId, arr);
    }
    return map;
  }, [annotations]);

  // Apply block & inline highlights + bookmark indicators on compiled HTML elements
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    clearInlineMarks(root);

    const allBlocks = root.querySelectorAll<HTMLElement>('[data-block-id]');
    allBlocks.forEach((el) => {
      const bid = el.getAttribute('data-block-id') || '';
      const list = annotationsByBlock.get(bid) || [];
      el.classList.remove(
        'user-highlight',
        'user-highlight-amber',
        'user-highlight-teal',
        'user-highlight-rose',
        'user-highlight-slate'
      );
      if (list.length === 0) {
        el.removeAttribute('data-annotated');
        return;
      }

      el.setAttribute('data-annotated', 'true');
      let blockLevelAnn: AnnotationRecord | null = null;
      for (const ann of list) {
        if (ann.quoteText) {
          const appliedInline = applyInlineMarkInBlock(el, ann.quoteText, ann);
          if (!appliedInline && !blockLevelAnn) {
            blockLevelAnn = ann;
          }
        } else {
          blockLevelAnn = ann;
        }
      }
      if (blockLevelAnn) {
        el.classList.add('user-highlight', `user-highlight-${blockLevelAnn.color}`);
      }
    });

    // Apply bookmarked visual ribbon & aria-pressed state to h2/h3 headings
    const bmBtns = root.querySelectorAll<HTMLButtonElement>('[data-bookmark-heading]');
    bmBtns.forEach((btn) => {
      const hid = btn.getAttribute('data-bookmark-heading') || '';
      const isBm = bookmarkedHeadingSet.has(hid);
      btn.setAttribute('aria-pressed', isBm ? 'true' : 'false');
      btn.setAttribute('title', isBm ? 'حذف بوکمارک این بخش' : 'بوکمارک این بخش');
      const heading = btn.closest('h2, h3');
      if (heading) {
        heading.classList.toggle('heading-bookmarked', isBm);
      }
    });
  }, [annotationsByBlock, bookmarkedHeadingSet, layoutItems, searchQuery]);

  // Escape key closes lightbox / editor / drawer / selection bar
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (lightboxImg) setLightboxImg(null);
      else if (editingBlock) setEditingBlock(null);
      else if (annotationsDrawerOpen) onCloseAnnotationsDrawer();
      else if (selectionBar) setSelectionBar(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxImg, editingBlock, annotationsDrawerOpen, selectionBar, onCloseAnnotationsDrawer]);

  // Floating text-selection highlight toolbar (Desktop + Mobile)
  const evaluateSelection = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      setSelectionBar(null);
      return;
    }
    const text = sel.toString().replace(/\s+/g, ' ').trim();
    if (text.length < 2 || text.length > 420) {
      setSelectionBar(null);
      return;
    }
    const range = sel.getRangeAt(0);
    const commonEl =
      range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
        ? (range.commonAncestorContainer as HTMLElement)
        : range.commonAncestorContainer.parentElement;

    if (!commonEl || !root.contains(commonEl)) {
      setSelectionBar(null);
      return;
    }

    // Never show selection bar over buttons, headings, SVG diagrams, or case toggles
    if (commonEl.closest('button, svg, .interactive-svg-stage')) {
      setSelectionBar(null);
      return;
    }

    const startEl =
      range.startContainer.nodeType === Node.ELEMENT_NODE
        ? (range.startContainer as HTMLElement)
        : range.startContainer.parentElement;
    const blockEl = (startEl?.closest?.('[data-block-id]') ||
      commonEl.closest?.('[data-block-id]')) as HTMLElement | null;
    const blockId = blockEl?.getAttribute('data-block-id');
    if (!blockId) {
      setSelectionBar(null);
      return;
    }

    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      setSelectionBar(null);
      return;
    }

    const barWidth = 264;
    const half = barWidth / 2;
    const rawCenterX = rect.left + rect.width / 2;
    const clampedLeft = Math.max(half + 12, Math.min(window.innerWidth - half - 12, rawCenterX));
    const preferTop = rect.top - 52;
    const clampedTop = preferTop < 64 ? Math.min(window.innerHeight - 80, rect.bottom + 10) : preferTop;

    setSelectionBar({
      blockId,
      quoteText: text,
      top: Math.round(clampedTop),
      left: Math.round(clampedLeft),
    });
  }, []);

  useEffect(() => {
    let selTimer: number | undefined;
    const onSelectionTrigger = () => {
      if (selTimer !== undefined) window.clearTimeout(selTimer);
      selTimer = window.setTimeout(evaluateSelection, 80);
    };
    document.addEventListener('mouseup', onSelectionTrigger);
    document.addEventListener('touchend', onSelectionTrigger);
    document.addEventListener('selectionchange', onSelectionTrigger);
    return () => {
      document.removeEventListener('mouseup', onSelectionTrigger);
      document.removeEventListener('touchend', onSelectionTrigger);
      document.removeEventListener('selectionchange', onSelectionTrigger);
      if (selTimer !== undefined) window.clearTimeout(selTimer);
    };
  }, [evaluateSelection]);

  const openEditorForAnnotation = (ann: AnnotationRecord) => {
    setEditingBlock({
      blockId: ann.blockId,
      preview: ann.quoteText || ann.selectedText || '',
      quoteText: ann.quoteText,
      existingId: ann.id,
    });
    setDraftNote(ann.note || '');
    setDraftColor(ann.color || 'amber');
  };

  const openEditorForBlock = (blockEl: HTMLElement) => {
    const blockId = blockEl.getAttribute('data-block-id');
    if (!blockId) return;
    const list = annotationsByBlock.get(blockId) || [];
    const existing = list.find((a) => !a.quoteText) || list[0];
    const preview = (blockEl.textContent || '').trim().slice(0, 140);
    setEditingBlock({
      blockId,
      preview: existing?.quoteText || preview,
      quoteText: existing?.quoteText,
      existingId: existing?.id,
    });
    setDraftNote(existing?.note || '');
    setDraftColor(existing?.color || 'amber');
  };

  const handleQuickHighlightSelection = async (color: HighlightColor) => {
    if (!selectionBar) return;
    const { blockId, quoteText } = selectionBar;
    setSelectionBar(null);
    window.getSelection()?.removeAllRanges();
    await onSaveAnnotation({
      blockId,
      selectedText: quoteText,
      quoteText,
      note: '',
      color,
    });
  };

  const handleOpenNoteForSelection = () => {
    if (!selectionBar) return;
    const { blockId, quoteText } = selectionBar;
    setSelectionBar(null);
    window.getSelection()?.removeAllRanges();
    setEditingBlock({
      blockId,
      preview: quoteText,
      quoteText,
    });
    setDraftNote('');
    setDraftColor('amber');
  };

  const jumpToAnnotationInProse = (ann: AnnotationRecord) => {
    onCloseAnnotationsDrawer();
    window.setTimeout(() => {
      const root = rootRef.current;
      if (!root) return;
      const targetEl =
        root.querySelector<HTMLElement>(`mark[data-annotation-id="${CSS.escape(ann.id)}"]`) ||
        root.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(ann.blockId)}"]`);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        targetEl.classList.remove('jump-pulse-highlight');
        void targetEl.offsetWidth;
        targetEl.classList.add('jump-pulse-highlight');
        window.setTimeout(() => targetEl.classList.remove('jump-pulse-highlight'), 1200);
      }
    }, 60);
  };

  const handleProseClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    // 0. Heading inline bookmark toggle button
    const bmBtn = target.closest?.('[data-bookmark-heading]') as HTMLElement | null;
    if (bmBtn) {
      e.preventDefault();
      e.stopPropagation();
      const hid = bmBtn.getAttribute('data-bookmark-heading');
      const hTitle = bmBtn.getAttribute('data-bookmark-title') || '';
      if (hid) onToggleBookmarkHeading(hid, hTitle);
      return;
    }

    // 1. Auto-linked molecule span click (highest priority in prose)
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

    // 3. Inline highlight mark click -> open editor / quick remove
    const markEl = target.closest?.('mark[data-annotation-id]') as HTMLElement | null;
    if (markEl) {
      const annId = markEl.getAttribute('data-annotation-id') || '';
      const ann = annotationById.get(annId);
      if (ann) {
        e.stopPropagation();
        openEditorForAnnotation(ann);
        return;
      }
    }

    // 4. Ignore block click if user is actively selecting text
    const selStr = window.getSelection()?.toString().trim() || '';
    if (selStr.length >= 2) return;

    // 5. Block-level highlight / note click when annotation mode is active OR block annotated
    const blockEl = target.closest?.('[data-block-id]') as HTMLElement | null;
    if (blockEl && (annotationMode || blockEl.classList.contains('user-highlight'))) {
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
        id: editingBlock.existingId,
        blockId: editingBlock.blockId,
        selectedText: editingBlock.preview,
        quoteText: editingBlock.quoteText,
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

  const filteredDrawerAnnotations = useMemo(() => {
    if (drawerColorFilter === 'all') return annotations;
    return annotations.filter((a) => a.color === drawerColorFilter);
  }, [annotations, drawerColorFilter]);

  const swatchBarColor = (c: HighlightColor): string => {
    if (c === 'teal') return 'var(--pearl-bar)';
    if (c === 'rose') return 'var(--danger)';
    if (c === 'slate') return 'var(--accent)';
    return 'var(--trap-bar)';
  };

  return (
    <div
      ref={rootRef}
      className={`space-y-2 w-full ${annotationMode ? 'annotation-mode-active' : ''}`}
    >
      {/* Compact Saved Highlights Strip (stays tidy even with many annotations) */}
      {annotations.length > 0 && (
        <section
          className="mb-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 p-3.5 space-y-2.5"
          data-testid="saved-annotations-panel"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <StickyNote className="w-3.5 h-3.5 text-[var(--accent)]" />
              هایلایت‌ها و یادداشت‌های این فصل ({toFa(annotations.length)})
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {annotations.slice(0, 4).map((ann) => (
              <div
                key={ann.id}
                data-testid="saved-annotation-item"
                style={{ borderRight: `3px solid ${swatchBarColor(ann.color)}` }}
                className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 py-2 flex items-start justify-between gap-2"
              >
                <button
                  type="button"
                  onClick={() => jumpToAnnotationInProse(ann)}
                  className="text-right min-w-0 flex-1 space-y-1"
                  title="پرش مستقیم به محل هایلایت در متن"
                >
                  {ann.note && (
                    <div className="text-xs font-medium text-[var(--text-primary)] leading-6">
                      {ann.note}
                    </div>
                  )}
                  {(ann.quoteText || ann.selectedText) && (
                    <div className="text-[11px] text-[var(--text-muted)] line-clamp-1">
                      «{ann.quoteText || ann.selectedText}»
                    </div>
                  )}
                </button>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditorForAnnotation(ann)}
                    className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-subtle)]"
                    title="ویرایش"
                    aria-label="ویرایش یادداشت"
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteAnnotation(ann.id)}
                    className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--bg-subtle)]"
                    title="حذف یادداشت"
                    aria-label="حذف یادداشت"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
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
                  expandAllCommand={expandAllCommand}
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
              expandAllCommand={expandAllCommand}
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

      {/* Floating Text-Selection Highlight Toolbar (Desktop & Mobile) */}
      {selectionBar && (
        <div
          className="fixed z-40 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl animate-fade-in"
          style={{ top: `${selectionBar.top}px`, left: `${selectionBar.left}px` }}
          onMouseDown={(e) => e.preventDefault()}
          data-testid="selection-highlight-toolbar"
        >
          {HIGHLIGHT_SWATCHES.map((sw) => (
            <button
              key={sw.id}
              type="button"
              onClick={() => void handleQuickHighlightSelection(sw.id)}
              data-testid={`quick-hl-${sw.id}`}
              className="w-6 h-6 rounded-full flex items-center justify-center hover:scale-110 transition-transform border border-[var(--border-subtle)]"
              title={`هایلایت ${sw.label}`}
              aria-label={`هایلایت ${sw.label}`}
            >
              <span className={`w-4 h-4 rounded-full ${sw.dot}`} />
            </button>
          ))}
          <span className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" />
          <button
            type="button"
            onClick={handleOpenNoteForSelection}
            data-testid="selection-add-note-btn"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            <StickyNote className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>یادداشت</span>
          </button>
          <button
            type="button"
            onClick={() => setSelectionBar(null)}
            className="p-1 rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
            aria-label="بستن"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Organized Highlights & Notes Slide-Over Drawer / Mobile Sheet */}
      {annotationsDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end sm:justify-start bg-black/50 backdrop-blur-[2px] animate-fade-in"
          style={{ touchAction: 'none', overscrollBehavior: 'none' }}
          onClick={onCloseAnnotationsDrawer}
          role="dialog"
          aria-modal="true"
          data-testid="annotations-drawer"
        >
          <div
            className="w-full sm:w-[400px] max-w-full h-full bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--border-subtle)] shrink-0">
              <div className="flex items-center gap-2">
                <Highlighter className="w-4 h-4 text-[var(--accent)]" />
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  هایلایت‌ها و یادداشت‌های فصل ({toFa(annotations.length)})
                </h3>
              </div>
              <button
                type="button"
                onClick={onCloseAnnotationsDrawer}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                aria-label="بستن"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Color Filter Tabs */}
            <div className="flex items-center gap-1.5 px-5 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 overflow-x-auto shrink-0">
              <button
                type="button"
                onClick={() => setDrawerColorFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                  drawerColorFilter === 'all'
                    ? 'bg-[var(--text-primary)] text-[var(--bg-page)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                همه ({toFa(annotations.length)})
              </button>
              {HIGHLIGHT_SWATCHES.map((sw) => {
                const cnt = annotations.filter((a) => a.color === sw.id).length;
                return (
                  <button
                    key={sw.id}
                    type="button"
                    onClick={() => setDrawerColorFilter(sw.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                      drawerColorFilter === sw.id
                        ? 'bg-[var(--text-primary)] text-[var(--bg-page)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${sw.dot}`} />
                    {sw.label} ({toFa(cnt)})
                  </button>
                );
              })}
            </div>

            {/* Drawer Body */}
            <div
              className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3"
              style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
            >
              {filteredDrawerAnnotations.length === 0 ? (
                <div className="py-12 px-4 text-center space-y-2 text-xs text-[var(--text-muted)]">
                  <Highlighter className="w-6 h-6 mx-auto opacity-40" />
                  <p>هنوز هایلایت یا یادداشتی ثبت نشده است.</p>
                  <p className="leading-6">
                    کافی است هر عبارتی را داخل متن جزوه انتخاب (Select) کنید تا نوار رنگ‌های هایلایت ظاهر شود.
                  </p>
                </div>
              ) : (
                filteredDrawerAnnotations.map((ann) => (
                  <div
                    key={ann.id}
                    style={{ borderRight: `3px solid ${swatchBarColor(ann.color)}` }}
                    className="rounded-xl bg-[var(--bg-page)] border border-[var(--border-subtle)] p-3.5 space-y-2.5"
                    data-testid="drawer-annotation-item"
                  >
                    {(ann.quoteText || ann.selectedText) && (
                      <p className="text-xs text-[var(--text-secondary)] leading-6">
                        «{ann.quoteText || ann.selectedText}»
                      </p>
                    )}
                    {ann.note && (
                      <div className="text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-subtle)] rounded-lg px-3 py-2 leading-6">
                        {ann.note}
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-subtle)]">
                      <button
                        type="button"
                        onClick={() => jumpToAnnotationInProse(ann)}
                        data-testid={`jump-annotation-${ann.id}`}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent-text)] hover:underline"
                      >
                        <Navigation className="w-3 h-3" />
                        پرش به متن
                      </button>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onCloseAnnotationsDrawer();
                            openEditorForAnnotation(ann);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          <Pencil className="w-3 h-3" /> ویرایش
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteAnnotation(ann.id)}
                          className="inline-flex items-center gap-1 text-[11px] text-[var(--danger)] hover:underline"
                        >
                          <Trash2 className="w-3 h-3" /> حذف
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Highlight & Personal Note Modal */}
      {editingBlock && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px] animate-fade-in"
          style={{ touchAction: 'none', overscrollBehavior: 'none' }}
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
                <div className="text-xs text-[var(--text-secondary)] bg-[var(--bg-subtle)] rounded-lg px-3 py-2 leading-6 line-clamp-3">
                  «{editingBlock.preview}»
                </div>
              )}

              <div>
                <div className="text-xs font-medium text-[var(--text-muted)] mb-2">
                  رنگ هایلایت:
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {HIGHLIGHT_SWATCHES.map((sw) => (
                    <button
                      key={sw.id}
                      type="button"
                      onClick={() => setDraftColor(sw.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border transition-all ${sw.bg} ${
                        draftColor === sw.id
                          ? `${sw.border} font-semibold text-[var(--text-primary)] ring-1 ring-[var(--accent)]`
                          : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <span className={`w-2.5 h-2.5 rounded-full ${sw.dot}`} />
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
          style={{ touchAction: 'none', overscrollBehavior: 'none' }}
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
              className="max-h-[80vh] mx-auto object-contain rounded-lg p-2"
              style={{ backgroundColor: 'var(--media-canvas)' }}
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
