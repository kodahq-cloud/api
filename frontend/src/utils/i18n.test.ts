import { describe, it, expect, beforeEach } from 'vitest';
import {
  SUPPORTED_LANGUAGES,
  LANGUAGE_STORAGE_KEY,
  getStoredLanguage,
  translate,
  Language,
} from './i18n';

describe('i18n Utility', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('provides the 4 supported languages with English as default', () => {
    expect(SUPPORTED_LANGUAGES).toHaveLength(4);
    const codes = SUPPORTED_LANGUAGES.map((l) => l.code);
    expect(codes).toContain('en');
    expect(codes).toContain('id');
    expect(codes).toContain('zh');
    expect(codes).toContain('ja');

    expect(getStoredLanguage()).toBe('en');
  });

  it('reads stored language from localStorage', () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'id');
    expect(getStoredLanguage()).toBe('id');

    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'zh');
    expect(getStoredLanguage()).toBe('zh');

    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'ja');
    expect(getStoredLanguage()).toBe('ja');

    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'invalid');
    expect(getStoredLanguage()).toBe('en');
  });

  it('translates common keys across all 4 languages', () => {
    // English
    expect(translate('nav.workspace', 'en')).toBe('Workspace');
    expect(translate('nav.projects', 'en')).toBe('Projects');
    expect(translate('settings.title', 'en')).toBe('Settings');
    expect(translate('projects.createNew', 'en')).toBe('Create New Project');

    // Indonesian
    expect(translate('nav.workspace', 'id')).toBe('Ruang Kerja');
    expect(translate('nav.projects', 'id')).toBe('Proyek');
    expect(translate('settings.title', 'id')).toBe('Pengaturan');
    expect(translate('projects.createNew', 'id')).toBe('Buat Proyek Baru');

    // Chinese
    expect(translate('nav.workspace', 'zh')).toBe('工作区');
    expect(translate('nav.projects', 'zh')).toBe('项目');
    expect(translate('settings.title', 'zh')).toBe('设置');
    expect(translate('projects.createNew', 'zh')).toBe('创建新项目');

    // Japanese
    expect(translate('nav.workspace', 'ja')).toBe('ワークスペース');
    expect(translate('nav.projects', 'ja')).toBe('プロジェクト');
    expect(translate('settings.title', 'ja')).toBe('設定');
    expect(translate('projects.createNew', 'ja')).toBe('新規プロジェクト作成');
  });

  it('falls back to key or default when key is missing', () => {
    expect(translate('non.existent.key', 'en', 'Fallback Text')).toBe('Fallback Text');
    expect(translate('non.existent.key', 'en')).toBe('non.existent.key');
  });
});
