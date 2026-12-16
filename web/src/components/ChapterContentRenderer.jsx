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
 * On wide monitors, consecutive cases are arranged cleanly in a 2-column grid.
 */
function CaseAccordion({ block, searchQuery, forceExpandAll, inGrid = false }) {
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
    <div
      className={`${
        inGrid ? 'my-0' : 'my-5'
      } rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden transition-colors`}
    >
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
                {isAnswerOpen ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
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

function CalloutCard({ block, inGrid = false }) {
  const cfg = CALLOUT_CONFIG[block.type];
  const Icon = cfg.icon;
  const isGlance = block.type === 'at-a-glance';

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
        <span
          className="[&>p]:m-0"
          dangerouslySetInnerHTML={{ __html: block.titleHtml }}
        />
      </div>
      <div
        className={`abbas-prose ${
          isGlance
            ? 'text-[0.92em] [&>p]:mb-0 text-[var(--text-secondary)]'
            : 'text-[0.94em] [&>p:last-child]:mb-0 [&>ul:last-child]:mb-0'
        }`}
        dangerouslySetInnerHTML={{ __html: block.html }}
      />
    </aside>
  );
}

/**
 * Group adjacent case blocks or adjacent exam-trap/clinical-pearl callouts
 * so wide desktop monitors display them in balanced 2-column grids.
 */
function groupBlocksForWideLayout(blocks) {
  const grouped = [];
  let i = 0;

  while (i < blocks.length) {
    const b = blocks[i];

    // Group consecutive clinical cases into a 2-col responsive grid
    if (b.type === 'case') {
      const items = [];
      while (i < blocks.length && blocks[i].type === 'case') {
        items.push(blocks[i]);
        i += 1;
      }
      if (items.length >= 2) {
        grouped.push({ type: 'case-grid', items });
      } else {
        grouped.push(items[0]);
      }
      continue;
    }

    // Group consecutive exam-trap / clinical-pearl callouts into a 2-col grid
    if (b.type === 'exam-trap' || b.type === 'clinical-pearl') {
      const items = [];
      while (
        i < blocks.length &&
        (blocks[i].type === 'exam-trap' || blocks[i].type === 'clinical-pearl')
      ) {
        items.push(blocks[i]);
        i += 1;
      }
      if (items.length >= 2) {
        grouped.push({ type: 'callout-grid', items });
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

export default function ChapterContentRenderer({
  markdown,
  searchQuery,
  theme,
  forceExpandAll,
  onSelectMolecule,
}) {
  const [lightboxImg, setLightboxImg] = useState(null);

  // Pre-parse blocks and assign stable sequential heading IDs matching extractHeadings()
  const layoutItems = useMemo(() => {
    const blocks = parseChapterMarkdown(markdown);
    const headingCounterRef = { current: 0 };

    const rendered = blocks.map((block) => {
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
          titleHtml: renderMarkdownHtml(
            block.title || CALLOUT_CONFIG[block.type].defaultTitle,
            searchQuery
          ),
          html: renderMarkdownHtml(block.content, searchQuery),
        };
      }
      return block;
    });

    return groupBlocksForWideLayout(rendered);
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
    <div className="space-y-2 w-full">
      {layoutItems.map((item, idx) => {
        if (item.type === 'markdown') {
          return (
            <div
              key={idx}
              onClick={handleProseClick}
              className="abbas-prose"
              dangerouslySetInnerHTML={{ __html: item.html }}
            />
          );
        }

        if (item.type === 'callout-grid') {
          return (
            <div
              key={idx}
              className="my-6 grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch"
            >
              {item.items.map((sub, sIdx) => (
                <CalloutCard key={sIdx} block={sub} inGrid />
              ))}
            </div>
          );
        }

        if (
          item.type === 'at-a-glance' ||
          item.type === 'exam-trap' ||
          item.type === 'clinical-pearl'
        ) {
          return <CalloutCard key={idx} block={item} />;
        }

        if (item.type === 'case-grid') {
          return (
            <div
              key={idx}
              className="my-6 grid grid-cols-1 xl:grid-cols-2 gap-4 items-start"
            >
              {item.items.map((sub, sIdx) => (
                <CaseAccordion
                  key={sIdx}
                  block={sub}
                  searchQuery={searchQuery}
                  forceExpandAll={forceExpandAll}
                  inGrid
                />
              ))}
            </div>
          );
        }

        if (item.type === 'case') {
          return (
            <CaseAccordion
              key={idx}
              block={item}
              searchQuery={searchQuery}
              forceExpandAll={forceExpandAll}
            />
          );
        }

        if (item.type === 'diagram') {
          return (
            <InteractiveSvgDiagram
              key={idx}
              src={item.src}
              title={item.title}
              caption={item.caption}
              onSelectMolecule={onSelectMolecule}
            />
          );
        }

        if (item.type === 'mermaid') {
          return <MermaidDiagram key={idx} code={item.code} theme={theme} />;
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
            className="relative max-w-6xl w-full bg-[var(--bg-surface)] rounded-2xl p-5 border border-[var(--border-subtle)]"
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
