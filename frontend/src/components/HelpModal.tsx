import React, { useEffect, useMemo, useState } from 'react';
import { Button, Dialog, DialogDescription, DialogHeader, DialogTitle, Input } from '../../../../core/ui';
import { useI18n } from '../utils/i18n';

import { HELP_TABS, HELP_TOPICS, HelpTab, getHelpLocale, getHelpShortcuts } from './help';

export type { HelpTab } from './help';

interface HelpModalProps {
  isOpen: boolean;
  initialTab?: HelpTab;
  onClose: () => void;
}

const isMac =
  typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');

const modKey = isMac ? '⌘' : 'Ctrl';

const SHORTCUTS = getHelpShortcuts(isMac);

export const HelpModal: React.FC<HelpModalProps> = ({
  isOpen,
  initialTab = 'quickstart',
  onClose,
}) => {
  const { language } = useI18n();
  const L = useMemo(() => getHelpLocale(language, modKey), [language]);
  const topics = useMemo(
    () => HELP_TOPICS.map((topic) => ({ ...topic, ...L.topics[topic.id] })),
    [L]
  );
  const [activeTab, setActiveTab] = useState<HelpTab>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(true);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  const filteredTopics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return topics.filter((topic) => topic.tab === activeTab);
    }
    return topics.filter(
      (topic) =>
        topic.title.toLowerCase().includes(q) ||
        topic.summary.toLowerCase().includes(q) ||
        topic.keywords.some((k) => k.toLowerCase().includes(q)) ||
        topic.bullets?.some((b) => b.toLowerCase().includes(q))
    );
  }, [activeTab, searchQuery, topics]);

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      overlayClassName={`z-50 bg-black/70 backdrop-blur-xs select-none animate-fade-in ${
        isFullscreen ? 'p-0' : 'p-4'
      }`}
      className={`bg-background text-on-surface ${
        isFullscreen
          ? 'w-full max-w-none h-full max-h-none rounded-none border-0 shadow-none'
          : 'w-[90vw] max-w-5xl h-[80vh] max-h-[80vh] rounded-2xl border-outline-variant shadow-2xl animate-scale-up'
      }`}
    >
      {/* Header */}
      <DialogHeader className="h-14 border-outline-variant bg-surface-container-low px-6 py-0 gap-4">
        <div className="flex items-center gap-3">
          <div className="size-8 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
            <span className="material-symbols-outlined text-xl">menu_book</span>
          </div>
          <div>
            <DialogTitle className="font-headline-sm text-sm font-bold text-on-surface">
              {L.ui.title}
            </DialogTitle>
            <DialogDescription className="text-label text-on-surface-variant mt-0">
              {L.ui.subtitle}
            </DialogDescription>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative hidden sm:block w-64">
            <span className="material-symbols-outlined text-base text-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none z-10">
              search
            </span>
            <Input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={L.ui.searchPlaceholder}
              className="pl-8 pr-7 py-1.5 rounded-xl bg-surface-container border-outline-variant focus:border-primary text-on-surface"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface cursor-pointer"
                aria-label={L.ui.clearSearch}
              >
                <span className="material-symbols-outlined text-sm">close</span>
              </button>
            )}
          </div>

          <span className="hidden md:inline-block text-label text-on-surface-variant font-mono bg-surface-container px-2 py-0.5 rounded border border-outline-variant">
            {L.ui.escToClose}
          </span>

          <Button
            variant="outline"
            size="icon"
            onClick={() => setIsFullscreen((prev) => !prev)}
            className="border-outline-variant hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface"
            title={isFullscreen ? L.ui.exitFullscreen : L.ui.fullscreen}
            aria-label={isFullscreen ? L.ui.exitFullscreen : L.ui.fullscreen}
          >
            <span className="material-symbols-outlined text-lg">
              {isFullscreen ? 'fullscreen_exit' : 'fullscreen'}
            </span>
          </Button>

          <Button
            variant="outline"
            size="icon"
            onClick={onClose}
            className="border-outline-variant hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface"
            title={L.ui.close}
            aria-label={L.ui.close}
          >
            <span className="material-symbols-outlined text-xl">close</span>
          </Button>
        </div>
      </DialogHeader>

        {/* Body */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
          {/* Sidebar Navigation */}
          <aside className="w-full md:w-60 border-b md:border-b-0 md:border-r border-outline-variant bg-surface-container-low p-2 md:p-3 flex flex-row md:flex-col gap-1 shrink-0 overflow-x-auto md:overflow-y-auto">
            {HELP_TABS.map((tab) => {
              const isActive = !searchQuery.trim() && activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveTab(tab.id);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs transition-all cursor-pointer text-left ${
                    isActive
                      ? 'bg-primary/10 text-primary font-semibold border border-primary/20 shadow-xs'
                      : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
                  }`}
                >
                  <span className="material-symbols-outlined text-lg">{tab.icon}</span>
                  <span className="truncate">{L.tabs[tab.id]}</span>
                </button>
              );
            })}
          </aside>

          {/* Content Area */}
          <main className="flex-1 overflow-y-auto p-6 bg-background">
            <div className="max-w-3xl mx-auto space-y-5">
              {searchQuery.trim() && (
                <div className="text-xs text-on-surface-variant">
                  {L.ui.results(filteredTopics.length)}{' '}
                  <span className="font-semibold text-on-surface">"{searchQuery}"</span>
                </div>
              )}

              {filteredTopics.length === 0 ? (
                <div className="p-8 rounded-2xl bg-surface-container border border-outline-variant text-center space-y-2">
                  <span className="material-symbols-outlined text-icon-2xl text-on-surface-variant/60">
                    search_off
                  </span>
                  <p className="text-sm font-semibold text-on-surface">{L.ui.noResults}</p>
                  <p className="text-xs text-on-surface-variant">
                    {L.ui.noResultsHint}
                  </p>
                </div>
              ) : (
                filteredTopics.map((topic) => (
                  <section
                    key={topic.id}
                    className="p-5 rounded-2xl bg-surface-container border border-outline-variant space-y-3"
                  >
                    <h2 className="text-sm font-bold text-on-surface">{topic.title}</h2>
                    <p className="text-xs text-on-surface-variant leading-relaxed">{topic.summary}</p>

                    {topic.bullets && topic.bullets.length > 0 && (
                      <ul className="space-y-1.5 pt-1">
                        {topic.bullets.map((item, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-2 text-xs text-on-surface/90 leading-relaxed"
                          >
                            <span className="material-symbols-outlined text-sm text-primary mt-0.5 shrink-0">
                              arrow_right
                            </span>
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {topic.code && (
                      <pre className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant text-label font-mono text-on-surface overflow-x-auto select-text">
                        {topic.code}
                      </pre>
                    )}

                    {topic.id === 'faq-shortcuts' && (
                      <div className="divide-y divide-outline-variant/50 border border-outline-variant rounded-xl overflow-hidden bg-surface-container-lowest mt-2">
                        {SHORTCUTS.map((s) => (
                          <div
                            key={s.id}
                            className="flex items-center justify-between gap-4 px-3.5 py-2 text-xs"
                          >
                            <span className="text-on-surface-variant">{L.shortcuts[s.id]}</span>
                            <kbd className="px-2 py-0.5 rounded bg-surface-container-high border border-outline-variant font-mono text-label text-on-surface shrink-0">
                              {s.keys}
                            </kbd>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                ))
              )}
            </div>
          </main>
        </div>
    </Dialog>
  );
};
