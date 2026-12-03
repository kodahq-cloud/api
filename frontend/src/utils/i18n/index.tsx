import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { Language, LanguageOption, SUPPORTED_LANGUAGES, LANGUAGE_STORAGE_KEY } from './types';
import { en } from './en';
import { id } from './id';
import { zh } from './zh';
import { ja } from './ja';

export * from './types';
export { en, id, zh, ja };

export const translations: Record<Language, Record<string, string>> = {
  en,
  id,
  zh,
  ja,
};

export function getStoredLanguage(): Language {
  const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY) as Language | null;
  if (stored === 'en' || stored === 'id' || stored === 'zh' || stored === 'ja') {
    return stored;
  }
  return 'en'; // default to English
}

export function translate(key: string, lang: Language = getStoredLanguage(), fallback?: string): string {
  const dict = translations[lang] || translations.en;
  if (dict && dict[key]) {
    return dict[key];
  }
  const fallbackDict = translations.en;
  if (fallbackDict && fallbackDict[key]) {
    return fallbackDict[key];
  }
  return fallback || key;
}

interface I18nContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: string, fallback?: string) => string;
}

const I18nContext = createContext<I18nContextType>({
  language: 'en',
  setLanguage: (lang: Language) => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    document.documentElement.setAttribute('lang', lang);
  },
  t: (key: string, fallback?: string) => translate(key, getStoredLanguage(), fallback),
});

export const I18nProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<Language>(getStoredLanguage());

  const setLanguage = (lang: Language) => {
    setLanguageState(lang);
    localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    document.documentElement.setAttribute('lang', lang);
  };

  useEffect(() => {
    document.documentElement.setAttribute('lang', language);
  }, [language]);

  const t = (key: string, fallback?: string) => {
    return translate(key, language, fallback);
  };

  return (
    <I18nContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </I18nContext.Provider>
  );
};

export const useI18n = () => useContext(I18nContext);
