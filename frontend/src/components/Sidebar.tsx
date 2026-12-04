import React, { useState, useEffect } from 'react';
import { useWorkspaceAccess } from '../contexts/WorkspaceAccess';
import logoImg from '../assets/images/logo.png';
import { toggleTheme, getStoredTheme } from '../utils/theme';
import { useI18n } from '../utils/i18n';

export type TabType = 'projects' | 'workspace' | 'invoices';

interface SidebarProps {
  currentWorkspace: string;
  activeTab: TabType;
  workspaceRole?: string;
  isGuest?: boolean;
  onUpdateWorkspaceName?: (newName: string) => Promise<void>;
  onSelectTab: (tab: TabType) => void;
  onOpenWorkspaceModal: () => void;
  onOpenSettings?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentWorkspace,
  activeTab,
  workspaceRole = 'owner',
  isGuest = false,
  onUpdateWorkspaceName,
  onSelectTab,
  onOpenWorkspaceModal,
  onOpenSettings,
}) => {
  const { t } = useI18n();
  const [isDark, setIsDark] = useState(() => {
    return document.documentElement.classList.contains('dark');
  });

  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(currentWorkspace);
  const [isSaving, setIsSaving] = useState(false);

  const { readOnly: workspaceReadOnly } = useWorkspaceAccess();
  const canEdit = (workspaceRole === 'owner' || workspaceRole === 'admin') && !workspaceReadOnly;

  useEffect(() => {
    setEditName(currentWorkspace);
  }, [currentWorkspace]);

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDark(document.documentElement.classList.contains('dark'));
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  const handleToggleTheme = () => {
    const next = toggleTheme();
    setIsDark(next === 'dark');
  };

  const handleStartEdit = () => {
    if (!canEdit) return;
    setEditName(currentWorkspace);
    setIsEditing(true);
  };

  const handleSaveEdit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!editName.trim() || editName.trim() === currentWorkspace) {
      setIsEditing(false);
      return;
    }

    if (onUpdateWorkspaceName) {
      setIsSaving(true);
      try {
        await onUpdateWorkspaceName(editName.trim());
      } catch (err) {
        console.error('Failed to update workspace name:', err);
      } finally {
        setIsSaving(false);
        setIsEditing(false);
      }
    } else {
      setIsEditing(false);
    }
  };

  return (
    <aside className="w-sidebar-width h-full flex flex-col border-r border-outline-variant bg-surface-container-low hidden md:flex shrink-0 z-20 select-none">
      {/* Header: Logo & Workspace Switcher */}
      <div className="p-3 border-b border-outline-variant/60">
        {isEditing ? (
          <form
            onSubmit={handleSaveEdit}
            className="flex items-center gap-1 p-1 rounded-xl bg-surface-container border border-primary animate-fade-in shadow-2xs"
          >
            <div className="w-6 h-6 rounded-md bg-surface-container-high flex items-center justify-center shrink-0 overflow-hidden border border-outline-variant">
              <img src={logoImg} alt="Koda API Logo" className="w-4 h-4 object-contain" />
            </div>
            <input
              type="text"
              autoFocus
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setIsEditing(false);
              }}
              className="flex-1 min-w-0 px-1 py-0.5 bg-surface-container-lowest border border-outline-variant rounded text-xs text-on-surface font-medium focus:outline-none focus:border-primary"
              placeholder="Workspace name..."
            />
            <button
              type="submit"
              disabled={isSaving}
              className="p-1 text-primary hover:bg-primary/10 rounded transition-colors shrink-0 cursor-pointer"
              title="Save"
            >
              <span className="material-symbols-outlined text-[15px]">
                {isSaving ? 'sync' : 'check'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="p-1 text-on-surface-variant hover:text-on-surface rounded transition-colors shrink-0 cursor-pointer"
              title="Cancel"
            >
              <span className="material-symbols-outlined text-[15px]">close</span>
            </button>
          </form>
        ) : (
          <div
            onClick={onOpenWorkspaceModal}
            className="flex items-center gap-2.5 p-1.5 rounded-xl hover:bg-surface-container-high border border-transparent hover:border-outline-variant transition-all cursor-pointer group/switcher shadow-2xs"
            title="Click to switch workspace"
          >
            <div className="w-7 h-7 rounded-lg bg-surface-container flex items-center justify-center shrink-0 overflow-hidden border border-outline-variant shadow-2xs">
              <img src={logoImg} alt="Koda API Logo" className="w-5 h-5 object-contain" />
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1">
                <h2 className="font-headline-sm text-xs font-semibold text-on-surface truncate group-hover/switcher:text-primary transition-colors">
                  {currentWorkspace}
                </h2>
                {canEdit && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleStartEdit();
                    }}
                    className="opacity-0 group-hover/switcher:opacity-100 p-0.5 text-on-surface-variant hover:text-primary hover:bg-surface-container rounded transition-all cursor-pointer shrink-0"
                    title="Edit Workspace Name"
                  >
                    <span className="material-symbols-outlined text-[13px]">edit</span>
                  </button>
                )}
              </div>
              <span className="text-[10px] text-on-surface-variant font-mono tracking-tight block">
                {t('nav.workspace', 'Workspace')}
              </span>
            </div>

            <span className="material-symbols-outlined text-on-surface-variant group-hover/switcher:text-on-surface transition-colors text-[18px] shrink-0">
              unfold_more
            </span>
          </div>
        )}
      </div>

      {/* Navigation Tabs */}
      <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-1">
        {/* Projects Tab */}
        <button
          onClick={() => onSelectTab('projects')}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl font-label-xs text-xs transition-all cursor-pointer duration-150 ${
            activeTab === 'projects'
              ? 'text-primary bg-primary/10 font-semibold border border-primary/20 shadow-2xs'
              : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span className={`material-symbols-outlined text-[18px] ${activeTab === 'projects' ? 'text-primary' : 'text-on-surface-variant'}`}>
              grid_view
            </span>
            <span>{t('nav.projects', 'Projects')}</span>
          </div>
        </button>

        {!isGuest && (
          <>
            {/* Workspace Tab */}
            <button
              onClick={() => onSelectTab('workspace')}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-xl font-label-xs text-xs transition-all cursor-pointer duration-150 ${
                activeTab === 'workspace'
                  ? 'text-primary bg-primary/10 font-semibold border border-primary/20 shadow-2xs'
                  : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span className={`material-symbols-outlined text-[18px] ${activeTab === 'workspace' ? 'text-primary' : 'text-on-surface-variant'}`}>
                  domain
                </span>
                <span>{t('nav.workspace', 'Workspace')}</span>
              </div>
            </button>

            {/* Invoices Tab */}
            <button
              onClick={() => onSelectTab('invoices')}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-xl font-label-xs text-xs transition-all cursor-pointer duration-150 ${
                activeTab === 'invoices'
                  ? 'text-primary bg-primary/10 font-semibold border border-primary/20 shadow-2xs'
                  : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span className={`material-symbols-outlined text-[18px] ${activeTab === 'invoices' ? 'text-primary' : 'text-on-surface-variant'}`}>
                  receipt_long
                </span>
                <span>{t('nav.invoices', 'Invoices')}</span>
              </div>
            </button>
          </>
        )}
      </nav>

      {/* Footer / Settings & Theme Quick Toggle Section */}
      <div className="p-2 border-t border-outline-variant/60 flex items-center justify-between gap-1">
        {onOpenSettings && (
          <button
            onClick={onOpenSettings}
            className="flex-1 flex items-center gap-2 px-2.5 py-1.5 rounded-xl font-label-xs text-xs text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors cursor-pointer"
            title={t('settings.appearanceDesc', 'Open Settings (Display & Theme)')}
          >
            <span className="material-symbols-outlined text-[18px]">settings</span>
            <span>{t('nav.settings', 'Settings')}</span>
          </button>
        )}

        {/* Quick Theme Toggle Button Shortcut */}
        <button
          onClick={handleToggleTheme}
          className="p-1.5 rounded-xl text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer flex items-center justify-center shrink-0"
          title={isDark ? t('nav.switchToLight', 'Switch to Light Mode (Ctrl+Shift+L)') : t('nav.switchToDark', 'Switch to Dark Mode (Ctrl+Shift+L)')}
          aria-label={t('nav.toggleTheme', 'Toggle Theme')}
        >
          <span className="material-symbols-outlined text-[18px]">
            {isDark ? 'light_mode' : 'dark_mode'}
          </span>
        </button>
      </div>
    </aside>
  );
};
