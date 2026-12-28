import { compact } from '../lib/compact';
import React, { useState, useEffect, useCallback } from 'react';
import {
  Logout,
  GetLocalWorkspaces,
  PullWorkspaces,
  CreateWorkspace,
  DeleteWorkspace,
  LeaveWorkspace,
  DowngradeToFree,
  TriggerSync,
  UpdateWorkspaceName,
  GetLocalProjects,
  PullProjects,
  CreateProject,
  UpdateProject,
  DeleteProject,
} from '../../bindings/github.com/kodahq-cloud/api/app';
import { BottomNav } from '../components/BottomNav';
import { Sidebar, TabType } from '../components/Sidebar';
import { TopBar } from '../components/TopBar';
import { isMobile } from '../components/WindowControls';
import { ProjectsView } from './ProjectsView';
import { RequestView } from './RequestView';
import { WorkspaceView } from './WorkspaceView';
import { InvoicesView } from './InvoicesView';
import { SettingsModal, SettingsTabType } from '../components/SettingsModal';
import { HelpModal, HelpTab } from '../components/HelpModal';
import { FeedbackModal } from '../components/FeedbackModal';
import { TrashModal } from '../components/TrashModal';
import { ProjectChatPanel } from '../components/ProjectChatPanel';
import { useChatStore } from '../stores/chatStore';
import { useRequestStore } from '../stores/requestStore';
import { CheckServerStatus } from '../../bindings/github.com/kodahq-cloud/api/app';
import { WorkspaceConfirmModal, WorkspaceActionType } from '../components/WorkspaceConfirmModal';
import { CreateWorkspaceModal } from '../components/CreateWorkspaceModal';
import { ToastProvider } from '../components/Toast';
import { CommandPalette } from '../components/CommandPalette';
import { useI18n } from '../utils/i18n';
import { handleAuthErrorIfExpired } from '../utils/error';
import { LocalWorkspace, LocalProject, WorkspaceProps } from '../types/workspace';
import { useUserStore } from '../stores/userStore';
import { EventsOn } from '../lib/wails';
import { WorkspaceAccessProvider, useUserReadOnly, isUserProActive } from '../contexts/WorkspaceAccess';

export type { LocalWorkspace, LocalProject, WorkspaceProps };

// Cookie & Storage helpers for last active workspace, project, and tab
const getWorkspaceCookie = (userId?: string): string | null => {
  if (userId) {
    const cookieName = `koda_api_last_ws_${userId}`;
    const match = document.cookie.match(new RegExp('(^| )' + cookieName + '=([^;]+)'));
    if (match) return decodeURIComponent(match[2]);
    const stored = localStorage.getItem(cookieName);
    if (stored) return stored;
  }
  return localStorage.getItem('koda_api_last_ws');
};

const setWorkspaceCookie = (userId: string | undefined, workspaceId: string) => {
  if (!workspaceId) {
    if (userId) {
      const cookieName = `koda_api_last_ws_${userId}`;
      document.cookie = `${cookieName}=; path=/; max-age=0; SameSite=Lax`;
      localStorage.removeItem(cookieName);
    }
    localStorage.removeItem('koda_api_last_ws');
    return;
  }
  if (userId) {
    const cookieName = `koda_api_last_ws_${userId}`;
    document.cookie = `${cookieName}=${encodeURIComponent(workspaceId)}; path=/; max-age=31536000; SameSite=Lax`;
    localStorage.setItem(cookieName, workspaceId);
  }
  localStorage.setItem('koda_api_last_ws', workspaceId);
};

const getProjectStorageKey = (userId?: string, wsId?: string) => {
  return `koda_api_last_project_${userId || 'default'}_${wsId || 'default'}`;
};

const getTabStorageKey = (userId?: string) => {
  return `koda_api_last_tab_${userId || 'default'}`;
};

export const Workspace: React.FC<WorkspaceProps> = ({
  user: propUser,
  onLogout,
  onUserUpdated,
  updateInfo,
  isUpdateModalOpen,
  onOpenUpdate,
}) => {
  const storeUser = useUserStore((state) => state.user);
  const user = propUser || storeUser;
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<TabType>(() => {
    const savedTab = localStorage.getItem(getTabStorageKey(user?.id)) as TabType | null;
    return (savedTab && ['projects', 'workspace', 'invoices'].includes(savedTab)) ? savedTab : 'projects';
  });
  const [showWorkspaceModal, setShowWorkspaceModal] = useState(false);
  const [showCreateWorkspaceModal, setShowCreateWorkspaceModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [helpTab, setHelpTab] = useState<HelpTab>('quickstart');
  const [showFeedbackModal, setShowFeedbackModal] = useState(false);
  const [showTrashModal, setShowTrashModal] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTabType>('appearance');
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [isPulling, setIsPulling] = useState(false);
  const [isSubmittingWs, setIsSubmittingWs] = useState(false);

  // Workspace confirmation modal state
  const [showActionModal, setShowActionModal] = useState(false);
  const [actionModalType, setActionModalType] = useState<WorkspaceActionType>('delete');
  const [targetWsForAction, setTargetWsForAction] = useState<LocalWorkspace | null>(null);

  const [workspaces, setWorkspaces] = useState<LocalWorkspace[]>([]);
  const [currentWorkspace, setCurrentWorkspace] = useState<string>('');
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>('');
  const [activeProjectId, setActiveProjectId] = useState<string>('');

  const [projects, setProjects] = useState<LocalProject[]>([]);
  const [isLoadingProjects, setIsLoadingProjects] = useState(false);

  const {
    isOpen: isChatOpen,
    openChat,
    closeChat,
    setOnline: setChatOnline,
  } = useChatStore();

  const activeProjectObj = projects.find((p) => p.id === activeProjectId);

  // Periodically check server status to keep chat store in sync
  useEffect(() => {
    if (user?.is_guest) {
      setChatOnline(false);
      return;
    }
    const checkStatus = async () => {
      try {
        const online = await CheckServerStatus();
        setChatOnline(Boolean(online));
      } catch {
        setChatOnline(false);
      }
    };
    checkStatus();
    const interval = setInterval(checkStatus, 5000);
    return () => clearInterval(interval);
  }, [setChatOnline, user?.is_guest]);

  // Global keyboard shortcuts (Ctrl+P / Cmd+P)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setShowCommandPalette((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  const handleToggleTheme = () => {
    const isDark = document.documentElement.classList.contains('dark');
    const nextTheme = isDark ? 'light' : 'dark';
    if (nextTheme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('koda_api_theme', nextTheme);
  };

  // Sync projects for a workspace
  const syncWorkspaceProjects = useCallback(async (wsId: string) => {
    if (!wsId || wsId === 'ws-default') return;
    setIsLoadingProjects(true);

    try {
      // 1. Immediately read local SQLite projects for instant render
      const rawLocal = await GetLocalProjects(wsId);
      const localProjects = compact(rawLocal).filter(
        (p) => (p.status || '').toLowerCase() !== 'deleted'
      );
      let effectiveProjects: LocalProject[] = localProjects as LocalProject[];
      setProjects(effectiveProjects);

      // If guest / offline mode, don't attempt server pull
      if (user?.is_guest) {
        const savedProjId = localStorage.getItem(getProjectStorageKey(user?.id, wsId));
        if (savedProjId && effectiveProjects.some((p) => p.id === savedProjId)) {
          setActiveProjectId(savedProjId);
        }
        return;
      }

      // 2. Pull from server in background and update
      const rawPulled = await PullProjects(wsId);
      const pulledProjects = compact(rawPulled).filter(
        (p) => (p.status || '').toLowerCase() !== 'deleted'
      );
      if (pulledProjects && pulledProjects.length > 0) {
        // Server returned actual data (full or incremental) — use it
        effectiveProjects = pulledProjects as LocalProject[];
        setProjects(effectiveProjects);
      } else {
        // Server returned empty (incremental: no changes since lastSync),
        // re-read from local SQLite to show the latest persisted state
        const rawRefreshed = await GetLocalProjects(wsId);
        const refreshed = compact(rawRefreshed).filter(
          (p) => (p.status || '').toLowerCase() !== 'deleted'
        );
        effectiveProjects = refreshed as LocalProject[];
        setProjects(effectiveProjects);
      }

      // Restore last active project for this workspace if available
      const savedProjId = localStorage.getItem(getProjectStorageKey(user?.id, wsId));
      if (savedProjId && effectiveProjects.some((p) => p.id === savedProjId)) {
        setActiveProjectId(savedProjId);
      }
    } catch (err) {
      console.warn('Projects sync error:', err);
      if (handleAuthErrorIfExpired(err)) return;
      // On error (offline / unauthorized), fall back to SQLite
      try {
        const rawFallback = await GetLocalProjects(wsId);
        const fallback = compact(rawFallback).filter(
          (p) => (p.status || '').toLowerCase() !== 'deleted'
        );
        setProjects(fallback as LocalProject[]);
        const savedProjId = localStorage.getItem(getProjectStorageKey(user?.id, wsId));
        if (savedProjId && fallback.some((p) => p.id === savedProjId)) {
          setActiveProjectId(savedProjId);
        }
      } catch {
        // ignore
      }
    } finally {
      setIsLoadingProjects(false);
    }
  }, [user]);

  // Select active workspace & save cookie
  const handleSelectWorkspace = (ws: LocalWorkspace) => {
    if (!ws || !ws.id) return;
    setCurrentWorkspace(ws.name);
    setActiveWorkspaceId(ws.id);
    setActiveProjectId('');
    localStorage.removeItem(getProjectStorageKey(user?.id, ws.id));
    setWorkspaceCookie(user?.id, ws.id);
    syncWorkspaceProjects(ws.id);
  };

  // Load and pull workspaces from SQLite & Server on startup
  useEffect(() => {
    const loadWorkspaces = async () => {
      try {
        const lastSavedWsId = getWorkspaceCookie(user?.id);

        // 1. First load from local SQLite
        const rawLocalList = await GetLocalWorkspaces();
        const localList = compact(rawLocalList).filter(
          (w) => (w.status || '').toLowerCase() !== 'deleted'
        );
        let chosenWs: LocalWorkspace | null = null;

        if (localList.length > 0) {
          setWorkspaces(localList);
          if (lastSavedWsId) {
            chosenWs = localList.find((w) => w.id === lastSavedWsId) || null;
          }
          if (!chosenWs) {
            chosenWs = localList[0];
          }
          setCurrentWorkspace(chosenWs.name);
          setActiveWorkspaceId(chosenWs.id);
          setWorkspaceCookie(user?.id, chosenWs.id);
          syncWorkspaceProjects(chosenWs.id);
        } else {
          setWorkspaces([]);
        }

        // If guest / offline mode, local SQLite is the single source of truth
        if (user?.is_guest) {
          return;
        }

        // 2. Refresh/Pull from server in background to ensure up-to-date state
        const rawPulled = await PullWorkspaces();
        const pulled = compact(rawPulled).filter(
          (w) => (w.status || '').toLowerCase() !== 'deleted'
        );
        if (pulled.length > 0) {
          setWorkspaces(pulled);
          const activeId = chosenWs?.id || lastSavedWsId;
          const matchingWs = (activeId ? pulled.find((w) => w.id === activeId) : null) || pulled[0];
          if (matchingWs) {
            setCurrentWorkspace(matchingWs.name);
            setActiveWorkspaceId(matchingWs.id);
            setWorkspaceCookie(user?.id, matchingWs.id);
            if (!chosenWs || chosenWs.id !== matchingWs.id) {
              syncWorkspaceProjects(matchingWs.id);
            }
          }
        } else if (localList.length === 0) {
          setWorkspaces([]);
        }
      } catch (err) {
        console.warn('Workspace sync notice:', err);
        handleAuthErrorIfExpired(err);
      }
    };

    loadWorkspaces();
  }, [user, syncWorkspaceProjects]);

  // Refresh the local workspace list and user status when the backend reports changes
  useEffect(() => {
    let unsubscribeWs: (() => void) | undefined;
    let unsubscribeUser: (() => void) | undefined;
    try {
      if (typeof EventsOn === 'function') {
        unsubscribeWs = EventsOn('workspaces:updated', async () => {
          try {
            const rawLocalList = await GetLocalWorkspaces();
            const localList = compact(rawLocalList).filter(
              (w) => (w.status || '').toLowerCase() !== 'deleted'
            );
            if (localList.length > 0) setWorkspaces(localList);
          } catch (err) {
            console.warn('Failed to refresh workspaces after update event:', err);
          }
        });
        unsubscribeUser = EventsOn('user:updated', (updatedUser: any) => {
          if (updatedUser && updatedUser.email) {
            useUserStore.getState().setUser(updatedUser);
          }
        });
      }
    } catch { }
    return () => {
      if (unsubscribeWs) unsubscribeWs();
      if (unsubscribeUser) unsubscribeUser();
    };
  }, []);

  // Global Keyboard Shortcuts (Ctrl/Cmd + Shift + L for theme toggle, Ctrl/Cmd + , for settings)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isCmdOrCtrl = e.metaKey || e.ctrlKey;
      if (isCmdOrCtrl && e.shiftKey && (e.key === 'L' || e.key === 'l')) {
        e.preventDefault();
        const root = document.documentElement;
        const isCurrentlyDark = root.classList.contains('dark');
        const nextTheme = isCurrentlyDark ? 'light' : 'dark';
        if (nextTheme === 'dark') {
          root.classList.add('dark');
        } else {
          root.classList.remove('dark');
        }
        localStorage.setItem('koda_api_theme', nextTheme);
      } else if (isCmdOrCtrl && e.key === ',') {
        e.preventDefault();
        setSettingsTab('appearance');
        setShowSettingsModal(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleManualSync = async () => {
    setIsPulling(true);
    try {
      if (user?.is_guest) {
        const rawLocalList = await GetLocalWorkspaces();
        const localList = compact(rawLocalList).filter(
          (w) => (w.status || '').toLowerCase() !== 'deleted'
        );
        setWorkspaces(localList);
        if (activeWorkspaceId) {
          await syncWorkspaceProjects(activeWorkspaceId);
        }
        return;
      }

      await TriggerSync();
      const rawPulled = await PullWorkspaces();
      const pulled = compact(rawPulled).filter(
        (w) => (w.status || '').toLowerCase() !== 'deleted'
      );
      if (pulled.length > 0) {
        setWorkspaces(pulled);
      }
      if (activeWorkspaceId) {
        await syncWorkspaceProjects(activeWorkspaceId);
      }
    } catch (err) {
      console.error('Failed to trigger sync:', err);
      handleAuthErrorIfExpired(err);
    } finally {
      setIsPulling(false);
    }
  };

  const handleLogout = async () => {
    try {
      await Logout();
    } finally {
      onLogout();
    }
  };

  const handleRenameWorkspace = async (newName: string) => {
    const targetWs = workspaces.find((ws) => ws.name === currentWorkspace) || workspaces[0];
    if (!targetWs || !targetWs.id) return;

    try {
      await UpdateWorkspaceName(targetWs.id, newName);
      setWorkspaces((prev) =>
        prev.map((ws) => (ws.id === targetWs.id ? { ...ws, name: newName } : ws))
      );
      setCurrentWorkspace(newName);
    } catch (err) {
      console.error('Failed to rename workspace:', err);
      handleAuthErrorIfExpired(err);
    }
  };

  const handleCreateProject = async (name: string, description: string) => {
    let wsId = activeWorkspaceId;
    if (!wsId) return;
    try {
      await CreateProject(wsId, name, description);
      await syncWorkspaceProjects(wsId);
    } catch (err) {
      console.error('Failed to create project:', err);
      handleAuthErrorIfExpired(err);
    }
  };

  const handleUpdateProject = async (projectId: string, name: string, description: string) => {
    try {
      await UpdateProject(projectId, name, description);
      await syncWorkspaceProjects(activeWorkspaceId);
    } catch (err) {
      console.error('Failed to update project:', err);
      handleAuthErrorIfExpired(err);
    }
  };

  const handleDeleteProject = async (projectId: string) => {
    // Optimistic UI update: remove from state immediately
    setProjects((prev) => prev.filter((p) => p.id !== projectId));
    try {
      await DeleteProject(projectId);
      if (activeProjectId === projectId) {
        setActiveProjectId('');
        if (activeWorkspaceId) {
          localStorage.removeItem(getProjectStorageKey(user?.id, activeWorkspaceId));
        }
      }
      await syncWorkspaceProjects(activeWorkspaceId);
    } catch (err) {
      console.error('Failed to delete project:', err);
      handleAuthErrorIfExpired(err);
      throw err;
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newWorkspaceName.trim();
    if (!name) return;

    setIsSubmittingWs(true);
    try {
      const created = await CreateWorkspace(name);
      if (created) {
        const createdWs: LocalWorkspace = {
          id: created.id,
          name: created.name,
          status: created.status || 'pending',
          role: created.role || 'owner',
        };
        setWorkspaces((prev) => [...prev, createdWs]);
        handleSelectWorkspace(createdWs);
      }
      setNewWorkspaceName('');
      setShowWorkspaceModal(false);
    } catch (err) {
      console.error('Failed to create workspace:', err);
      handleAuthErrorIfExpired(err);
    } finally {
      setIsSubmittingWs(false);
    }
  };

  const triggerDeleteWorkspace = (ws?: LocalWorkspace) => {
    const target = ws || activeWsObj;
    if (!target || !target.id) return;
    setTargetWsForAction(target);
    setActionModalType('delete');
    setShowActionModal(true);
  };

  const triggerLeaveWorkspace = (ws?: LocalWorkspace) => {
    const target = ws || activeWsObj;
    if (!target || !target.id) return;
    setTargetWsForAction(target);
    setActionModalType('leave');
    setShowActionModal(true);
  };

  const handleConfirmAction = async (password?: string) => {
    if (!targetWsForAction || !targetWsForAction.id) return;

    if (actionModalType === 'delete') {
      await DeleteWorkspace(targetWsForAction.id, password || '');
    } else if (actionModalType === 'leave') {
      if (!password) throw new Error('Password is required.');
      await LeaveWorkspace(targetWsForAction.id, password);
    }

    const remaining = workspaces.filter((w) => w.id !== targetWsForAction.id);
    setWorkspaces(remaining);

    if (activeWorkspaceId === targetWsForAction.id) {
      if (remaining.length > 0) {
        handleSelectWorkspace(remaining[0]);
      } else {
        setCurrentWorkspace('');
        setActiveWorkspaceId('');
        setProjects([]);
      }
    }
    setTargetWsForAction(null);
  };

  const activeWsObj = workspaces.find((w) => w.id === activeWorkspaceId) || workspaces[0];
  const readOnly = useUserReadOnly(user);
  const isFreeUser = !user?.is_guest && !isUserProActive(user) && !readOnly;

  const handleDowngradeToFree = async () => {
    try {
      const updatedUser = await DowngradeToFree();
      if (updatedUser && onUserUpdated) {
        onUserUpdated(updatedUser);
      }
      const list = compact(await GetLocalWorkspaces());
      setWorkspaces(list);
      if (list.length > 0) {
        handleSelectWorkspace(list[0]);
      }
    } catch (err) {
      console.error('Failed to downgrade to free:', err);
      handleAuthErrorIfExpired(err);
    }
  };

  const createWorkspaceModal = (
    <CreateWorkspaceModal
      isOpen={showCreateWorkspaceModal}
      onClose={() => setShowCreateWorkspaceModal(false)}
      onSuccess={(newWs) => {
        const wsObj: LocalWorkspace = {
          id: newWs.id,
          name: newWs.name,
          type: newWs.type || 'pro',
          seats: newWs.seats || 5,
          status: newWs.status || 'active',
          role: newWs.role || 'owner',
          current_period_start: newWs.current_period_start,
          subscription_end_at: newWs.subscription_end_at,
        };
        setWorkspaces((prev) => [...prev.filter((w) => w.id !== wsObj.id), wsObj]);
        handleSelectWorkspace(wsObj);
        setShowCreateWorkspaceModal(false);
        handleManualSync();
      }}
    />
  );

  // If user has NO workspaces, display blank screen with TopBar and "Create Workspace" CTA
  if (workspaces.length === 0) {
    return (
      <ToastProvider>
        <div className="bg-background text-on-surface flex flex-col h-screen overflow-hidden antialiased font-sans">
          {/* Top Navbar */}
          <TopBar
            user={user}
            updateInfo={updateInfo}
            isUpdateModalOpen={isUpdateModalOpen}
            onOpenUpdate={onOpenUpdate}
            onLogout={handleLogout}
            onOpenProfile={() => {
              setSettingsTab('users');
              setShowSettingsModal(true);
            }}
            onOpenKeyVault={() => {
              setSettingsTab('users');
              setShowSettingsModal(true);
            }}
            onOpenSettings={(tab) => {
              setSettingsTab(tab || 'appearance');
              setShowHelpModal(false);
              setShowSettingsModal(true);
            }}
            onOpenTrash={() => {
              setShowSettingsModal(false);
              setShowHelpModal(false);
              setShowFeedbackModal(false);
              setShowTrashModal(true);
            }}
            onRefreshWorkspaces={handleManualSync}
            onOpenCommandPalette={() => setShowCommandPalette(true)}
            onOpenHelp={() => {
              setShowSettingsModal(false);
              setShowHelpModal(true);
            }}
            onOpenFeedback={() => {
              setShowSettingsModal(false);
              setShowHelpModal(false);
              setShowFeedbackModal(true);
            }}
          />

          {/* Blank Workspace Screen */}
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center bg-background">
            <div className="w-full max-w-md bg-surface-container border border-outline-variant rounded-2xl p-8 shadow-2xl flex flex-col items-center gap-4 animate-scale-up">
              <div className="w-16 h-16 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shadow-inner">
                <span className="material-symbols-outlined text-[36px]">domain_add</span>
              </div>
              <div className="space-y-1.5">
                <h2 className="font-headline-sm text-xl font-bold text-on-surface">
                  Create Your First Workspace
                </h2>
                <p className="font-body-sm text-xs text-on-surface-variant leading-relaxed">
                  You don't have any workspaces yet. Create your first workspace to start collaborating and managing projects. It will automatically start on the Free Plan.
                </p>
                <div className="pt-2 flex items-center justify-center gap-2">
                  <span className="px-2.5 py-1 rounded-full bg-primary/10 text-primary border border-primary/20 text-[11px] font-bold">
                    Starts on Free Plan
                  </span>
                </div>
              </div>
              <div className="w-full space-y-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateWorkspaceModal(true)}
                  className="w-full bg-primary hover:bg-primary-hover text-on-primary font-label-xs text-xs py-3 rounded-xl font-bold transition-all shadow-md active:scale-95 duration-100 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]">add_circle</span>
                  <span>{t('workspace.createTitle', 'Create New Workspace')}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Settings Modal */}
          <SettingsModal
            isOpen={showSettingsModal}
            user={user}
            initialTab={settingsTab}
            onClose={() => setShowSettingsModal(false)}
            onUserUpdated={onUserUpdated}
            onUpgradeToPro={() => {
              setShowSettingsModal(false);
              setActiveTab('invoices');
            }}
          />

          {/* Help Modal */}
          <HelpModal
            isOpen={showHelpModal}
            initialTab={helpTab}
            onClose={() => {
              setShowHelpModal(false);
              setHelpTab('quickstart');
            }}
          />

          {/* Feedback Modal */}
          <FeedbackModal
            isOpen={showFeedbackModal}
            onClose={() => setShowFeedbackModal(false)}
          />

          {/* Command Palette */}
          <CommandPalette
            isOpen={showCommandPalette}
            onClose={() => setShowCommandPalette(false)}
            workspaces={workspaces}
            currentWorkspaceId=""
            onSelectWorkspace={handleSelectWorkspace}
            projects={projects}
            onSelectProject={(proj) => {
              setActiveTab('projects');
              setActiveProjectId(proj.id);
              localStorage.setItem(getTabStorageKey(user?.id), 'projects');
            }}
            onSelectTab={(tab) => {
              setActiveTab(tab);
              localStorage.setItem(getTabStorageKey(user?.id), tab);
            }}
            onOpenSettings={(tab) => {
              setSettingsTab(tab || 'appearance');
              setShowSettingsModal(true);
            }}
            onOpenCreateWorkspace={() => setShowCreateWorkspaceModal(true)}
            onTriggerSync={handleManualSync}
            onToggleTheme={handleToggleTheme}
          />

          {createWorkspaceModal}
        </div>
      </ToastProvider>
    );
  }

  return (
    <ToastProvider>
    <WorkspaceAccessProvider readOnly={readOnly}>
    <div
      className="bg-background text-on-surface flex flex-col h-screen overflow-hidden antialiased font-sans"
      style={isMobile ? { paddingTop: 'env(safe-area-inset-top)' } : undefined}
    >
      {/* Full-width TopBar at the very top so window controls sit at the far corners */}
      {!isMobile && (
      <TopBar
        activeTab={activeTab}
        isRequestView={activeTab === 'projects' && Boolean(activeProjectId)}
        user={user}
        updateInfo={updateInfo}
        isUpdateModalOpen={isUpdateModalOpen}
        onOpenUpdate={onOpenUpdate}
        onLogout={handleLogout}
        onOpenProfile={() => {
          setSettingsTab('users');
          setShowSettingsModal(true);
        }}
        onOpenKeyVault={() => {
          setSettingsTab('users');
          setShowSettingsModal(true);
        }}
        onOpenSettings={(tab) => {
          setSettingsTab(tab || 'appearance');
          setShowHelpModal(false);
          setShowSettingsModal(true);
        }}
        onOpenTrash={() => {
          setShowSettingsModal(false);
          setShowHelpModal(false);
          setShowFeedbackModal(false);
          setShowTrashModal(true);
        }}
        onRefreshWorkspaces={handleManualSync}
        onOpenCommandPalette={() => setShowCommandPalette(true)}
        onOpenHelp={() => {
          setShowSettingsModal(false);
          setShowHelpModal(true);
        }}
        onOpenFeedback={() => {
          setShowSettingsModal(false);
          setShowHelpModal(false);
          setShowFeedbackModal(true);
        }}
        activeProjectId={activeProjectId}
        isChatOpen={isChatOpen}
        onUpgradeToPro={() => setActiveTab('invoices')}
        onOpenChat={() => {
          if (isChatOpen) {
            closeChat();
          } else if (activeProjectId) {
            openChat(activeProjectId);
          }
        }}
      />
      )}

      {/* Workspace Body: Sidebar + Main Content */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
      {/* Standard Sidebar Component (Hidden when in Request View layout or on mobile) */}
      {!isMobile && (!activeProjectId || activeTab !== 'projects') && (
        <Sidebar
          currentWorkspace={currentWorkspace}
          activeTab={user?.is_guest ? 'projects' : activeTab}
          workspaceRole={activeWsObj?.role || 'owner'}
          isGuest={Boolean(user?.is_guest)}
          onUpdateWorkspaceName={handleRenameWorkspace}
          onSelectTab={(tab) => {
            if (tab === 'projects' && activeTab === 'projects' && activeProjectId) {
              setActiveProjectId('');
              if (activeWorkspaceId) {
                localStorage.removeItem(getProjectStorageKey(user?.id, activeWorkspaceId));
              }
            }
            setActiveTab(tab);
            localStorage.setItem(getTabStorageKey(user?.id), tab);
          }}
          onOpenWorkspaceModal={() => setShowWorkspaceModal(true)}
          onOpenSettings={() => {
            setSettingsTab('appearance');
            setShowSettingsModal(true);
          }}
        />
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col h-full bg-background overflow-hidden relative">

        {/* Expired subscription banner: the workspace is read-only until it is renewed */}
        {activeWsObj && readOnly && (
          <div
            data-testid="workspace-readonly-banner"
            className="bg-amber-500/10 border-b border-amber-500/30 px-4 py-2 flex items-center justify-between gap-3 text-xs text-amber-300 select-none"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="material-symbols-outlined text-[18px] text-amber-400 shrink-0">lock</span>
              <span className="truncate">
                {t('workspace.readOnlyBanner', "Your Pro subscription has ended. All activities are locked until you renew or switch back to the Free offline plan.")}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={handleDowngradeToFree}
                className="px-2.5 py-1 border border-amber-500/50 hover:bg-amber-500/10 text-amber-300 font-semibold rounded-lg transition-colors text-xs cursor-pointer"
              >
                {t('workspace.downgradeToFree', 'Switch to Free')}
              </button>
              <button
                onClick={() => setActiveTab('invoices')}
                className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-black font-semibold rounded-lg transition-colors text-xs cursor-pointer shadow-2xs"
              >
                {t('workspace.renew', 'Renew Pro')}
              </button>
            </div>
          </div>
        )}

        {/* View Switcher Container */}
        <div className="flex-1 overflow-hidden">
          {(user?.is_guest || activeTab === 'projects') && activeProjectId ? (
            <RequestView
              currentWorkspace={activeWsObj}
              projects={projects}
              activeProjectId={activeProjectId}
              onSelectProject={(projectId) => {
                setActiveProjectId(projectId);
                if (projectId && activeWorkspaceId) {
                  localStorage.setItem(getProjectStorageKey(user?.id, activeWorkspaceId), projectId);
                }
              }}
              onBack={() => {
                setActiveProjectId('');
                if (activeWorkspaceId) {
                  localStorage.removeItem(getProjectStorageKey(user?.id, activeWorkspaceId));
                }
              }}
              onRenameProject={async (projectId: string, newName: string, newDescription?: string) => {
                const existing = projects.find((p) => p.id === projectId);
                const finalDesc = newDescription !== undefined ? newDescription : (existing?.description || '');
                await handleUpdateProject(projectId, newName, finalDesc);
              }}
              onOpenSettings={() => {
                setSettingsTab('appearance');
                setShowSettingsModal(true);
              }}
              onOpenScriptHelp={() => {
                setShowSettingsModal(false);
                setHelpTab('scripting');
                setShowHelpModal(true);
              }}
            />
          ) : (user?.is_guest || activeTab === 'projects') ? (
            <ProjectsView
              projects={projects}
              isLoading={isLoadingProjects}
              currentWorkspace={activeWsObj}
              onRefresh={() => syncWorkspaceProjects(activeWorkspaceId)}
              onCreateProject={handleCreateProject}
              onUpdateProject={handleUpdateProject}
              onDeleteProject={handleDeleteProject}
              onOpenProject={(project) => {
                setActiveProjectId(project.id);
                if (activeWorkspaceId) {
                  localStorage.setItem(getProjectStorageKey(user?.id, activeWorkspaceId), project.id);
                }
              }}
            />
          ) : null}

          {!user?.is_guest && activeTab === 'workspace' && (
            <WorkspaceView
              currentWorkspace={activeWsObj}
              workspaceCount={workspaces.length}
              onWorkspaceDeleted={() => {
                const remaining = workspaces.filter((w) => w.id !== activeWsObj?.id);
                setWorkspaces(remaining);
                if (remaining.length > 0) handleSelectWorkspace(remaining[0]);
                else {
                  setCurrentWorkspace('');
                  setActiveWorkspaceId('');
                }
              }}
              onWorkspaceLeft={() => {
                const remaining = workspaces.filter((w) => w.id !== activeWsObj?.id);
                setWorkspaces(remaining);
                if (remaining.length > 0) handleSelectWorkspace(remaining[0]);
                else {
                  setCurrentWorkspace('');
                  setActiveWorkspaceId('');
                }
              }}
              onWorkspaceUpdated={handleManualSync}
            />
          )}
          {!user?.is_guest && activeTab === 'invoices' && (
            <InvoicesView
              currentWorkspace={activeWsObj}
              user={user}
              onUserUpdated={onUserUpdated}
              onDowngraded={handleDowngradeToFree}
            />
          )}
        </div>
      </div>
      </div>

      {/* Switch Workspace Modal */}
      {showWorkspaceModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-md bg-surface-container border border-outline-variant rounded-2xl shadow-2xl overflow-hidden">
            <div className="p-4 border-b border-outline-variant flex items-center justify-between bg-surface-container-high">
              <h3 className="font-headline-sm text-base font-bold text-on-surface flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">swap_horiz</span>
                Switch Workspace
              </h3>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleManualSync}
                  disabled={isPulling}
                  className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest transition-colors cursor-pointer"
                  title="Sync with Server"
                >
                  <span className={`material-symbols-outlined text-[20px] ${isPulling ? 'animate-spin text-primary' : ''}`}>
                    sync
                  </span>
                </button>
                <button
                  onClick={() => setShowWorkspaceModal(false)}
                  className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[20px]">close</span>
                </button>
              </div>
            </div>

            {/* List of Workspaces */}
            <div className="p-4 space-y-2 max-h-[60vh] overflow-y-auto">
              <div className="space-y-1.5">
                {workspaces.map((ws) => (
                  <div
                    key={ws.id || ws.name}
                    className={`flex items-center justify-between p-3 rounded-xl border transition-all ${
                      currentWorkspace === ws.name
                        ? 'bg-primary/10 border-primary text-primary font-bold'
                        : 'bg-surface-container-low border-outline-variant/60 hover:bg-surface-container-high text-on-surface'
                    }`}
                  >
                    <div
                      onClick={() => {
                        handleSelectWorkspace(ws);
                        setShowWorkspaceModal(false);
                      }}
                      className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer"
                    >
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                          currentWorkspace === ws.name
                            ? 'bg-primary text-on-primary'
                            : 'bg-surface-container-highest text-on-surface-variant'
                        }`}
                      >
                        {ws.name.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-body-md font-medium truncate block">{ws.name}</span>
                          {(ws.status === 'inactive' || ws.status === 'pending') && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-amber-500/10 text-amber-400 border border-amber-500/20 shrink-0">
                              {t('workspace.inactive', 'Inactive')}
                            </span>
                          )}
                        </div>
                        {ws.role && (
                          <span className="text-[10px] uppercase font-mono font-semibold text-on-surface-variant">
                            {ws.role}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {currentWorkspace === ws.name && (
                        <span className="material-symbols-outlined text-primary text-[20px]">check_circle</span>
                      )}

                      {ws.role === 'owner' ? (
                        workspaces.length > 1 ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowWorkspaceModal(false);
                              triggerDeleteWorkspace(ws);
                            }}
                            className="text-on-surface-variant hover:text-error transition-colors p-1 rounded hover:bg-surface-container-highest cursor-pointer"
                            title="Delete Workspace"
                          >
                            <span className="material-symbols-outlined text-[18px]">delete</span>
                          </button>
                        ) : (
                          <span
                            className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-surface-container-highest text-on-surface-variant"
                            title={t('workspace.lastCannotDelete', 'The last remaining workspace cannot be deleted')}
                          >
                            {t('workspace.lastBadge', 'Last')}
                          </span>
                        )
                      ) : (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowWorkspaceModal(false);
                            triggerLeaveWorkspace(ws);
                          }}
                          className="text-on-surface-variant hover:text-amber-400 transition-colors p-1 rounded hover:bg-surface-container-highest cursor-pointer"
                          title="Leave Workspace"
                        >
                          <span className="material-symbols-outlined text-[18px]">exit_to_app</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Create new workspace action */}
              <div className="pt-3 border-t border-outline-variant space-y-2">
                {isFreeUser ? (
                  <button
                    type="button"
                    onClick={() => {
                      setShowWorkspaceModal(false);
                      setActiveTab('invoices');
                    }}
                    className="w-full py-2 px-3 bg-primary/15 hover:bg-primary/25 text-primary border border-primary/30 rounded-xl font-label-xs text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">workspace_premium</span>
                    <span>{t('workspace.upgradeToCreate', 'Upgrade to Pro to Create Workspaces')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => {
                      setShowWorkspaceModal(false);
                      setShowCreateWorkspaceModal(true);
                    }}
                    className="w-full py-2 px-3 bg-primary hover:bg-primary-hover text-on-primary rounded-xl font-label-xs text-xs font-bold transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <span className="material-symbols-outlined text-[16px]">add_circle</span>
                    <span>{t('workspace.createTitle', 'Create New Workspace')}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create Workspace Modal with Seats & Duitku Payment */}
      {createWorkspaceModal}

      {/* Settings Modal (Theme & Display, Profile, Security) */}
      <SettingsModal
        isOpen={showSettingsModal}
        user={user}
        initialTab={settingsTab}
        onClose={() => setShowSettingsModal(false)}
        onUserUpdated={onUserUpdated}
        onUpgradeToPro={() => {
          setShowSettingsModal(false);
          setActiveTab('invoices');
        }}
      />

      {/* Help Modal */}
      <HelpModal
        isOpen={showHelpModal}
        initialTab={helpTab}
        onClose={() => {
          setShowHelpModal(false);
          setHelpTab('quickstart');
        }}
      />

      {/* Feedback Modal */}
      <FeedbackModal
        isOpen={showFeedbackModal}
        onClose={() => setShowFeedbackModal(false)}
      />

      <TrashModal
        isOpen={showTrashModal}
        onClose={() => setShowTrashModal(false)}
        onRestored={() => {
          void handleManualSync();
        }}
      />

      {/* Action Confirmation Modal (Delete / Leave Workspace with password) */}
      <WorkspaceConfirmModal
        isOpen={showActionModal}
        type={actionModalType}
        workspaceName={targetWsForAction?.name || currentWorkspace}
        onClose={() => {
          setShowActionModal(false);
          setTargetWsForAction(null);
        }}
        onConfirm={handleConfirmAction}
      />

      {/* Project Chat Side Panel */}
      {!user?.is_guest && (
        <ProjectChatPanel
          isOpen={isChatOpen && Boolean(activeProjectId)}
          onClose={closeChat}
          projectName={activeProjectObj?.name || 'Project'}
          projectId={activeProjectId}
          workspaceId={activeWorkspaceId}
          currentUser={user}
          onRequestClick={(reqId) => {
            if (activeTab !== 'projects') {
              setActiveTab('projects');
              localStorage.setItem(getTabStorageKey(user?.id), 'projects');
            }
            useRequestStore.getState().requestEntityFocus(reqId, 'request');
          }}
          onFolderClick={(folderId) => {
            if (activeTab !== 'projects') {
              setActiveTab('projects');
              localStorage.setItem(getTabStorageKey(user?.id), 'projects');
            }
            useRequestStore.getState().requestEntityFocus(folderId, 'folder');
          }}
        />
      )}

      {/* Command Palette (Ctrl+P / Cmd+P) */}
      <CommandPalette
        isOpen={showCommandPalette}
        onClose={() => setShowCommandPalette(false)}
        workspaces={workspaces}
        currentWorkspaceId={activeWorkspaceId}
        onSelectWorkspace={handleSelectWorkspace}
        projects={projects}
        onSelectProject={(proj) => {
          setActiveTab('projects');
          setActiveProjectId(proj.id);
          localStorage.setItem(getTabStorageKey(user?.id), 'projects');
          if (activeWorkspaceId) {
            localStorage.setItem(getProjectStorageKey(user?.id, activeWorkspaceId), proj.id);
          }
        }}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          localStorage.setItem(getTabStorageKey(user?.id), tab);
        }}
        onOpenSettings={(tab) => {
          setSettingsTab(tab || 'appearance');
          setShowSettingsModal(true);
        }}
        onOpenCreateProject={() => {
          setActiveTab('projects');
        }}
        onOpenCreateWorkspace={() => setShowCreateWorkspaceModal(true)}
        onTriggerSync={handleManualSync}
        onToggleTheme={handleToggleTheme}
      />

      {isMobile && (
        <BottomNav
          activeTab={user?.is_guest ? 'projects' : activeTab}
          isGuest={Boolean(user?.is_guest)}
          user={user}
          onSelectTab={(tab) => {
            if (tab === 'projects' && activeTab === 'projects' && activeProjectId) {
              setActiveProjectId('');
              if (activeWorkspaceId) {
                localStorage.removeItem(getProjectStorageKey(user?.id, activeWorkspaceId));
              }
            }
            setActiveTab(tab);
            localStorage.setItem(getTabStorageKey(user?.id), tab);
          }}
          onOpenSettings={() => {
            setSettingsTab('appearance');
            setShowHelpModal(false);
            setShowSettingsModal(true);
          }}
          onOpenHelp={() => {
            setShowSettingsModal(false);
            setShowHelpModal(true);
          }}
          onOpenSearch={() => setShowCommandPalette(true)}
          onOpenWorkspaceSwitcher={() => setShowWorkspaceModal(true)}
          onOpenTrash={() => {
            setShowSettingsModal(false);
            setShowHelpModal(false);
            setShowFeedbackModal(false);
            setShowTrashModal(true);
          }}
          onLogout={handleLogout}
        />
      )}
    </div>
    </WorkspaceAccessProvider>
    </ToastProvider>
  );
};

export default Workspace;
