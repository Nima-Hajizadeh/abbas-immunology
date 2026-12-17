import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  MousePointerClick,
  AlertCircle,
  Dna,
} from 'lucide-react';
import { resolveAssetUrl, rewriteCompiledHtmlUrls } from '../utils/url';
import { toFa } from '../utils/bidi';

const ZOOM_MIN = 100;
const ZOOM_MAX = 250;
const ZOOM_STEP = 15;

/**
 * Normalize inline SVG root tag so it ALWAYS fits cleanly inside narrow mobile containers
 * (100% width, proportional auto height, preserveAspectRatio="xMidYMid meet") with zero clipping.
 */
function normalizeResponsiveSvg(rawSvg: string): string {
  const noXml = rawSvg.replace(/^<\?xml[^>]*\?>\s*/i, '').trim();
  return noXml.replace(/<svg\b([^>]*)>/i, (_full, rawAttrs: string) => {
    let attrs = rawAttrs
      .replace(/\s+width\s*=\s*["'][^"']*["']/gi, '')
      .replace(/\s+height\s*=\s*["'][^"']*["']/gi, '');
    if (!/\bpreserveAspectRatio\s*=/i.test(attrs)) {
      attrs += ' preserveAspectRatio="xMidYMid meet"';
    }
    return `<svg${attrs}>`;
  });
}

interface InteractiveSvgDiagramProps {
  src: string;
  title: string;
  captionHtml?: string;
  initialNodeIds?: string[];
  onSelectMolecule?: (moleculeId: string) => void;
}

export default function InteractiveSvgDiagram({
  src,
  title,
  captionHtml = '',
  initialNodeIds = [],
  onSelectMolecule,
}: InteractiveSvgDiagramProps) {
  const [svgMarkup, setSvgMarkup] = useState('');
  const [error, setError] = useState('');
  const [zoomPct, setZoomPct] = useState(100);
  const [nodeIds, setNodeIds] = useState<string[]>(initialNodeIds);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const scrollWrapRef = useRef<HTMLDivElement | null>(null);

  const safeCaptionHtml = useMemo(() => rewriteCompiledHtmlUrls(captionHtml), [captionHtml]);

  useEffect(() => {
    let active = true;
    const url = resolveAssetUrl(src);
    if (!url) {
      setError('مسیر فایل SVG نامعتبر است.');
      return;
    }

    const loadSvg = async () => {
      try {
        let res: Response | undefined;
        try {
          res = await fetch(url);
        } catch {
          if (typeof caches !== 'undefined') {
            res = (await caches.match(url)) ?? undefined;
          }
        }
        if (!res || !res.ok) throw new Error(`HTTP ${res?.status ?? 'offline'}`);
        const text = await res.text();
        if (!active) return;
        setSvgMarkup(normalizeResponsiveSvg(text));
        setError('');
      } catch {
        if (!active) return;
        setError(`بارگذاری دیاگرام (${src}) ناموفق بود.`);
      }
    };

    void loadSvg();
    return () => {
      active = false;
    };
  }, [src]);

  useEffect(() => {
    if (!containerRef.current || !svgMarkup) return;
    const nodes = containerRef.current.querySelectorAll('[data-node]');
    const seen = new Set<string>();
    const list: string[] = [];
    nodes.forEach((n) => {
      const id = n.getAttribute('data-node');
      if (id && !seen.has(id)) {
        seen.add(id);
        list.push(id);
      }
    });
    if (list.length > 0) setNodeIds(list);
  }, [svgMarkup]);

  const handleResetFit = () => {
    setZoomPct(100);
    if (scrollWrapRef.current) {
      scrollWrapRef.current.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
    }
  };

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | SVGElement | null;
    const targetNode = target?.closest?.('[data-node]');
    if (targetNode) {
      const molId = targetNode.getAttribute('data-node');
      if (molId) {
        onSelectMolecule?.(molId);
      }
    }
  };

  const handleCaptionClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const molEl = target?.closest?.('[data-molecule-id]');
    if (molEl) {
      const molId = molEl.getAttribute('data-molecule-id');
      if (molId) onSelectMolecule?.(molId);
    }
  };

  return (
    <figure
      className="my-7 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden w-full max-w-full"
      data-testid="interactive-svg-figure"
    >
      {/* Quiet Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]">
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <span className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] leading-snug">
            {title}
          </span>
          {nodeIds.length > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
              <MousePointerClick className="w-3 h-3 shrink-0" />
              {toFa(nodeIds.length)} گره مولکولی کلیکی
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={zoomPct <= ZOOM_MIN}
            onClick={() => setZoomPct((z) => Math.max(ZOOM_MIN, z - ZOOM_STEP))}
            data-testid="svg-zoom-out"
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] disabled:opacity-35 transition-colors"
            style={{ touchAction: 'manipulation' }}
            title="کوچک‌نمایی"
            aria-label="کوچک‌نمایی"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span
            className="text-[11px] font-mono text-[var(--text-muted)] min-w-[42px] text-center"
            dir="ltr"
            data-testid="svg-zoom-value"
          >
            {zoomPct}%
          </span>
          <button
            type="button"
            disabled={zoomPct >= ZOOM_MAX}
            onClick={() => setZoomPct((z) => Math.min(ZOOM_MAX, z + ZOOM_STEP))}
            data-testid="svg-zoom-in"
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] disabled:opacity-35 transition-colors"
            style={{ touchAction: 'manipulation' }}
            title="بزرگ‌نمایی تدریجی (+15%)"
            aria-label="بزرگ‌نمایی"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleResetFit}
            data-testid="svg-zoom-reset"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] transition-colors"
            style={{ touchAction: 'manipulation' }}
            title="بازنشانی به اندازه کادر (Fit)"
            aria-label="بازنشانی / Fit"
          >
            <RotateCcw className="w-3 h-3" />
            <span className="hidden xs:inline">Fit</span>
          </button>
        </div>
      </div>

      {/* Contained Grid: min-w-0 guarantees SVG zoom never expands card beyond viewport */}
      <div
        className={
          safeCaptionHtml || nodeIds.length > 0
            ? 'grid grid-cols-1 2xl:grid-cols-[minmax(0,1fr)_280px] min-w-0'
            : 'block min-w-0'
        }
      >
        <div
          ref={scrollWrapRef}
          dir="ltr"
          className="min-w-0 w-full p-2.5 sm:p-4 svg-canvas-surface overflow-auto max-h-[68vh] sm:max-h-[660px]"
          style={{
            WebkitOverflowScrolling: 'touch',
            overscrollBehavior: 'contain',
            touchAction: zoomPct > 100 ? 'pan-x pan-y' : 'pan-y',
          }}
          data-testid="svg-scroll-wrapper"
        >
          {error ? (
            <div className="flex items-center gap-2 text-sm text-[var(--danger)] py-6 justify-center" dir="rtl">
              <AlertCircle className="w-4 h-4" />
              <span>{error}</span>
            </div>
          ) : !svgMarkup ? (
            <div className="py-10 text-center text-sm text-[var(--text-muted)]" dir="rtl">
              در حال بارگذاری دیاگرام...
            </div>
          ) : (
            <div
              ref={containerRef}
              onClick={handleStageClick}
              className="interactive-svg-stage transition-[width] duration-150"
              style={{
                width: `${zoomPct}%`,
                minWidth: '100%',
              }}
              dangerouslySetInnerHTML={{ __html: svgMarkup }}
            />
          )}
        </div>

        {(safeCaptionHtml || nodeIds.length > 0) && (
          <figcaption
            dir="rtl"
            className="min-w-0 p-4 bg-[var(--bg-subtle)]/75 border-t 2xl:border-t-0 2xl:border-r border-[var(--border-subtle)] flex flex-col justify-between gap-4 text-right"
          >
            {safeCaptionHtml && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                  تحلیل دیاگرام
                </div>
                <div
                  onClick={handleCaptionClick}
                  className="text-xs text-[var(--text-secondary)] leading-7 [&>p]:m-0 [&_strong]:font-semibold [&_strong]:text-[var(--text-primary)]"
                  dangerouslySetInnerHTML={{ __html: safeCaptionHtml }}
                />
              </div>
            )}

            {nodeIds.length > 0 && (
              <div className="space-y-2 pt-3 border-t border-[var(--border-subtle)]">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-muted)]">
                  <Dna className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>مولکول‌های کلیکی دیاگرام</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {nodeIds.map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onSelectMolecule?.(id)}
                      dir="ltr"
                      className="px-2 py-0.5 rounded-md text-[11px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent-text)] transition-colors"
                    >
                      {id}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </figcaption>
        )}
      </div>
    </figure>
  );
}
