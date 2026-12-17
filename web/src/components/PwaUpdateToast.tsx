import { useEffect, useState } from 'react';
import { RefreshCw, WifiOff, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';

export default function PwaUpdateToast() {
  const [dismissedOffline, setDismissedOffline] = useState(false);
  const {
    offlineReady: [offlineReady, setOfflineReady],
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisterError(error) {
      console.warn('[PWA] SW registration error:', error);
    },
  });

  useEffect(() => {
    if (!offlineReady) return;
    const t = window.setTimeout(() => setOfflineReady(false), 3000);
    return () => window.clearTimeout(t);
  }, [offlineReady, setOfflineReady]);

  if (needRefresh) {
    return (
      <div
        className="fixed bottom-20 md:bottom-5 left-4 z-50 max-w-sm rounded-xl bg-[var(--bg-surface)] border border-[var(--accent)] shadow-xl px-4 py-3 flex items-center gap-3 animate-fade-in"
        role="status"
      >
        <RefreshCw className="w-4 h-4 text-[var(--accent)] shrink-0" />
        <div className="text-xs text-[var(--text-primary)] leading-5 flex-1">
          نسخه جدید اپلیکیشن آماده است.
        </div>
        <button
          type="button"
          onClick={() => void updateServiceWorker(true)}
          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)] hover:opacity-90 shrink-0"
        >
          به‌روزرسانی
        </button>
        <button
          type="button"
          onClick={() => setNeedRefresh(false)}
          className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          aria-label="بستن"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  if (offlineReady && !dismissedOffline) {
    return (
      <div
        className="fixed bottom-20 md:bottom-5 left-4 z-50 max-w-xs rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-lg px-3.5 py-2.5 flex items-center gap-2.5 animate-fade-in"
        role="status"
      >
        <WifiOff className="w-3.5 h-3.5 text-[var(--success)] shrink-0" />
        <span className="text-xs text-[var(--text-secondary)]">
          اپلیکیشن برای استفاده آفلاین آماده شد.
        </span>
        <button
          type="button"
          onClick={() => {
            setDismissedOffline(true);
            setOfflineReady(false);
          }}
          className="p-0.5 text-[var(--text-muted)]"
          aria-label="بستن"
        >
          <X className="w-3 h-3" />
        </button>
      </div>
    );
  }

  return null;
}
