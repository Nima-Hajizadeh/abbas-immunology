import React, { useEffect, useState, useRef } from 'react';
import { ZoomIn, ZoomOut, RotateCcw, MousePointerClick, AlertCircle } from 'lucide-react';
import { resolveAssetUrl } from '../utils/markdownParser';

export default function InteractiveSvgDiagram({ src, title, caption, onSelectMolecule }) {
  const [svgMarkup, setSvgMarkup] = useState('');
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(1);
  const [nodeCount, setNodeCount] = useState(0);
  const containerRef = useRef(null);

  useEffect(() => {
    let active = true;
    const url = resolveAssetUrl(src);
    if (!url) {
      setError('مسیر فایل SVG نامعتبر است.');
      return;
    }

    fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((text) => {
        if (!active) return;
        const cleaned = text.replace(/^<\?xml[^>]*\?>\s*/i, '');
        setSvgMarkup(cleaned);
        setError('');
      })
      .catch(() => {
        if (!active) return;
        setError(`بارگذاری دیاگرام (${src}) ناموفق بود.`);
      });

    return () => {
      active = false;
    };
  }, [src]);

  useEffect(() => {
    if (!containerRef.current) return;
    const nodes = containerRef.current.querySelectorAll('[data-node]');
    setNodeCount(nodes.length);
  }, [svgMarkup]);

  const handleStageClick = (e) => {
    const targetNode = e.target.closest?.('[data-node]');
    if (targetNode) {
      const molId = targetNode.getAttribute('data-node');
      if (molId) {
        onSelectMolecule?.(molId);
      }
    }
  };

  return (
    <figure className="my-7 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
      {/* Quiet Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">{title}</span>
          {nodeCount > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
              <MousePointerClick className="w-3 h-3" />
              کلیک روی گره‌ها برای جزئیات مولکول
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] transition-colors"
            title="کوچک‌نمایی"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] font-mono text-[var(--text-muted)] w-9 text-center" dir="ltr">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] transition-colors"
            title="بزرگ‌نمایی"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] transition-colors"
            title="اندازه پیش‌فرض"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Clean White Canvas for Biological Diagrams */}
      <div className="p-4 sm:p-5 bg-white overflow-auto max-h-[640px]">
        {error ? (
          <div className="flex items-center gap-2 text-sm text-[var(--danger)] py-6 justify-center">
            <AlertCircle className="w-4 h-4" />
            <span>{error}</span>
          </div>
        ) : !svgMarkup ? (
          <div className="py-10 text-center text-sm text-[var(--text-muted)]">در حال بارگذاری دیاگرام...</div>
        ) : (
          <div
            ref={containerRef}
            onClick={handleStageClick}
            className="interactive-svg-stage origin-top transition-transform duration-150"
            style={{ transform: `scale(${zoom})` }}
            dangerouslySetInnerHTML={{ __html: svgMarkup }}
          />
        )}
      </div>

      {caption && (
        <figcaption className="px-4 py-3 text-xs text-[var(--text-secondary)] border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)] leading-6">
          {caption}
        </figcaption>
      )}
    </figure>
  );
}
