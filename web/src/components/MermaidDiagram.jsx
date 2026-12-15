import React, { useEffect, useId, useState } from 'react';
import mermaid from 'mermaid';

export default function MermaidDiagram({ code, theme }) {
  const rawId = useId().replace(/:/g, '');
  const [svg, setSvg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    let cancelled = false;
    mermaid.initialize({
      startOnLoad: false,
      theme: theme === 'dark' ? 'dark' : 'default',
      securityLevel: 'loose',
      fontFamily: 'Vazirmatn, sans-serif',
    });

    mermaid
      .render(`mmd_${rawId}_${Date.now()}`, code)
      .then(({ svg: rendered }) => {
        if (!cancelled) {
          setSvg(rendered);
          setErr('');
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setErr(e?.message || 'خطا در رندر دیاگرام Mermaid');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [code, theme, rawId]);

  if (err) {
    return (
      <div className="my-4 p-4 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300" dir="ltr">
        Mermaid render error: {err}
      </div>
    );
  }

  return (
    <div
      className="my-5 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto flex justify-center"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
