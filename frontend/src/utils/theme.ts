export type ThemeMode = 'dark' | 'light' | 'system';

export const THEME_STORAGE_KEY = 'koda_api_theme';

export function getStoredTheme(): ThemeMode {
  const stored = localStorage.getItem(THEME_STORAGE_KEY) as ThemeMode | null;
  if (stored === 'dark' || stored === 'light' || stored === 'system') {
    return stored;
  }
  return 'system'; // default to system theme
}

export function applyTheme(theme: ThemeMode): void {
  const root = document.documentElement;
  let isDark = theme === 'dark';

  if (theme === 'system') {
    isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  if (isDark) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }

  localStorage.setItem(THEME_STORAGE_KEY, theme);
}

export function initTheme(): ThemeMode {
  const theme = getStoredTheme();
  applyTheme(theme);

  // Listen to system preference changes if in system mode
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    if (getStoredTheme() === 'system') {
      if (e.matches) {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    }
  });

  return theme;
}

export function toggleTheme(): ThemeMode {
  const root = document.documentElement;
  const isCurrentlyDark = root.classList.contains('dark');
  const nextTheme: ThemeMode = isCurrentlyDark ? 'light' : 'dark';
  applyTheme(nextTheme);
  return nextTheme;
}
