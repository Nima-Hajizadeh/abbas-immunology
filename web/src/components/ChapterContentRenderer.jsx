import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Stethoscope,
  Sparkles,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  CheckCircle2,
  X,
} from 'lucide-react';
import { parseChapterMarkdown, renderMarkdownHtml } from '../utils/markdownParser';
import { toFa } from '../utils/storage';
import InteractiveSvgDiagram from './InteractiveSvgDiagram';
import MermaidDiagram from './MermaidDiagram';

/**
 * Fully collapsible minimal clinical case accordion:
 * Closed by default (shows only case number + title) so long study pages stay calm and airy.
 * Clicking expands the clinical stem; inside, a second quiet toggle reveals the full answer.
 */
function CaseAccordion({ block, searchQuery, forceExpandAll }) {
  const [caseOpen, setCaseOpen] = useState(false);
  const [answerOpen, setAnswerOpen] = useState(false);

  const isCaseOpen = forceExpandAll || caseOpen;
  const isAnswerOpen = forceExpandAll || answerOpen;

  const titleHtml = useMemo(
    () => renderMarkdownHtml(block.title, searchQuery),
    [block.title, searchQuery]
  );
  const stemHtml = useMemo(
    () => renderMarkdownHtml(block.stem, searchQuery),
    [block.stem, searchQuery]
  );
  const answerHtml = useMemo(
    () => renderMarkdownHtml(block.answer, searchQuery),
    [block.answer, searchQuery]
  );

  return (
    <div className="my-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden transition-colors">
      {/* Collapsed Header Row */}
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

      {/* Expandable Case Stem + Answer */}
      {isCaseOpen && (
        <div className="border-t border-[var(--border-subtle)] animate-fade-in">
          <div
            className="px-4 sm:px-5 py-4 abbas-prose text-[0.95em]"
            dangerouslySetInnerHTML={{ __html: stemHtml }}
          />

          {block.answer && (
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
                {isAnswerOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>

              {isAnswerOpen && (
                <div className="px-4 sm:px-5 py-4 bg-[var(--bg-subtle)] border-t border-[var(--border-subtle)] animate-fade-in">
                  <div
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
    defaultTitle: 'در یک نگاه',
    icon: Sparkles,
    barColor: 'var(--glance-bar)',
    bgColor: 'var(--glance-bg)',
    labelColor: 'var(--text-secondary)',
  },
  'exam-trap': {
    defaultTitle: 'تله امتحانی و تمایز کلیدی',
    icon: AlertCircle,
    barColor: 'var(--trap-bar)',
    bgColor: 'var(--trap-bg)',
    labelColor: 'var(--trap-bar)',
  },
  'clinical-pearl': {
    defaultTitle: 'نکته بالینی (Clinical Pearl)',
    icon: Stethoscope,
    barColor: 'var(--pearl-bar)',
    bgColor: 'var(--pearl-bg)',
    labelColor: 'var(--pearl-bar)',
  },
};

export default function ChapterContentRenderer({
  markdown,
  searchQuery,
  theme,
  forceExpandAll,
  onSelectMolecule,
}) {
  const [lightboxImg, setLightboxImg] = useState(null);

  // Pre-parse blocks and assign stable sequential heading IDs matching extractHeadings()
  const renderedBlocks = useMemo(() => {
    const blocks = parseChapterMarkdown(markdown);
    const headingCounterRef = { current: 0 };

    return blocks.map((block) => {
      if (block.type === 'markdown') {
        return {
          ...block,
          html: renderMarkdownHtml(block.content, searchQuery, headingCounterRef),
        };
      }
      if (
        block.type === 'at-a-glance' ||
        block.type === 'exam-trap' ||
        block.type === 'clinical-pearl'
      ) {
        return {
          ...block,
          titleHtml: renderMarkdownHtml(block.title || CALLOUT_CONFIG[block.type].defaultTitle, searchQuery),
          html: renderMarkdownHtml(block.content, searchQuery),
        };
      }
      return block;
    });
  }, [markdown, searchQuery]);

  const handleProseClick = (e) => {
    if (e.target.tagName === 'IMG') {
      setLightboxImg({
        src: e.target.getAttribute('src'),
        alt: e.target.getAttribute('alt') || '',
      });
    }
  };

  return (
    <div className="space-y-2">
      {renderedBlocks.map((block, idx) => {
        if (block.type === 'markdown') {
          return (
            <div
              key={idx}
              onClick={handleProseClick}
              className="abbas-prose"
              dangerouslySetInnerHTML={{ __html: block.html }}
            />
          );
        }

        if (
          block.type === 'at-a-glance' ||
          block.type === 'exam-trap' ||
          block.type === 'clinical-pearl'
        ) {
          const cfg = CALLOUT_CONFIG[block.type];
          const Icon = cfg.icon;
          const isGlance = block.type === 'at-a-glance';

          return (
            <aside
              key={idx}
              style={{
                borderRight: `2.5px solid ${cfg.barColor}`,
                backgroundColor: cfg.bgColor,
              }}
              className={`${isGlance ? 'my-4 py-3 px-4' : 'my-6 py-4 px-5'} rounded-l-lg`}
            >
              <div
                style={{ color: cfg.labelColor }}
                className="flex items-center gap-2 text-xs font-semibold mb-1.5"
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span
                  className="[&>p]:m-0"
                  dangerouslySetInnerHTML={{ __html: block.titleHtml }}
                />
              </div>
              <div
                className={`abbas-prose ${isGlance ? 'text-[0.92em] [&>p]:mb-0 text-[var(--text-secondary)]' : 'text-[0.94em] [&>p:last-child]:mb-0 [&>ul:last-child]:mb-0'}`}
                dangerouslySetInnerHTML={{ __html: block.html }}
              />
            </aside>
          );
        }

        if (block.type === 'case') {
          return (
            <CaseAccordion
              key={idx}
              block={block}
              searchQuery={searchQuery}
              forceExpandAll={forceExpandAll}
            />
          );
        }

        if (block.type === 'diagram') {
          return (
            <InteractiveSvgDiagram
              key={idx}
              src={block.src}
              title={block.title}
              caption={block.caption}
              onSelectMolecule={onSelectMolecule}
            />
          );
        }

        if (block.type === 'mermaid') {
          return <MermaidDiagram key={idx} code={block.code} theme={theme} />;
        }

        return null;
      })}

      {/* Clean Minimal Lightbox */}
      {lightboxImg && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setLightboxImg(null)}
        >
          <div
            className="relative max-w-5xl w-full bg-[var(--bg-surface)] rounded-2xl p-5 border border-[var(--border-subtle)]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setLightboxImg(null)}
              className="absolute top-3.5 left-3.5 p-2 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
              aria-label="بستن"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={lightboxImg.src}
              alt={lightboxImg.alt}
              className="max-h-[78vh] mx-auto object-contain rounded-lg bg-white p-2"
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
