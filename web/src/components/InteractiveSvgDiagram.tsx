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
  const [zoom, setZoom] = useState(1);
  const [nodeIds, setNodeIds] = useState<string[]>(initialNodeIds);
  const containerRef = useRef<HTMLDivElement | null>(null);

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
        const cleaned = text.replace(/^<\?xml[^>]*\?>\s*/i, '');
        setSvgMarkup(cleaned);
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
    <figure className="my-7 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
      {/* Quiet Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
            {title}
          </span>
          {nodeIds.length > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
              <MousePointerClick className="w-3 h-3" />
              {toFa(nodeIds.length)} گره مولکولی کلیکی
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] transition-colors"
            title="کوچک‌نمایی"
            aria-label="کوچک‌نمایی"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span
            className="text-[11px] font-mono text-[var(--text-muted)] w-9 text-center"
            dir="ltr"
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] transition-colors"
            title="بزرگ‌نمایی"
            aria-label="بزرگ‌نمایی"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] transition-colors"
            title="اندازه پیش‌فرض"
            aria-label="اندازه پیش‌فرض"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Wide-Screen Side-by-Side Layout */}
      <div
        className={
          safeCaptionHtml || nodeIds.length > 0
            ? 'grid grid-cols-1 2xl:grid-cols-[minmax(0,1fr)_280px]'
            : 'block'
        }
      >
        <div dir="ltr" className="p-4 sm:p-5 bg-white overflow-auto max-h-[660px]">
          {error ? (
            <div className="flex items-center gap-2 text-sm text-[var(--danger)] py-6 justify-center">
              <AlertCircle className="w-4 h-4" />
              <span>{error}</span>
            </div>
          ) : !svgMarkup ? (
            <div className="py-10 text-center text-sm text-[var(--text-muted)]">
              در حال بارگذاری دیاگرام...
            </div>
          ) : (
            <div
              ref={containerRef}
              onClick={handleStageClick}
              className="interactive-svg-stage transition-[width] duration-150 mx-auto"
              style={{
                width: `${Math.round(zoom * 100)}%`,
                minWidth:
                  zoom > 1 ? `${Math.round(zoom * 900)}px` : zoom === 1 ? '100%' : undefined,
              }}
              dangerouslySetInnerHTML={{ __html: svgMarkup }}
            />
          )}
        </div>

        {(safeCaptionHtml || nodeIds.length > 0) && (
          <figcaption className="p-4 bg-[var(--bg-subtle)]/75 border-t 2xl:border-t-0 2xl:border-r border-[var(--border-subtle)] flex flex-col justify-between gap-4">
            {safeCaptionHtml && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                  تحلیل دیاگرام
                </div>
                <div
                  onClick={handleCaptionClick}
                  className="text-xs text-[var(--text-secondary)] leading-6 [&>p]:m-0 [&_strong]:font-semibold [&_strong]:text-[var(--text-primary)]"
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
