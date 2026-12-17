import type {
  ContentWidthMode,
  FontSizeKey,
  LineHeightKey,
  ReaderFontFamily,
  ReaderPrefs,
  ThemeId,
  ThemeMode,
  UserPreferences,
} from '../types';

const KEYS = {
  THEME: 'abbas_theme_v1',
  READER_PREFS: 'abbas_reader_prefs_v1',
  USER_PREFS_V2: 'abbas_user_prefs_v2',
  GIST_TOKEN: 'abbas_gist_token_v1',
  GIST_ID: 'abbas_gist_id_v1',
  LAST_SYNC_AT: 'abbas_last_sync_at_v1',
};

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  theme: 'warm',
  lastLightTheme: 'warm',
  lastDarkTheme: 'dark',
  fontFamily: 'vazirmatn',
  fontSize: 'md',
  lineHeight: 'comfortable',
  contentWidth: 'full',
  defaultTocOpen: true,
  showPomodoro: true,
  pomodoroFocusMins: 25,
  pomodoroBreakMins: 5,
  pomodoroSound: true,
  updatedAt: '1970-01-01T00:00:00.000Z',
};

const VALID_THEMES = new Set<ThemeId>(['warm', 'light', 'dark', 'oled']);
const VALID_FONTS = new Set<ReaderFontFamily>(['vazirmatn', 'bnazanin']);
const VALID_FONT_SIZES = new Set<FontSizeKey>(['sm', 'md', 'lg', 'xl']);
const VALID_LINE_HEIGHTS = new Set<LineHeightKey>(['compact', 'comfortable', 'relaxed']);
const VALID_WIDTHS = new Set<ContentWidthMode>(['standard', 'wide', 'full']);

export function isDarkTheme(theme: ThemeId): boolean {
  return theme === 'dark' || theme === 'oled';
}

export function sanitizeUserPreferences(raw: Partial<UserPreferences> | null | undefined): UserPreferences {
  const src = raw || {};
  const theme: ThemeId = VALID_THEMES.has(src.theme as ThemeId)
    ? (src.theme as ThemeId)
    : DEFAULT_USER_PREFERENCES.theme;

  const lastLightTheme: 'warm' | 'light' =
    src.lastLightTheme === 'light' || src.lastLightTheme === 'warm'
      ? src.lastLightTheme
      : theme === 'light'
        ? 'light'
        : 'warm';

  const lastDarkTheme: 'dark' | 'oled' =
    src.lastDarkTheme === 'oled' || src.lastDarkTheme === 'dark'
      ? src.lastDarkTheme
      : theme === 'oled'
        ? 'oled'
        : 'dark';

  const focusNum = Number(src.pomodoroFocusMins);
  const breakNum = Number(src.pomodoroBreakMins);

  return {
    theme,
    lastLightTheme,
    lastDarkTheme,
    fontFamily: VALID_FONTS.has(src.fontFamily as ReaderFontFamily)
      ? (src.fontFamily as ReaderFontFamily)
      : DEFAULT_USER_PREFERENCES.fontFamily,
    fontSize: VALID_FONT_SIZES.has(src.fontSize as FontSizeKey)
      ? (src.fontSize as FontSizeKey)
      : DEFAULT_USER_PREFERENCES.fontSize,
    lineHeight: VALID_LINE_HEIGHTS.has(src.lineHeight as LineHeightKey)
      ? (src.lineHeight as LineHeightKey)
      : DEFAULT_USER_PREFERENCES.lineHeight,
    contentWidth: VALID_WIDTHS.has(src.contentWidth as ContentWidthMode)
      ? (src.contentWidth as ContentWidthMode)
      : DEFAULT_USER_PREFERENCES.contentWidth,
    defaultTocOpen:
      typeof src.defaultTocOpen === 'boolean'
        ? src.defaultTocOpen
        : DEFAULT_USER_PREFERENCES.defaultTocOpen,
    showPomodoro:
      typeof src.showPomodoro === 'boolean'
        ? src.showPomodoro
        : DEFAULT_USER_PREFERENCES.showPomodoro,
    pomodoroFocusMins:
      Number.isFinite(focusNum) && focusNum >= 1 && focusNum <= 120
        ? Math.round(focusNum)
        : DEFAULT_USER_PREFERENCES.pomodoroFocusMins,
    pomodoroBreakMins:
      Number.isFinite(breakNum) && breakNum >= 1 && breakNum <= 45
        ? Math.round(breakNum)
        : DEFAULT_USER_PREFERENCES.pomodoroBreakMins,
    pomodoroSound:
      typeof src.pomodoroSound === 'boolean'
        ? src.pomodoroSound
        : DEFAULT_USER_PREFERENCES.pomodoroSound,
    updatedAt: typeof src.updatedAt === 'string' && src.updatedAt ? src.updatedAt : DEFAULT_USER_PREFERENCES.updatedAt,
  };
}

export function loadLocalUserPreferences(): UserPreferences {
  try {
    const rawV2 = localStorage.getItem(KEYS.USER_PREFS_V2);
    if (rawV2) {
      return sanitizeUserPreferences(JSON.parse(rawV2) as Partial<UserPreferences>);
    }

    // Migrate legacy v1 theme & reader prefs gracefully
    const legacyTheme = localStorage.getItem(KEYS.THEME);
    const legacyReader = JSON.parse(localStorage.getItem(KEYS.READER_PREFS) || '{}') as Partial<ReaderPrefs>;
    const migrated: Partial<UserPreferences> = {
      theme: legacyTheme === 'dark' ? 'dark' : 'warm',
      fontSize: legacyReader.fontSize,
      lineHeight: legacyReader.lineHeight,
    };
    return sanitizeUserPreferences(migrated);
  } catch {
    return { ...DEFAULT_USER_PREFERENCES };
  }
}

export function saveLocalUserPreferences(prefs: UserPreferences): void {
  try {
    localStorage.setItem(KEYS.USER_PREFS_V2, JSON.stringify(prefs));
    localStorage.setItem(KEYS.THEME, isDarkTheme(prefs.theme) ? 'dark' : 'light');
  } catch {
    // ignore storage access errors
  }
}

export function getSavedTheme(): ThemeMode {
  return loadLocalUserPreferences().theme;
}

export function saveTheme(theme: ThemeMode): void {
  const curr = loadLocalUserPreferences();
  saveLocalUserPreferences(sanitizeUserPreferences({ ...curr, theme, updatedAt: new Date().toISOString() }));
}

export function getReaderPrefs(): ReaderPrefs {
  const p = loadLocalUserPreferences();
  return { fontSize: p.fontSize, lineHeight: p.lineHeight };
}

export function saveReaderPrefs(prefs: ReaderPrefs): void {
  const curr = loadLocalUserPreferences();
  saveLocalUserPreferences(
    sanitizeUserPreferences({
      ...curr,
      fontSize: prefs.fontSize,
      lineHeight: prefs.lineHeight,
      updatedAt: new Date().toISOString(),
    })
  );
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
