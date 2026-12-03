import React, { useState, useEffect, useRef } from 'react';
import { LocalWorkspace, LocalProject } from '../types/workspace';
import { TabType } from './Sidebar';
import { SettingsTabType } from './SettingsModal';
import { useI18n } from '../utils/i18n';

export interface CommandItem {
  id: string;
  title: string;
  category: 'Navigation' | 'Workspaces' | 'Projects' | 'Actions';
  icon: string;
  subtitle?: string;
  badge?: string;
  onSelect: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  workspaces: LocalWorkspace[];
  currentWorkspaceId: string;
  onSelectWorkspace: (ws: LocalWorkspace) => void;
  projects: LocalProject[];
  onSelectProject?: (project: LocalProject) => void;
  onSelectTab: (tab: TabType) => void;
  onOpenSettings: (tab?: SettingsTabType) => void;
  onOpenCreateProject?: () => void;
  onOpenCreateWorkspace?: () => void;
  onTriggerSync?: () => void;
  onToggleTheme?: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  workspaces,
  currentWorkspaceId,
  onSelectWorkspace,
  projects,
  onSelectProject,
  onSelectTab,
  onOpenSettings,

  onOpenCreateProject,
  onOpenCreateWorkspace,
  onTriggerSync,
  onToggleTheme,
}) => {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Focus input when opened
  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    }
  }, [isOpen]);

  // Build items list
  const allItems: CommandItem[] = [
    // 1. Navigation items
    {
      id: 'nav-projects',
      title: 'Projects Overview',
      subtitle: 'View and manage all workspace API projects',
      category: 'Navigation',
      icon: 'folder',
      onSelect: () => {
        onSelectTab('projects');
        onClose();
      },
    },
    {
      id: 'nav-workspace',
      title: 'Workspace & Teams',
      subtitle: 'Manage team members, roles and invitations',
      category: 'Navigation',
      icon: 'group',
      onSelect: () => {
        onSelectTab('workspace');
        onClose();
      },
    },
    {
      id: 'nav-invoices',
      title: 'Invoices & Billing',
      subtitle: 'View subscription billing and invoice history',
      category: 'Navigation',
      icon: 'receipt_long',
      onSelect: () => {
        onSelectTab('invoices');
        onClose();
      },
    },
    {
      id: 'settings-appearance',
      title: 'Settings: Appearance',
      subtitle: 'Customize theme (Dark, Light, System) and display',
      category: 'Navigation',
      icon: 'palette',
      onSelect: () => {
        onOpenSettings('appearance');
        onClose();
      },
    },
    {
      id: 'settings-users',
      title: 'Settings: User Profile & Security',
      subtitle: 'Edit display name, change email, and update password',
      category: 'Navigation',
      icon: 'person',
      onSelect: () => {
        onOpenSettings('users');
        onClose();
      },
    },
    {
      id: 'settings-about',
      title: 'Settings: About Koda API',
      subtitle: 'Application details, version and security information',
      category: 'Navigation',
      icon: 'info',
      onSelect: () => {
        onOpenSettings('about');
        onClose();
      },
    },

    // 2. Quick Actions
    ...(onToggleTheme
      ? [
          {
            id: 'action-toggle-theme',
            title: 'Toggle Dark / Light Theme',
            subtitle: 'Switch application color theme mode',
            category: 'Actions' as const,
            icon: 'lightbulb',
            onSelect: () => {
              onToggleTheme();
              onClose();
            },
          },
        ]
      : []),
    ...(onTriggerSync
      ? [
          {
            id: 'action-sync',
            title: 'Sync with Cloud Server',
            subtitle: 'Push local mutations and pull latest workspace updates',
            category: 'Actions' as const,
            icon: 'sync',
            onSelect: () => {
              onTriggerSync();
              onClose();
            },
          },
        ]
      : []),
    ...(onOpenCreateProject
      ? [
          {
            id: 'action-new-project',
            title: 'Create New Project',
            subtitle: 'Add a new API collection project to this workspace',
            category: 'Actions' as const,
            icon: 'add_circle',
            onSelect: () => {
              onOpenCreateProject();
              onClose();
            },
          },
        ]
      : []),
    ...(onOpenCreateWorkspace
      ? [
          {
            id: 'action-new-workspace',
            title: 'Create New Workspace',
            subtitle: 'Initialize a new encrypted collaborative workspace',
            category: 'Actions' as const,
            icon: 'domain_add',
            onSelect: () => {
              onOpenCreateWorkspace();
              onClose();
            },
          },
        ]
      : []),

    // 3. Workspaces
    ...workspaces.map((ws) => ({
      id: `ws-${ws.id}`,
      title: ws.name,
      subtitle: `Switch to workspace (${ws.role})`,
      category: 'Workspaces' as const,
      icon: 'domain',
      badge: ws.id === currentWorkspaceId ? 'Active' : undefined,
      onSelect: () => {
        onSelectWorkspace(ws);
        onClose();
      },
    })),

    // 4. Projects
    ...projects.map((proj) => ({
      id: `proj-${proj.id}`,
      title: proj.name,
      subtitle: proj.description || 'API Project',
      category: 'Projects' as const,
      icon: 'folder_open',
      onSelect: () => {
        if (onSelectProject) {
          onSelectProject(proj);
        } else {
          onSelectTab('projects');
        }
        onClose();
      },
    })),
  ];


  // Filter based on query
  const filteredItems = allItems.filter((item) => {
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      item.title.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      (item.subtitle && item.subtitle.toLowerCase().includes(q))
    );
  });

  // Handle keyboard arrow navigation & enter
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % (filteredItems.length || 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + filteredItems.length) % (filteredItems.length || 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredItems[selectedIndex]) {
        filteredItems[selectedIndex].onSelect();
      }
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  // Scroll selected item into view
  useEffect(() => {
    if (listRef.current) {
      const selectedEl = listRef.current.children[selectedIndex] as HTMLElement;
      if (selectedEl && typeof selectedEl.scrollIntoView === 'function') {
        selectedEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [selectedIndex]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4 bg-black/70 backdrop-blur-xs animate-fade-in select-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-surface border border-outline-variant rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[70vh] animate-scale-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Bar */}
        <div className="flex items-center px-4 py-3 border-b border-outline-variant bg-surface-container-low gap-3">
          <span className="material-symbols-outlined text-[20px] text-primary shrink-0">
            search
          </span>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder={t('palette.searchPlaceholder', 'Type a command, project, or workspace...')}
            className="flex-1 bg-transparent text-xs text-on-surface placeholder:text-on-surface-variant outline-hidden font-medium"
          />
          <div className="flex items-center gap-1">
            <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-surface-container-highest rounded border border-outline-variant text-on-surface-variant">
              ESC
            </kbd>
          </div>
        </div>

        {/* Results List */}
        <div ref={listRef} className="flex-1 overflow-y-auto p-2 space-y-1">
          {filteredItems.length === 0 ? (
            <div className="p-8 text-center text-xs text-on-surface-variant">
              {t('palette.noResults', 'No matching commands or projects found')}
            </div>
          ) : (
            filteredItems.map((item, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <div
                  key={item.id}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => item.onSelect()}
                  className={`flex items-center justify-between px-3 py-2 rounded-xl text-xs cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-primary/10 text-primary border border-primary/20 shadow-2xs font-semibold'
                      : 'text-on-surface hover:bg-surface-container-high'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`material-symbols-outlined text-[18px] shrink-0 ${
                        isSelected ? 'text-primary' : 'text-on-surface-variant'
                      }`}
                    >
                      {item.icon}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate">{item.title}</span>
                        {item.badge && (
                          <span className="px-1.5 py-0.2 rounded text-[9px] font-mono bg-primary text-on-primary font-bold">
                            {item.badge}
                          </span>
                        )}
                      </div>
                      {item.subtitle && (
                        <span
                          className={`text-[10px] truncate block ${
                            isSelected ? 'text-primary/80' : 'text-on-surface-variant'
                          }`}
                        >
                          {item.subtitle}
                        </span>
                      )}
                    </div>
                  </div>

                  <span
                    className={`text-[10px] font-mono uppercase tracking-wider shrink-0 px-1.5 py-0.5 rounded ${
                      isSelected
                        ? 'bg-primary/20 text-primary'
                        : 'bg-surface-container text-on-surface-variant border border-outline-variant/60'
                    }`}
                  >
                    {item.category}
                  </span>
                </div>
              );
            })
          )}
        </div>

        {/* Footer shortcuts info */}
        <div className="px-4 py-2 border-t border-outline-variant bg-surface-container-low flex items-center justify-between text-[11px] font-mono text-on-surface-variant">
          <div className="flex items-center gap-2">
            <span>↑↓ Navigate</span>
            <span>↵ Select</span>
          </div>
          <span>
            Shortcut: {typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform || '') ? '⌘+P' : 'Ctrl+P'}
          </span>
        </div>
      </div>
    </div>
  );
};

