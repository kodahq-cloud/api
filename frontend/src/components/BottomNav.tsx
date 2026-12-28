import React, { useState } from 'react';
import type { User } from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';

interface BottomNavProps {
  activeTab: 'projects' | 'workspace' | 'invoices';
  isGuest?: boolean;
  user?: User | null;
  onSelectTab: (tab: 'projects' | 'workspace' | 'invoices') => void;
  onOpenSettings: () => void;
  onOpenHelp: () => void;
  onOpenSearch: () => void;
  onOpenWorkspaceSwitcher: () => void;
  onOpenTrash?: () => void;
  onLogout: () => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  isGuest,
  user,
  onSelectTab,
  onOpenSettings,
  onOpenHelp,
  onOpenSearch,
  onOpenWorkspaceSwitcher,
  onOpenTrash,
  onLogout,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <>
      <nav
        className="shrink-0 flex items-stretch justify-around bg-surface-container-low border-t border-outline-variant px-2 pt-1.5 z-40"
        style={{ paddingBottom: 'max(8px, env(safe-area-inset-bottom))' }}
        aria-label="Primary navigation"
      >
        <button
          type="button"
          onClick={() => {
            setMenuOpen(false);
            onSelectTab('projects');
          }}
          className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[10.5px] font-medium ${
            activeTab === 'projects' && !menuOpen ? 'text-primary bg-primary/10' : 'text-on-surface-variant'
          }`}
        >
          <span className="material-symbols-outlined text-[20px]">folder_open</span>
          <span>Projects</span>
        </button>

        {!isGuest && (
          <>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onSelectTab('workspace');
              }}
              className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[10.5px] font-medium ${
                activeTab === 'workspace' && !menuOpen ? 'text-primary bg-primary/10' : 'text-on-surface-variant'
              }`}
            >
              <span className="material-symbols-outlined text-[20px]">corporate_fare</span>
              <span>Workspace</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onSelectTab('invoices');
              }}
              className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[10.5px] font-medium ${
                activeTab === 'invoices' && !menuOpen ? 'text-primary bg-primary/10' : 'text-on-surface-variant'
              }`}
            >
              <span className="material-symbols-outlined text-[20px]">receipt_long</span>
              <span>Invoices</span>
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => {
            setMenuOpen(false);
            onOpenHelp();
          }}
          className="flex-1 flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[10.5px] font-medium text-on-surface-variant"
        >
          <span className="material-symbols-outlined text-[20px]">help</span>
          <span>Help</span>
        </button>

        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[10.5px] font-medium ${
            menuOpen ? 'text-primary bg-primary/10' : 'text-on-surface-variant'
          }`}
        >
          <span className="material-symbols-outlined text-[20px]">menu</span>
          <span>Menu</span>
        </button>
      </nav>

      {menuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-end"
          onClick={() => setMenuOpen(false)}
        >
          <div
            className="w-full bg-surface-container-low border-t border-outline-variant rounded-t-2xl px-4 pt-3 space-y-3"
            style={{ paddingBottom: 'max(18px, env(safe-area-inset-bottom))' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-outline-variant mx-auto" />
            {user && (
              <div className="flex items-center gap-3 pb-3 border-b border-outline-variant">
                <div className="w-9 h-9 rounded-full bg-primary/15 text-primary font-bold flex items-center justify-center text-sm shrink-0">
                  {(user.name || '?').charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-on-surface truncate">{user.name}</div>
                  <div className="text-xs text-on-surface-variant font-mono truncate">{user.email}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenSearch();
                  }}
                  className="p-2 rounded-lg text-on-surface-variant hover:bg-surface-container-high"
                  aria-label="Search"
                >
                  <span className="material-symbols-outlined text-[20px]">search</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              {!isGuest && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenWorkspaceSwitcher();
                  }}
                  className="flex items-center gap-2.5 p-3 rounded-xl bg-surface-container border border-outline-variant text-xs font-medium text-on-surface"
                >
                  <span className="material-symbols-outlined text-[18px]">swap_horiz</span>
                  <span>Switch Workspace</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenSettings();
                }}
                className="flex items-center gap-2.5 p-3 rounded-xl bg-surface-container border border-outline-variant text-xs font-medium text-on-surface"
              >
                <span className="material-symbols-outlined text-[18px]">settings</span>
                <span>Settings</span>
              </button>
              {onOpenTrash && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenTrash();
                  }}
                  className="flex items-center gap-2.5 p-3 rounded-xl bg-surface-container border border-outline-variant text-xs font-medium text-on-surface"
                >
                  <span className="material-symbols-outlined text-[18px]">delete</span>
                  <span>Trash</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onLogout();
                }}
                className="flex items-center gap-2.5 p-3 rounded-xl bg-surface-container border border-red-500/30 text-xs font-medium text-red-400"
              >
                <span className="material-symbols-outlined text-[18px]">logout</span>
                <span>Log out</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
