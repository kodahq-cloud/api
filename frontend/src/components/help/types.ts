export type HelpTab =
  | 'quickstart'
  | 'protocols'
  | 'environments'
  | 'scripting'
  | 'mock'
  | 'importexport'
  | 'shortcuts'
  | 'faq';

export type HelpTopicId =
  | 'qs-overview'
  | 'qs-guest'
  | 'qs-organize'
  | 'proto-rest'
  | 'proto-graphql'
  | 'proto-grpc'
  | 'proto-ws'
  | 'env-vars'
  | 'env-cookies'
  | 'script-pretest'
  | 'script-tests'
  | 'script-expect'
  | 'script-sendrequest'
  | 'script-utils'
  | 'mock-setup'
  | 'mock-server'
  | 'ie-import'
  | 'ie-export'
  | 'faq-shortcuts'
  | 'faq-local-api'
  | 'faq-layout';

export type HelpShortcutId =
  | 'send'
  | 'save'
  | 'palette'
  | 'duplicate'
  | 'rename'
  | 'delete'
  | 'theme'
  | 'escape';

export interface HelpTopicText {
  title: string;
  summary: string;
  bullets?: string[];
}

/** All translatable text of the Help modal for one language. */
export interface HelpLocale {
  ui: {
    title: string;
    subtitle: string;
    searchPlaceholder: string;
    escToClose: string;
    fullscreen: string;
    exitFullscreen: string;
    close: string;
    clearSearch: string;
    results: (count: number) => string;
    noResults: string;
    noResultsHint: string;
  };
  tabs: Record<HelpTab, string>;
  topics: Record<HelpTopicId, HelpTopicText>;
  shortcuts: Record<HelpShortcutId, string>;
}

/** Builds a locale; `mod` is the platform modifier key label (Ctrl or ⌘). */
export type HelpLocaleFactory = (mod: string) => HelpLocale;
