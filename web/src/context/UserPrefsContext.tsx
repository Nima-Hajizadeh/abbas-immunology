import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ThemeId, UserPreferences } from '../types';
import { getUserPrefsDb, saveUserPrefsDb } from '../db/appDb';
import {
  DEFAULT_USER_PREFERENCES,
  isDarkTheme,
  loadLocalUserPreferences,
  sanitizeUserPreferences,
  saveLocalUserPreferences,
} from '../utils/prefs';

const THEME_META_COLOR: Record<ThemeId, string> = {
  warm: '#FAF9F6',
  light: '#F8FAFC',
  dark: '#0F1216',
  oled: '#000000',
};

function applyPreferencesToDom(prefs: UserPreferences): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', prefs.theme);
  root.setAttribute('data-font', prefs.fontFamily);
  if (isDarkTheme(prefs.theme)) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', THEME_META_COLOR[prefs.theme] || '#FAF9F6');
  }
}

interface UserPrefsContextValue {
  prefs: UserPreferences;
  isDark: boolean;
  updatePrefs: (patch: Partial<UserPreferences>) => void;
  setTheme: (theme: ThemeId) => void;
  toggleLightDark: () => void;
  resetPrefs: () => void;
}

const UserPrefsContext = createContext<UserPrefsContextValue | null>(null);

export function UserPrefsProvider({ children }: { children: React.ReactNode }) {
  const [prefs, setPrefs] = useState<UserPreferences>(() => {
    const initial = loadLocalUserPreferences();
    applyPreferencesToDom(initial);
    return initial;
  });

  // Hydrate from IndexedDB if Dexie holds a newer synced preference record
  useEffect(() => {
    let alive = true;
    void getUserPrefsDb().then((rec) => {
      if (!alive || !rec?.value) return;
      const dbPrefs = sanitizeUserPreferences({ ...rec.value, updatedAt: rec.updatedAt });
      setPrefs((curr) => {
        const dbTime = new Date(dbPrefs.updatedAt).getTime() || 0;
        const localTime = new Date(curr.updatedAt).getTime() || 0;
        if (dbTime > localTime) {
          saveLocalUserPreferences(dbPrefs);
          applyPreferencesToDom(dbPrefs);
          return dbPrefs;
        }
        return curr;
      });
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    applyPreferencesToDom(prefs);
  }, [prefs]);

  const updatePrefs = useCallback((patch: Partial<UserPreferences>) => {
    setPrefs((curr) => {
      const now = new Date().toISOString();
      const nextTheme = patch.theme ?? curr.theme;
      const nextLastLight =
        patch.lastLightTheme ??
        (nextTheme === 'warm' || nextTheme === 'light' ? nextTheme : curr.lastLightTheme);
      const nextLastDark =
        patch.lastDarkTheme ??
        (nextTheme === 'dark' || nextTheme === 'oled' ? nextTheme : curr.lastDarkTheme);

      const next = sanitizeUserPreferences({
        ...curr,
        ...patch,
        lastLightTheme: nextLastLight,
        lastDarkTheme: nextLastDark,
        updatedAt: now,
      });
      saveLocalUserPreferences(next);
      void saveUserPrefsDb(next);
      return next;
    });
  }, []);

  const setTheme = useCallback(
    (theme: ThemeId) => {
      updatePrefs({ theme });
    },
    [updatePrefs]
  );

  const toggleLightDark = useCallback(() => {
    setPrefs((curr) => {
      const now = new Date().toISOString();
      const nextTheme: ThemeId = isDarkTheme(curr.theme)
        ? curr.lastLightTheme || 'warm'
        : curr.lastDarkTheme || 'dark';
      const next = sanitizeUserPreferences({
        ...curr,
        theme: nextTheme,
        updatedAt: now,
      });
      saveLocalUserPreferences(next);
      void saveUserPrefsDb(next);
      return next;
    });
  }, []);

  const resetPrefs = useCallback(() => {
    const next = sanitizeUserPreferences({
      ...DEFAULT_USER_PREFERENCES,
      updatedAt: new Date().toISOString(),
    });
    setPrefs(next);
    saveLocalUserPreferences(next);
    void saveUserPrefsDb(next);
  }, []);

  return (
    <UserPrefsContext.Provider
      value={{
        prefs,
        isDark: isDarkTheme(prefs.theme),
        updatePrefs,
        setTheme,
        toggleLightDark,
        resetPrefs,
      }}
    >
      {children}
    </UserPrefsContext.Provider>
  );
}

export function useUserPrefs(): UserPrefsContextValue {
  const ctx = useContext(UserPrefsContext);
  if (!ctx) {
    throw new Error('useUserPrefs must be used inside UserPrefsProvider');
  }
  return ctx;
}
