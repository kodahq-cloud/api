import React, { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../utils/i18n';

export type HelpTab =
  | 'quickstart'
  | 'protocols'
  | 'environments'
  | 'importexport'
  | 'shortcuts'
  | 'faq';

interface HelpModalProps {
  isOpen: boolean;
  initialTab?: HelpTab;
  onClose: () => void;
}

interface HelpTopic {
  id: string;
  tab: HelpTab;
  title: string;
  summary: string;
  bullets?: string[];
  code?: string;
  keywords: string[];
}

const isMac =
  typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');

const modKey = isMac ? '⌘' : 'Ctrl';

const HELP_TABS: Array<{ id: HelpTab; label: string; icon: string }> = [
  { id: 'quickstart', label: 'Quick Start', icon: 'rocket_launch' },
  { id: 'protocols', label: 'Protocols & Requests', icon: 'http' },
  { id: 'environments', label: 'Environments & Variables', icon: 'tune' },
  { id: 'importexport', label: 'Import & Export', icon: 'import_export' },
  { id: 'shortcuts', label: 'Keyboard Shortcuts', icon: 'keyboard' },
  { id: 'faq', label: 'FAQ & Tips', icon: 'help' },
];

const HELP_TOPICS: HelpTopic[] = [
  {
    id: 'qs-overview',
    tab: 'quickstart',
    title: 'Getting Started with Koda API',
    summary:
      'Koda API is a Unified API Development, Mocking & Testing Suite for organizing, testing, and automating REST, GraphQL, gRPC, and WebSocket APIs.',
    bullets: [
      'Create or select a Project from Projects Overview to open the API Request Workspace.',
      'Use the left Activity Rail to switch between Collections, Request History, and Import & Export.',
      'Press ' + modKey + '+P anytime to open the Command Palette and jump quickly to any request or project.',
    ],
    keywords: ['start', 'overview', 'project', 'workspace', 'intro', 'koda', 'koda-api'],
  },
  {
    id: 'qs-guest',
    tab: 'quickstart',
    title: 'Guest Mode vs Signed-In Account',
    summary:
      'You can use Koda API immediately in Guest Mode without an account. All collections, requests, environments, and history are stored locally in SQLite.',
    bullets: [
      'Guest Mode works 100% offline with full support for REST, GraphQL, gRPC, WebSocket, Environments, Cookies, and Import/Export.',
      'Sign in with an account to enable Cloud Sync, Team Workspaces, Project Chat, and Member Invitations.',
    ],
    keywords: ['guest', 'offline', 'account', 'sync', 'sqlite', 'local'],
  },
  {
    id: 'qs-organize',
    tab: 'quickstart',
    title: 'Organizing Folders & Requests',
    summary:
      'Keep your API collections clean using nested folders, drag-and-drop ordering, and multi-select actions.',
    bullets: [
      'Click the + button in the sidebar or right-click any folder to create REST, GraphQL, gRPC, or WebSocket requests.',
      'Drag and drop requests or folders to reorder them or move items into another folder.',
      'Hold ' + modKey + ' (or Shift) to multi-select items, then right-click to batch move or batch delete.',
      'Unsaved edits show a yellow indicator dot on the tab. Press ' + modKey + '+S to save.',
    ],
    keywords: ['folder', 'drag', 'drop', 'multi-select', 'organize', 'save', 'tab'],
  },
  {
    id: 'proto-rest',
    tab: 'protocols',
    title: 'REST / HTTP Requests',
    summary:
      'Send GET, POST, PUT, PATCH, DELETE, HEAD, and OPTIONS requests with full control over query params, headers, auth, and body.',
    bullets: [
      'Params: Add URL query parameters interactively; they stay synced with the URL bar.',
      'Authorization: Supports Bearer Token, Basic Auth, API Key, and OAuth/custom headers.',
      'Body: Supports JSON (with CodeMirror syntax highlighting & formatting), Form Data, URL-Encoded, XML, and Raw text.',
      'Pre-request & Tests: Write JavaScript pre-request scripts and response assertions.',
    ],
    keywords: ['rest', 'http', 'get', 'post', 'put', 'delete', 'json', 'headers', 'auth', 'bearer'],
  },
  {
    id: 'proto-graphql',
    tab: 'protocols',
    title: 'GraphQL Requests',
    summary:
      'Write GraphQL queries and mutations alongside structured JSON variables.',
    bullets: [
      'Create a GraphQL request from the + menu or new tab protocol selector.',
      'Enter your GraphQL endpoint URL, write the query in the Query editor, and pass variables in the Variables JSON pane.',
    ],
    keywords: ['graphql', 'query', 'mutation', 'variables'],
  },
  {
    id: 'proto-grpc',
    tab: 'protocols',
    title: 'gRPC Requests',
    summary:
      'Invoke unary gRPC services with JSON payloads and metadata headers.',
    bullets: [
      'Configure your gRPC server host/port (e.g. localhost:50051) and select or load your .proto service & method.',
      'Send JSON request messages and inspect structured gRPC responses and status codes.',
    ],
    keywords: ['grpc', 'proto', 'protobuf', 'rpc'],
  },
  {
    id: 'proto-ws',
    tab: 'protocols',
    title: 'WebSocket Connections',
    summary:
      'Connect to ws:// or wss:// endpoints and exchange real-time messages.',
    bullets: [
      'Click Connect to open a live WebSocket session.',
      'Send text or JSON messages and monitor incoming/outgoing message logs in real time.',
    ],
    keywords: ['websocket', 'ws', 'wss', 'realtime', 'stream'],
  },
  {
    id: 'env-vars',
    tab: 'environments',
    title: 'Using Environments & {{variables}}',
    summary:
      'Define reusable variables (like base_url, token, api_key) per environment such as local, staging, or production.',
    bullets: [
      'Select the active environment from the dropdown at the top of the Request Sidebar.',
      'Click the tune icon next to the dropdown to create, edit, or delete environments and key-value variables.',
      'Reference any variable using double curly braces: {{base_url}}/users.',
      'Hover over any {{variable}} in the URL bar to preview its resolved value from the active environment.',
    ],
    code: '{{base_url}}/api/v1/users\nAuthorization: Bearer {{access_token}}',
    keywords: ['environment', 'variable', 'env', 'local', 'staging', 'production', 'hover'],
  },
  {
    id: 'env-cookies',
    tab: 'environments',
    title: 'Cookie Jar Management',
    summary:
      'Inspect, add, edit, or clear cookies stored across domains for your API requests.',
    bullets: [
      'Click the Cookie icon at the bottom of the left Activity Rail to open Cookies Management.',
      'Cookies received from Set-Cookie response headers are automatically stored and sent on matching subsequent requests.',
    ],
    keywords: ['cookie', 'jar', 'session', 'set-cookie'],
  },
  {
    id: 'ie-import',
    tab: 'importexport',
    title: 'Importing Postman Collections & cURL',
    summary:
      'Migrate existing collections or quick commands into Koda API in seconds.',
    bullets: [
      'Open the Import & Export tab from the left Activity Rail.',
      'Import Postman Collection (v2.1 JSON) to bring in folders, requests, headers, and bodies.',
      'Paste any cURL command into Import cURL to automatically convert it into a Koda API request.',
    ],
    code: "curl -X POST https://api.example.com/login \\\n  -H 'Content-Type: application/json' \\\n  -d '{\"email\":\"user@example.com\"}'",
    keywords: ['import', 'postman', 'curl', 'collection', 'migrate'],
  },
  {
    id: 'ie-export',
    tab: 'importexport',
    title: 'Exporting & Code Generation',
    summary:
      'Share collections or generate ready-to-run client code snippets from any request.',
    bullets: [
      'Use Export Collection in the Import & Export panel to export your project collection.',
      'Inside any request, open the Code Generator to copy snippets in cURL, Go, JavaScript (Fetch/Axios), Python, and more.',
    ],
    keywords: ['export', 'codegen', 'snippet', 'curl', 'go', 'python', 'javascript'],
  },
  {
    id: 'faq-shortcuts',
    tab: 'shortcuts',
    title: 'Essential Keyboard Shortcuts',
    summary: 'Speed up your daily API testing workflow with built-in shortcuts.',
    keywords: ['shortcut', 'hotkey', 'keyboard', 'ctrl', 'cmd'],
  },
  {
    id: 'faq-local-api',
    tab: 'faq',
    title: 'Testing Localhost & Private APIs',
    summary:
      'Koda API executes requests directly from the native desktop runtime, so there are no browser CORS restrictions.',
    bullets: [
      'You can call http://localhost:8080, internal LAN IPs, or self-hosted services without CORS errors.',
      'If a request fails to connect, verify the target server is running and check your active Environment {{base_url}}.',
    ],
    keywords: ['cors', 'localhost', 'private', 'connection', 'error', 'troubleshoot'],
  },
  {
    id: 'faq-layout',
    tab: 'faq',
    title: 'Customizing Workspace Layout & Theme',
    summary:
      'Adjust panes, sidebar width, and color theme to fit your screen.',
    bullets: [
      'Click the Splitscreen icon on the Activity Rail to switch between Side-by-Side and Top/Bottom request/response panes.',
      'Drag the splitter divider between Request and Response panes (double-click to reset).',
      'Click the Collapse Sidebar icon on the Activity Rail to maximize editor space.',
      'Press ' + modKey + '+Shift+L anytime to toggle Dark / Light theme.',
    ],
    keywords: ['layout', 'split', 'sidebar', 'resize', 'theme', 'dark', 'light'],
  },
];

const SHORTCUTS: Array<{ keys: string; description: string }> = [
  { keys: `${modKey} + Enter`, description: 'Send / Execute active request' },
  { keys: `${modKey} + S`, description: 'Save active request changes' },
  { keys: `${modKey} + P`, description: 'Open Command Palette (Search projects & requests)' },
  { keys: `${modKey} + D`, description: 'Duplicate selected request or folder' },
  { keys: `${modKey} + E`, description: 'Rename selected request or folder' },
  { keys: isMac ? '⌘ + Backspace' : 'Delete', description: 'Delete selected request(s) or folder(s)' },
  { keys: `${modKey} + Shift + L`, description: 'Toggle Dark / Light theme' },
  { keys: 'ESC', description: 'Close active modal, dropdown, or inline rename' },
];

export const HelpModal: React.FC<HelpModalProps> = ({
  isOpen,
  initialTab = 'quickstart',
  onClose,
}) => {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<HelpTab>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(true);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const filteredTopics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return HELP_TOPICS.filter((topic) => topic.tab === activeTab);
    }
    return HELP_TOPICS.filter(
      (topic) =>
        topic.title.toLowerCase().includes(q) ||
        topic.summary.toLowerCase().includes(q) ||
        topic.keywords.some((k) => k.toLowerCase().includes(q)) ||
        topic.bullets?.some((b) => b.toLowerCase().includes(q))
    );
  }, [activeTab, searchQuery]);

  if (!isOpen) return null;

  return (
    <div
      className={`fixed inset-x-0 bottom-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs select-none animate-fade-in ${
        isFullscreen ? 'top-12 p-0' : 'top-0 p-4'
      }`}
      onClick={onClose}
    >
      <div
        className={`bg-background text-on-surface overflow-hidden flex flex-col ${
          isFullscreen
            ? 'w-full h-full rounded-none border-0'
            : 'w-[90vw] max-w-5xl h-[80vh] max-h-[80vh] rounded-2xl border border-outline-variant shadow-2xl animate-scale-up'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <header className="h-14 border-b border-outline-variant bg-surface-container-low px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
              <span className="material-symbols-outlined text-[19px]">menu_book</span>
            </div>
            <div>
              <h1 className="font-headline-sm text-sm font-bold text-on-surface">
                {t('help.title', 'Koda API Documentation & Help')}
              </h1>
              <p className="text-[11px] text-on-surface-variant">
                {t('help.subtitle', 'Guides, shortcuts, and tips for API testing in Koda API')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative hidden sm:block w-64">
              <span className="material-symbols-outlined text-[16px] text-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
                search
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('help.searchPlaceholder', 'Search help topics...')}
                className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-surface-container border border-outline-variant focus:border-primary text-xs text-on-surface outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface cursor-pointer"
                  aria-label="Clear help search"
                >
                  <span className="material-symbols-outlined text-[14px]">close</span>
                </button>
              )}
            </div>

            <span className="hidden md:inline-block text-[11px] text-on-surface-variant font-mono bg-surface-container px-2 py-0.5 rounded border border-outline-variant">
              {t('common.escToClose', 'ESC to close')}
            </span>

            <button
              type="button"
              onClick={() => setIsFullscreen((prev) => !prev)}
              className="w-8 h-8 rounded-lg border border-outline-variant hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface transition-colors flex items-center justify-center cursor-pointer"
              title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
              aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            >
              <span className="material-symbols-outlined text-[18px]">
                {isFullscreen ? 'fullscreen_exit' : 'fullscreen'}
              </span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg border border-outline-variant hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface transition-colors flex items-center justify-center cursor-pointer"
              title="Close Help (Esc)"
              aria-label="Close Help"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 flex overflow-hidden">
          {/* Sidebar Navigation */}
          <aside className="w-60 border-r border-outline-variant bg-surface-container-low p-3 space-y-1 shrink-0 overflow-y-auto">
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
                  <span className="material-symbols-outlined text-[18px]">{tab.icon}</span>
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </aside>

          {/* Content Area */}
          <main className="flex-1 overflow-y-auto p-6 bg-background">
            <div className="max-w-3xl mx-auto space-y-5">
              {searchQuery.trim() && (
                <div className="text-xs text-on-surface-variant">
                  Showing {filteredTopics.length} result{filteredTopics.length === 1 ? '' : 's'} for{' '}
                  <span className="font-semibold text-on-surface">"{searchQuery}"</span>
                </div>
              )}

              {filteredTopics.length === 0 ? (
                <div className="p-8 rounded-2xl bg-surface-container border border-outline-variant text-center space-y-2">
                  <span className="material-symbols-outlined text-[32px] text-on-surface-variant/60">
                    search_off
                  </span>
                  <p className="text-sm font-semibold text-on-surface">No matching help topics</p>
                  <p className="text-xs text-on-surface-variant">
                    Try another keyword like REST, GraphQL, environment, cURL, or shortcut.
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
                            <span className="material-symbols-outlined text-[14px] text-primary mt-0.5 shrink-0">
                              arrow_right
                            </span>
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {topic.code && (
                      <pre className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant text-[11px] font-mono text-on-surface overflow-x-auto select-text">
                        {topic.code}
                      </pre>
                    )}

                    {topic.id === 'faq-shortcuts' && (
                      <div className="divide-y divide-outline-variant/50 border border-outline-variant rounded-xl overflow-hidden bg-surface-container-lowest mt-2">
                        {SHORTCUTS.map((s) => (
                          <div
                            key={s.keys}
                            className="flex items-center justify-between gap-4 px-3.5 py-2 text-xs"
                          >
                            <span className="text-on-surface-variant">{s.description}</span>
                            <kbd className="px-2 py-0.5 rounded bg-surface-container-high border border-outline-variant font-mono text-[11px] text-on-surface shrink-0">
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
      </div>
    </div>
  );
};
