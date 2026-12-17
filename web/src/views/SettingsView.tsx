import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Cloud,
  Database,
  Download,
  HardDrive,
  Upload,
  Check,
  Loader2,
  Trash2,
  WifiOff,
  KeyRound,
  RefreshCw,
  AlertCircle,
  Palette,
  RotateCcw,
  Timer,
} from 'lucide-react';
import type {
  ChapterManifestEntry,
  ContentWidthMode,
  FontSizeKey,
  LineHeightKey,
  Manifest,
  ReaderFontFamily,
  ThemeId,
} from '../types';
import { appDb } from '../db/appDb';
import { useUserPrefs } from '../context/UserPrefsContext';
import { formatFileSizeFa } from '../utils/pdfDownload';
import { toFa } from '../utils/bidi';
import {
  cacheChapterOffline,
  getChapterOfflineStatus,
  getStorageQuotaEstimate,
  removeChapterOfflineCache,
  type ChapterOfflineStatus,
  type OfflineCacheProgress,
} from '../utils/offlineCache';
import {
  downloadJsonBackup,
  mergeBackupPayload,
  type AbbasBackupPayload,
} from '../sync/backupJson';
import { syncWithGithubGist } from '../sync/gistSync';
import {
  getSupabaseUserEmail,
  isSupabaseConfigured,
  signInSupabaseMagicLink,
  signOutSupabase,
  syncWithSupabase,
} from '../sync/supabaseSync';
import { clearGistConfig, getGistConfig, saveGistConfig } from '../utils/prefs';

const THEME_OPTIONS: {
  id: ThemeId;
  label: string;
  desc: string;
  pageBg: string;
  cardBg: string;
  accent: string;
}[] = [
  {
    id: 'warm',
    label: 'کاغذ گرم',
    desc: 'ضدخستگی چشم (پیش‌فرض)',
    pageBg: '#FAF9F6',
    cardBg: '#FFFFFF',
    accent: '#3B526B',
  },
  {
    id: 'light',
    label: 'روشن کلاسیک',
    desc: 'سفید شفاف دانشگاهی',
    pageBg: '#F8FAFC',
    cardBg: '#FFFFFF',
    accent: '#2E4A6B',
  },
  {
    id: 'dark',
    label: 'دارک‌مود بهینه',
    desc: 'ذغالی آرام با تفکیک سطوح',
    pageBg: '#0F1216',
    cardBg: '#161B22',
    accent: '#7DA6D8',
  },
  {
    id: 'oled',
    label: 'دارک عمیق OLED',
    desc: 'مشکی مطلق شبانه و کم‌مصرف',
    pageBg: '#000000',
    cardBg: '#0D1014',
    accent: '#82ACE0',
  },
];

const FONT_SIZE_OPTIONS: { id: FontSizeKey; label: string }[] = [
  { id: 'sm', label: 'کوچک' },
  { id: 'md', label: 'متوسط' },
  { id: 'lg', label: 'بزرگ' },
  { id: 'xl', label: 'خیلی بزرگ' },
];

const LINE_HEIGHT_OPTIONS: { id: LineHeightKey; label: string }[] = [
  { id: 'compact', label: 'فشرده (۱.۸۵)' },
  { id: 'comfortable', label: 'استاندارد (۲.۰)' },
  { id: 'relaxed', label: 'باز (۲.۲)' },
];

const WIDTH_OPTIONS: { id: ContentWidthMode; label: string; desc: string }[] = [
  { id: 'standard', label: 'استاندارد', desc: 'ستون متمرکز کتابی' },
  { id: 'wide', label: 'عریض', desc: 'متعادل برای جداول' },
  { id: 'full', label: 'تمام‌عرض', desc: 'بیشترین استفاده از مانیتور' },
];

interface SettingsViewProps {
  manifest: Manifest | undefined;
}

export default function SettingsView({ manifest }: SettingsViewProps) {
  const { prefs, updatePrefs, setTheme, resetPrefs } = useUserPrefs();

  const [offlineMap, setOfflineMap] = useState<Record<string, ChapterOfflineStatus>>({});
  const [cachingCode, setCachingCode] = useState<string | null>(null);
  const [cacheProgress, setCacheProgress] = useState<OfflineCacheProgress | null>(null);
  const [quota, setQuota] = useState<{ usage: number; quota: number } | null>(null);

  const [statusBanner, setStatusBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );

  // GitHub Private Gist Sync state
  const [gistToken, setGistToken] = useState(() => getGistConfig().token);
  const [gistId, setGistId] = useState(() => getGistConfig().gistId);
  const [lastSyncAt, setLastSyncAt] = useState(() => getGistConfig().lastSyncAt);
  const [syncingGist, setSyncingGist] = useState(false);

  // Supabase state
  const supabaseReady = isSupabaseConfigured();
  const [sbEmail, setSbEmail] = useState('');
  const [sbUserEmail, setSbUserEmail] = useState<string | null>(null);
  const [syncingSb, setSyncingSb] = useState(false);

  const pendingOutbox =
    useLiveQuery(() => appDb.sync_outbox.where('synced').equals(0).count(), []) ?? 0;
  const totalAttempts = useLiveQuery(() => appDb.qbank_attempts.count(), []) ?? 0;
  const totalFsrs = useLiveQuery(() => appDb.fsrs_cards.count(), []) ?? 0;
  const totalAnnotations = useLiveQuery(() => appDb.annotations.count(), []) ?? 0;
  const totalBookmarks = useLiveQuery(() => appDb.bookmarks.count(), []) ?? 0;

  const processedChapters = useMemo(
    () => (manifest?.chapters || []).filter((c) => c.processed),
    [manifest]
  );

  const refreshOfflineStates = async () => {
    const entries: Record<string, ChapterOfflineStatus> = {};
    for (const ch of processedChapters) {
      entries[ch.code] = await getChapterOfflineStatus(ch);
    }
    setOfflineMap(entries);
    setQuota(await getStorageQuotaEstimate());
  };

  useEffect(() => {
    void refreshOfflineStates();
  }, [processedChapters.length]);

  useEffect(() => {
    if (!supabaseReady) return;
    void getSupabaseUserEmail().then(setSbUserEmail);
  }, [supabaseReady]);

  const handleCacheChapter = async (ch: ChapterManifestEntry, forceRefresh = false) => {
    setCachingCode(ch.code);
    setCacheProgress({ done: 0, total: Math.max(1, (ch.offline_urls || []).length), failed: 0 });
    setStatusBanner(null);
    try {
      const res = await cacheChapterOffline(
        ch,
        (prog) => setCacheProgress(prog),
        { forceRefresh }
      );
      await refreshOfflineStates();
      setStatusBanner({
        kind: 'ok',
        text: `فصل ${toFa(ch.chapter)} (${toFa(res.cachedCount)} فایل سبک وب بدون PDF) با موفقیت برای مطالعه آفلاین ذخیره شد.`,
      });
    } catch (err) {
      setStatusBanner({
        kind: 'err',
        text: `خطا در ذخیره آفلاین فصل ${toFa(ch.chapter)}: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setCachingCode(null);
      setCacheProgress(null);
    }
  };

  const handleRemoveOffline = async (ch: ChapterManifestEntry) => {
    await removeChapterOfflineCache(ch);
    await refreshOfflineStates();
    setStatusBanner({ kind: 'ok', text: `کش آفلاین فصل ${toFa(ch.chapter)} پاک شد.` });
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatusBanner(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as AbbasBackupPayload;
      const res = await mergeBackupPayload(parsed);
      setStatusBanner({
        kind: 'ok',
        text: `بازیابی هوشمند انجام شد: ${toFa(res.qbankMerged)} تست، ${toFa(res.fsrsMerged)} کارت FSRS، ${toFa(res.annotationsMerged)} یادداشت و ${toFa(res.bookmarksMerged)} بوکمارک ادغام شد.`,
      });
    } catch (err) {
      setStatusBanner({ kind: 'err', text: `خطا در خواندن فایل بکاپ: ${String(err)}` });
    } finally {
      e.target.value = '';
    }
  };

  const handleGistSync = async () => {
    setSyncingGist(true);
    setStatusBanner(null);
    try {
      saveGistConfig({ token: gistToken.trim() });
      const res = await syncWithGithubGist(gistToken.trim());
      setGistId(res.gistId);
      setLastSyncAt(res.syncedAt);
      setStatusBanner({
        kind: 'ok',
        text: `سینک با GitHub Private Gist موفق بود (شناسه ${res.gistId.slice(0, 8)}…).`,
      });
    } catch (err) {
      setStatusBanner({ kind: 'err', text: String(err instanceof Error ? err.message : err) });
    } finally {
      setSyncingGist(false);
    }
  };

  const handleSupabaseLogin = async () => {
    if (!sbEmail.trim()) return;
    setStatusBanner(null);
    try {
      await signInSupabaseMagicLink(sbEmail);
      setStatusBanner({
        kind: 'ok',
        text: 'لینک ورود (Magic Link) به ایمیل شما ارسال شد.',
      });
    } catch (err) {
      setStatusBanner({ kind: 'err', text: String(err instanceof Error ? err.message : err) });
    }
  };

  const handleSupabaseSync = async () => {
    setSyncingSb(true);
    setStatusBanner(null);
    try {
      const res = await syncWithSupabase();
      setStatusBanner({
        kind: 'ok',
        text: `سینک Supabase کامل شد (${toFa(res.merged.qbankMerged)} تست، ${toFa(res.merged.fsrsMerged)} کارت FSRS و ${toFa(res.merged.bookmarksMerged)} بوکمارک ادغام شد).`,
      });
    } catch (err) {
      setStatusBanner({ kind: 'err', text: String(err instanceof Error ? err.message : err) });
    } finally {
      setSyncingSb(false);
    }
  };

  return (
    <div className="w-full space-y-6 pb-14 animate-fade-in" data-testid="settings-view">
      {/* Header */}
      <header className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            شخصی‌سازی محیط مطالعه، فضای آفلاین و سینک ابری
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
            تنظیمات ظاهری، بوکمارک‌ها، هایلایت‌ها و پیشرفت مطالعه هر کاربر به‌صورت مجزا در IndexedDB ذخیره و همراه با بکاپ/سینک همگام‌سازی می‌شوند.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-3 py-1.5 rounded-xl bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
            تست‌ها: <strong className="text-[var(--text-primary)]">{toFa(totalAttempts)}</strong>
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
            FSRS: <strong className="text-[var(--text-primary)]">{toFa(totalFsrs)}</strong>
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
            هایلایت: <strong className="text-[var(--text-primary)]">{toFa(totalAnnotations)}</strong>
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
            بوکمارک: <strong className="text-[var(--text-primary)]">{toFa(totalBookmarks)}</strong>
          </span>
          {pendingOutbox > 0 && (
            <span className="px-3 py-1.5 rounded-xl bg-[var(--trap-bg)] text-[var(--trap-bar)] font-medium">
              {toFa(pendingOutbox)} تغییر در صف سینک
            </span>
          )}
        </div>
      </header>

      {statusBanner && (
        <div
          className={`rounded-xl px-4 py-3 text-xs sm:text-sm border flex items-center gap-2 animate-fade-in ${
            statusBanner.kind === 'ok'
              ? 'bg-[var(--success-bg)] border-[var(--success)]/40 text-[var(--success)]'
              : 'bg-[var(--danger-bg)] border-[var(--danger)]/40 text-[var(--danger)]'
          }`}
        >
          {statusBanner.kind === 'ok' ? (
            <Check className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{statusBanner.text}</span>
        </div>
      )}

      {/* 0. Complete Personalization Section */}
      <section
        className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 sm:p-6 space-y-6"
        data-testid="personalization-section"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
          <div className="space-y-0.5">
            <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Palette className="w-4 h-4 text-[var(--accent)]" />
              شخصی‌سازی ظاهر و خوانایی
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              تم، فونت، عرض ستون متن، وضعیت پیش‌فرض پنل‌ها و زمان پومودورو را مطابق عادت مطالعه خود تنظیم کنید.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              resetPrefs();
              setStatusBanner({ kind: 'ok', text: 'تنظیمات ظاهری به حالت پیش‌فرض بازنشانی شد.' });
            }}
            data-testid="reset-prefs-btn"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            بازنشانی به پیش‌فرض
          </button>
        </div>

        {/* 4 Themes */}
        <div className="space-y-2.5">
          <div className="text-xs font-semibold text-[var(--text-secondary)]">انتخاب تم ظاهری</div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {THEME_OPTIONS.map((t) => {
              const active = prefs.theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTheme(t.id)}
                  data-testid={`theme-option-${t.id}`}
                  className={`text-right rounded-xl p-3.5 border transition-all flex flex-col gap-2.5 ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-page)]/60 hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-5 h-5 rounded-full border border-black/15 shadow-inner"
                        style={{ backgroundColor: t.pageBg }}
                      />
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-black/15"
                        style={{ backgroundColor: t.cardBg }}
                      />
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: t.accent }}
                      />
                    </span>
                    {active && <Check className="w-4 h-4 text-[var(--accent-text)]" />}
                  </div>
                  <div>
                    <div className="text-xs font-bold text-[var(--text-primary)]">{t.label}</div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{t.desc}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Font, Size, Line Height, Column Width */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* Font Family */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)]/50 p-3.5 space-y-2">
            <div className="text-xs font-semibold text-[var(--text-secondary)]">فونت مطالعه</div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'vazirmatn', label: 'Vazirmatn' },
                  { id: 'bnazanin', label: 'B Nazanin' },
                ] as { id: ReaderFontFamily; label: string }[]
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => updatePrefs({ fontFamily: f.id })}
                  data-testid={`font-option-${f.id}`}
                  className={`py-2 rounded-lg text-xs transition-colors ${
                    prefs.fontFamily === f.id
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Font Size */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)]/50 p-3.5 space-y-2">
            <div className="text-xs font-semibold text-[var(--text-secondary)]">سایز فونت</div>
            <div className="grid grid-cols-2 gap-1.5">
              {FONT_SIZE_OPTIONS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => updatePrefs({ fontSize: s.id })}
                  className={`py-1.5 rounded-lg text-xs transition-colors ${
                    prefs.fontSize === s.id
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {/* Line Height */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)]/50 p-3.5 space-y-2">
            <div className="text-xs font-semibold text-[var(--text-secondary)]">فاصله خطوط</div>
            <div className="grid grid-cols-1 gap-1.5">
              {LINE_HEIGHT_OPTIONS.map((lh) => (
                <button
                  key={lh.id}
                  type="button"
                  onClick={() => updatePrefs({ lineHeight: lh.id })}
                  className={`py-1.5 px-2.5 rounded-lg text-xs transition-colors ${
                    prefs.lineHeight === lh.id
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {lh.label}
                </button>
              ))}
            </div>
          </div>

          {/* Column Width */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)]/50 p-3.5 space-y-2">
            <div className="text-xs font-semibold text-[var(--text-secondary)]">عرض ستون متن</div>
            <div className="grid grid-cols-1 gap-1.5">
              {WIDTH_OPTIONS.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => updatePrefs({ contentWidth: w.id })}
                  data-testid={`width-option-${w.id}`}
                  className={`py-1.5 px-2.5 rounded-lg text-xs text-right flex items-center justify-between transition-colors ${
                    prefs.contentWidth === w.id
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <span>{w.label}</span>
                  <span className="text-[10px] opacity-80">{w.desc}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Workspace Panels & Pomodoro Defaults */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[var(--border-subtle)]">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)]/50 p-4 space-y-3">
            <div className="text-xs font-semibold text-[var(--text-secondary)]">نمایش پنل‌های پیش‌فرض</div>
            <label className="flex items-center justify-between gap-3 cursor-pointer text-xs">
              <span className="text-[var(--text-primary)]">نمایش پیش‌فرض فهرست مطالب فصل (TOC سمت چپ)</span>
              <input
                type="checkbox"
                checked={prefs.defaultTocOpen}
                onChange={(e) => updatePrefs({ defaultTocOpen: e.target.checked })}
                className="w-4 h-4 accent-[var(--accent)]"
              />
            </label>
            <label className="flex items-center justify-between gap-3 cursor-pointer text-xs">
              <span className="text-[var(--text-primary)]">نمایش تایمر پومودورو در نوار ابزار</span>
              <input
                type="checkbox"
                checked={prefs.showPomodoro}
                onChange={(e) => updatePrefs({ showPomodoro: e.target.checked })}
                className="w-4 h-4 accent-[var(--accent)]"
              />
            </label>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)]/50 p-4 space-y-3">
            <div className="text-xs font-semibold text-[var(--text-secondary)] flex items-center gap-1.5">
              <Timer className="w-3.5 h-3.5 text-[var(--accent)]" />
              تنظیمات پیش‌فرض تایمر پومودورو
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 text-xs">
                <span className="text-[var(--text-muted)] block">تمرکز (دقیقه)</span>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={prefs.pomodoroFocusMins}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n) && n >= 1 && n <= 120) {
                      updatePrefs({ pomodoroFocusMins: Math.round(n) });
                    }
                  }}
                  dir="ltr"
                  className="w-full px-3 py-1.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-strong)] text-[var(--text-primary)] text-center focus:outline-none focus:border-[var(--accent)]"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-[var(--text-muted)] block">استراحت (دقیقه)</span>
                <input
                  type="number"
                  min={1}
                  max={45}
                  value={prefs.pomodoroBreakMins}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n) && n >= 1 && n <= 45) {
                      updatePrefs({ pomodoroBreakMins: Math.round(n) });
                    }
                  }}
                  dir="ltr"
                  className="w-full px-3 py-1.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-strong)] text-[var(--text-primary)] text-center focus:outline-none focus:border-[var(--accent)]"
                />
              </label>
            </div>
            <label className="flex items-center justify-between gap-3 cursor-pointer text-xs">
              <span className="text-[var(--text-primary)]">پخش اعلان صوتی ملایم در پایان هر نوبت</span>
              <input
                type="checkbox"
                checked={prefs.pomodoroSound}
                onChange={(e) => updatePrefs({ pomodoroSound: e.target.checked })}
                className="w-4 h-4 accent-[var(--accent)]"
              />
            </label>
          </div>
        </div>
      </section>

      {/* 1. Offline Storage Manager (PWA) */}
      <section
        className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 sm:p-6 space-y-4"
        data-testid="offline-manager-section"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-[var(--accent)]" />
              مدیریت فضای آفلاین فصل‌ها
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              فقط فایل‌های سبک وب فصل (متن JSON، شکل‌های WebP، دیاگرام‌های SVG و کل ۲۰۰ تست — حدود ۲ تا ۴ مگابایت، بدون PDF) با دانلود موازی ۴-کاناله و تایم‌اوت مشخص کش می‌شوند.
            </p>
          </div>
          {quota && quota.usage > 0 && (
            <span className="text-xs text-[var(--text-muted)]" dir="ltr">
              Used: {formatFileSizeFa(quota.usage)} / {formatFileSizeFa(quota.quota)}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {processedChapters.map((ch) => {
            const st = offlineMap[ch.code];
            const isCached = Boolean(st?.cached);
            const isBusy = cachingCode === ch.code;
            const pct =
              isBusy && cacheProgress
                ? Math.round((cacheProgress.done / Math.max(1, cacheProgress.total)) * 100)
                : 0;
            return (
              <div
                key={ch.code}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)]/65 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[var(--accent-text)]">
                        فصل {toFa(ch.chapter)}
                      </span>
                      {isCached && (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--success-bg)] text-[var(--success)]"
                          data-testid={`offline-cached-badge-${ch.code}`}
                        >
                          <Check className="w-3 h-3" /> ذخیره آفلاین
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {ch.title_fa || ch.title_en}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-2">
                      <span dir="ltr">{formatFileSizeFa(ch.offline_bytes)}</span>
                      <span>·</span>
                      <span>{toFa((ch.offline_urls || []).length)} فایل (بدون PDF)</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleCacheChapter(ch, isCached)}
                      data-testid={`cache-chapter-btn-${ch.code}`}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
                        isCached
                          ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                          : 'bg-[var(--accent)] text-[var(--accent-fg)] hover:opacity-90'
                      }`}
                    >
                      {isBusy ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          {cacheProgress
                            ? `${toFa(cacheProgress.done)} از ${toFa(cacheProgress.total)}`
                            : '...'}
                        </>
                      ) : (
                        <>
                          <WifiOff className="w-3.5 h-3.5" />
                          {isCached ? 'به‌روزرسانی' : 'ذخیره آفلاین'}
                        </>
                      )}
                    </button>

                    {isCached && (
                      <button
                        type="button"
                        onClick={() => void handleRemoveOffline(ch)}
                        className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--bg-subtle)]"
                        title="حذف از حافظه آفلاین"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {isBusy && cacheProgress && (
                  <div className="space-y-1" data-testid={`offline-progress-${ch.code}`}>
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                      <span>پیشرفت ذخیره فایل‌ها</span>
                      <span>
                        {toFa(cacheProgress.done)} از {toFa(cacheProgress.total)} فایل ({toFa(pct)}٪)
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-[var(--bg-hover)] overflow-hidden">
                      <div
                        className="h-full bg-[var(--accent)] transition-all duration-150"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 2 & 3 & 4. Sync Grid: JSON Backup + GitHub Private Gist + Supabase */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Route A: One-Click JSON Backup & Smart Merge Restore */}
        <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Database className="w-4 h-4 text-[var(--accent)]" />
              بکاپ و بازیابی یک‌کلیکی JSON
            </h3>
            <p className="text-xs text-[var(--text-secondary)] leading-6">
              خروجی کامل IndexedDB (تست‌ها، FSRS، پومودورو، بوکمارک‌ها، هایلایت‌ها و تنظیمات). هنگام بازیابی، رکوردها بر اساس جدیدترین{' '}
              <span className="en-term" dir="ltr">
                updatedAt
              </span>{' '}
              ادغام می‌شوند.
            </p>
          </div>
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => void downloadJsonBackup()}
              data-testid="export-json-backup-btn"
              className="w-full py-2.5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-90 inline-flex items-center justify-center gap-2"
            >
              <Download className="w-3.5 h-3.5" /> دانلود فایل بکاپ JSON
            </button>
            <label className="w-full py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-page)] text-[var(--text-primary)] text-xs font-medium hover:bg-[var(--bg-subtle)] cursor-pointer inline-flex items-center justify-center gap-2">
              <Upload className="w-3.5 h-3.5" /> بازیابی و ادغام هوشمند JSON
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleImportJson(e)}
                className="hidden"
              />
            </label>
          </div>
        </section>

        {/* Route B: Active GitHub Private Gist Sync */}
        <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[var(--accent)]" />
              سینک ابری با GitHub Private Gist
            </h3>
            <p className="text-xs text-[var(--text-secondary)] leading-6">
              یک Personal Access Token فقط با دسترسی{' '}
              <span className="en-term" dir="ltr">
                gist
              </span>{' '}
              وارد کنید تا کل داده‌ها و تنظیمات بین گوشی و لپ‌تاپ در یک Gist خصوصی سینک شوند.
            </p>
            <input
              type="password"
              value={gistToken}
              onChange={(e) => setGistToken(e.target.value)}
              placeholder="ghp_... (GitHub PAT با دسترسی gist)"
              dir="ltr"
              className="w-full px-3 py-2 rounded-xl text-xs bg-[var(--bg-page)] border border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent)]"
            />
            {(gistId || lastSyncAt) && (
              <div className="text-[11px] text-[var(--text-muted)] space-y-0.5">
                {gistId && <div dir="ltr">Gist ID: {gistId.slice(0, 12)}…</div>}
                {lastSyncAt && <div>آخرین سینک: {new Date(lastSyncAt).toLocaleString('fa-IR')}</div>}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={syncingGist || !gistToken.trim()}
              onClick={() => void handleGistSync()}
              className="flex-1 py-2.5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-90 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingGist ? 'animate-spin' : ''}`} />
              همگام‌سازی Private Gist
            </button>
            {gistToken && (
              <button
                type="button"
                onClick={() => {
                  clearGistConfig();
                  setGistToken('');
                  setGistId('');
                  setLastSyncAt('');
                }}
                className="p-2.5 rounded-xl border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--danger)]"
                title="پاک کردن توکن محلی"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </section>

        {/* Route C: Supabase PostgreSQL + RLS */}
        <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                <Cloud className="w-4 h-4 text-[var(--accent)]" />
                سینک ابری Supabase (RLS)
              </h3>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                  supabaseReady
                    ? 'bg-[var(--success-bg)] text-[var(--success)]'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                }`}
              >
                {supabaseReady ? 'فعال' : 'آماده فعال‌سازی'}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-6">
              اسکیمای کامل PostgreSQL با تفکیک هر کاربر (Row-Level Security) در{' '}
              <span className="en-term" dir="ltr">
                supabase/schema.sql
              </span>{' '}
              شامل تست‌ها، FSRS، یادداشت‌ها، بوکمارک‌ها و تنظیمات ظاهری آماده است.
            </p>
          </div>

          {supabaseReady ? (
            sbUserEmail ? (
              <div className="space-y-2">
                <div className="text-xs text-[var(--text-muted)]" dir="ltr">
                  {sbUserEmail}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={syncingSb}
                    onClick={() => void handleSupabaseSync()}
                    className="flex-1 py-2.5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
                  >
                    {syncingSb ? 'در حال سینک...' : 'همگام‌سازی Supabase'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void signOutSupabase().then(() => setSbUserEmail(null))}
                    className="px-3 py-2.5 rounded-xl border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]"
                  >
                    خروج
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <input
                  type="email"
                  value={sbEmail}
                  onChange={(e) => setSbEmail(e.target.value)}
                  placeholder="ایمیل برای ورود با Magic Link"
                  dir="ltr"
                  className="w-full px-3 py-2 rounded-xl text-xs bg-[var(--bg-page)] border border-[var(--border-subtle)]"
                />
                <button
                  type="button"
                  onClick={() => void handleSupabaseLogin()}
                  className="w-full py-2.5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
                >
                  ارسال لینک ورود
                </button>
              </div>
            )
          ) : (
            <div className="rounded-xl bg-[var(--bg-subtle)]/70 p-3 text-[11px] text-[var(--text-muted)] leading-5">
              تا زمان تنظیم کلیدهای Supabase می‌توانید بدون محدودیت از بکاپ JSON یا سینک Private Gist استفاده کنید.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
