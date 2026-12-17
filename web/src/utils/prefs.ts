import type { ReaderPrefs, ThemeMode } from '../types';

const KEYS = {
  THEME: 'abbas_theme_v1',
  READER_PREFS: 'abbas_reader_prefs_v1',
  GIST_TOKEN: 'abbas_gist_token_v1',
  GIST_ID: 'abbas_gist_id_v1',
  LAST_SYNC_AT: 'abbas_last_sync_at_v1',
};

export function getSavedTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(KEYS.THEME);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore storage access errors
  }
  return 'light';
}

export function saveTheme(theme: ThemeMode): void {
  try {
    localStorage.setItem(KEYS.THEME, theme);
  } catch {
    // ignore
  }
}

export function getReaderPrefs(): ReaderPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEYS.READER_PREFS) || '{}') as Partial<ReaderPrefs>;
    return {
      fontSize: raw.fontSize === 'sm' || raw.fontSize === 'md' || raw.fontSize === 'lg' ? raw.fontSize : 'md',
      lineHeight:
        raw.lineHeight === 'compact' || raw.lineHeight === 'comfortable' || raw.lineHeight === 'relaxed'
          ? raw.lineHeight
          : 'comfortable',
    };
  } catch {
    return { fontSize: 'md', lineHeight: 'comfortable' };
  }
}

export function saveReaderPrefs(prefs: ReaderPrefs): void {
  try {
    localStorage.setItem(KEYS.READER_PREFS, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function getGistConfig(): { token: string; gistId: string; lastSyncAt: string } {
  try {
    return {
      token: localStorage.getItem(KEYS.GIST_TOKEN) || '',
      gistId: localStorage.getItem(KEYS.GIST_ID) || '',
      lastSyncAt: localStorage.getItem(KEYS.LAST_SYNC_AT) || '',
    };
  } catch {
    return { token: '', gistId: '', lastSyncAt: '' };
  }
}

export function saveGistConfig(cfg: { token?: string; gistId?: string; lastSyncAt?: string }): void {
  try {
    if (cfg.token !== undefined) localStorage.setItem(KEYS.GIST_TOKEN, cfg.token);
    if (cfg.gistId !== undefined) localStorage.setItem(KEYS.GIST_ID, cfg.gistId);
    if (cfg.lastSyncAt !== undefined) localStorage.setItem(KEYS.LAST_SYNC_AT, cfg.lastSyncAt);
  } catch {
    // ignore
  }
}

export function clearGistConfig(): void {
  try {
    localStorage.removeItem(KEYS.GIST_TOKEN);
    localStorage.removeItem(KEYS.GIST_ID);
    localStorage.removeItem(KEYS.LAST_SYNC_AT);
  } catch {
    // ignore
  }
}
