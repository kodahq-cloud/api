import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HelpModal } from './HelpModal';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../utils/i18n';

const renderHelp = (initialTab?: React.ComponentProps<typeof HelpModal>['initialTab']) =>
  render(
    <I18nProvider>
      <HelpModal isOpen onClose={() => {}} initialTab={initialTab} />
    </I18nProvider>
  );

describe('HelpModal localization', () => {
  beforeEach(() => localStorage.clear());

  it('renders English by default', () => {
    renderHelp('scripting');
    expect(screen.getByText('Koda API Documentation & Help')).toBeInTheDocument();
    expect(screen.getByText('Quick Start')).toBeInTheDocument();
    expect(screen.getByText('Pre-test Scripts (before the request)')).toBeInTheDocument();
  });

  it.each([
    ['id', 'Dokumentasi & Bantuan Koda API', 'Mulai Cepat', 'Script Pre-test (sebelum request)'],
    ['zh', 'Koda API 文档与帮助', '快速开始', 'Pre-test 脚本（请求之前）'],
    ['ja', 'Koda API ドキュメントとヘルプ', 'クイックスタート', 'Pre-test スクリプト（リクエスト前）'],
  ])('renders menu and content in %s', (lang, title, tab, topic) => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    renderHelp('scripting');
    expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.getByText(tab)).toBeInTheDocument();
    expect(screen.getByText(topic)).toBeInTheDocument();
  });
});
