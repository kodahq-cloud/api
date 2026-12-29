import React, { useState, useEffect } from 'react';
import { LocalProject, LocalWorkspace } from '../types/workspace';
import { useToast } from '../components/Toast';
import { ProjectMembersModal } from '../components/ProjectMembersModal';
import { useI18n } from '../utils/i18n';
import { useWorkspaceAccess } from '../contexts/WorkspaceAccess';
import { useUserStore } from '../stores/userStore';

interface ProjectsViewProps {
  projects?: LocalProject[];
  isLoading?: boolean;
  currentWorkspace?: LocalWorkspace;
  onRefresh?: () => void;
  onCreateProject?: (name: string, description: string) => Promise<void>;
  onUpdateProject?: (projectId: string, name: string, description: string) => Promise<void>;
  onDeleteProject?: (projectId: string) => Promise<void>;
  onOpenProject?: (project: LocalProject) => void;
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  projects = [],
  isLoading = false,
  currentWorkspace,
  onRefresh,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onOpenProject,
}) => {
  const { t } = useI18n();
  const isGuest = useUserStore((state) => Boolean(state.user?.is_guest));
  const [searchQuery, setSearchQuery] = useState('');
  const [filterRole, setFilterRole] = useState<string>('all');

  // Create Project Modal States
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectDesc, setNewProjectDesc] = useState('');
  const [isSubmittingCreate, setIsSubmittingCreate] = useState(false);

  // Edit Project Modal States
  const [editingProject, setEditingProject] = useState<LocalProject | null>(null);
  const [editProjectName, setEditProjectName] = useState('');
  const [editProjectDesc, setEditProjectDesc] = useState('');
  const [isSubmittingEdit, setIsSubmittingEdit] = useState(false);

  // Delete Project Modal States
  const [projectToDelete, setProjectToDelete] = useState<LocalProject | null>(null);
  const [isSubmittingDelete, setIsSubmittingDelete] = useState(false);

  // Project Members Modal State
  const [showMembersModal, setShowMembersModal] = useState(false);
  const [selectedProjectForMembers, setSelectedProjectForMembers] = useState<LocalProject | null>(null);

  const { success, error, showToast } = useToast();
  const [activeMenuProjectId, setActiveMenuProjectId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    project: LocalProject | null;
  } | null>(null);

  const isWorkspaceDisabled =
    currentWorkspace?.status === 'inactive' ||
    currentWorkspace?.status === 'expired' ||
    currentWorkspace?.status === 'pending';

  const { readOnly } = useWorkspaceAccess();
  // Writes are blocked both for inactive workspaces and for expired (read-only) ones; viewing stays allowed.
  const writeBlocked = isWorkspaceDisabled || readOnly;
  const writeBlockedMessage = readOnly && !isWorkspaceDisabled
    ? t('workspace.readOnlyToast', 'This workspace is read-only because its subscription has ended.')
    : t('projects.workspaceDisabledToast', 'Ruang kerja ini tidak aktif atau kedaluwarsa. Pembuatan dan pengelolaan project dinonaktifkan.');

  const canCreate = currentWorkspace?.role === 'owner' || currentWorkspace?.role === 'admin';

  const canEdit = (project: LocalProject) => {
    return currentWorkspace?.role === 'owner' || project.role === 'admin';
  };

  // Close card menu & context menu on click outside or Escape
  useEffect(() => {
    const handleDocumentClick = () => {
      setActiveMenuProjectId(null);
      setContextMenu(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveMenuProjectId(null);
        setContextMenu(null);
      }
    };
    document.addEventListener('click', handleDocumentClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('click', handleDocumentClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleContextMenu = (e: React.MouseEvent, project: LocalProject | null) => {
    e.preventDefault();
    e.stopPropagation();
    setActiveMenuProjectId(null);
    const menuWidth = 192;
    const menuHeight = project ? 220 : 96;
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 8);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 8);
    setContextMenu({ x: Math.max(8, x), y: Math.max(8, y), project });
  };

  const handleDuplicateProject = async (project: LocalProject, e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveMenuProjectId(null);
    if (writeBlocked) {
      error(writeBlockedMessage);
      return;
    }
    if (!onCreateProject) return;

    try {
      await onCreateProject(`Copy of ${project.name}`, project.description || '');
      success(`Project "${project.name}" duplicated`);
    } catch (err: any) {
      error(err?.message || 'Failed to duplicate project');
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectName.trim()) return;

    setIsSubmittingCreate(true);
    try {
      if (onCreateProject) {
        await onCreateProject(newProjectName.trim(), newProjectDesc.trim());
      }
      setNewProjectName('');
      setNewProjectDesc('');
      setShowCreateModal(false);
    } catch (err) {
      console.error('Failed to create project:', err);
    } finally {
      setIsSubmittingCreate(false);
    }
  };

  const handleOpenEdit = (project: LocalProject, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingProject(project);
    setEditProjectName(project.name);
    setEditProjectDesc(project.description || '');
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProject || !editProjectName.trim()) return;

    setIsSubmittingEdit(true);
    try {
      if (onUpdateProject) {
        await onUpdateProject(editingProject.id, editProjectName.trim(), editProjectDesc.trim());
      }
      setEditingProject(null);
    } catch (err) {
      console.error('Failed to update project:', err);
    } finally {
      setIsSubmittingEdit(false);
    }
  };

  const handleOpenDelete = (project: LocalProject, e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveMenuProjectId(null);
    setProjectToDelete(project);
  };

  const handleDeleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectToDelete) return;

    setIsSubmittingDelete(true);
    try {
      if (onDeleteProject) {
        await onDeleteProject(projectToDelete.id);
      }
      success(t('projects.deleteSuccess', 'Project deleted successfully'));
      setProjectToDelete(null);
    } catch (err: any) {
      console.error('Failed to delete project:', err);
      error(err?.message || t('projects.deleteError', 'Failed to delete project'));
    } finally {
      setIsSubmittingDelete(false);
    }
  };

  const filteredProjects = projects.filter((p) => {
    const matchesSearch =
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (p.description && p.description.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (p.role && p.role.toLowerCase().includes(searchQuery.toLowerCase()));
    const matchesRole = filterRole === 'all' || (p.role && p.role.toLowerCase() === filterRole.toLowerCase());
    return matchesSearch && matchesRole;
  });

  return (
    <div className="flex-1 flex flex-col h-full bg-background overflow-hidden relative">
      {/* Dashboard Header with Stats */}
      <div className="px-6 py-4 border-b border-outline-variant/60 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 shrink-0 bg-surface-container-low">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h1 className="font-headline-sm text-base font-bold text-on-surface">
              {t('projects.overview', 'Projects Overview')}
            </h1>
            {currentWorkspace && (
              <span className="text-label px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface font-mono border border-outline-variant/60 font-medium">
                {currentWorkspace.name}
              </span>
            )}
            <span className="text-label px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 font-mono font-semibold">
              {projects.length} {projects.length === 1 ? t('projects.title', 'project') : t('projects.title', 'projects')}
            </span>
          </div>
          <p className="font-body-sm text-xs text-on-surface-variant">
            {t('projects.overviewDesc', 'Manage, organize, and inspect your API microservice collections and workspace projects.')}
          </p>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          {onRefresh && (
            <button
              onClick={onRefresh}
              disabled={isLoading}
              className="p-1.5 border border-outline-variant hover:border-outline hover:bg-surface-container-high rounded-xl text-on-surface-variant hover:text-on-surface transition-all flex items-center justify-center cursor-pointer disabled:opacity-50 shadow-2xs"
              title={t('projects.refresh', 'Refresh Projects')}
            >
              <span className={`material-symbols-outlined text-base ${isLoading ? 'animate-spin text-primary' : ''}`}>
                sync
              </span>
            </button>
          )}

          {canCreate && (
            <button
              onClick={() => {
                if (writeBlocked) {
                  error(writeBlockedMessage);
                  return;
                }
                setShowCreateModal(true);
              }}
              disabled={writeBlocked}
              title={writeBlocked ? writeBlockedMessage : undefined}
              className={`shrink-0 font-label-xs text-xs px-3.5 py-1.5 rounded-xl transition-all flex items-center gap-1.5 font-semibold duration-100 ${
                writeBlocked
                  ? 'bg-surface-container-high text-on-surface-variant/40 border border-outline-variant/60 cursor-not-allowed opacity-60'
                  : 'bg-primary hover:bg-primary/90 text-on-primary shadow-2xs hover:shadow-xs active:scale-98 cursor-pointer'
              }`}
            >
              <span className="material-symbols-outlined text-base">add</span>
              {t('projects.createNew', 'Create New Project')}
            </button>
          )}
        </div>
      </div>

      {/* Workspace Disabled Banner */}
      {isWorkspaceDisabled && (
        <div className="mx-6 mt-4 p-3.5 rounded-xl bg-warning/10 border border-warning/30 flex items-center gap-2.5 text-xs text-warning select-none animate-fade-in shrink-0">
          <span className="material-symbols-outlined text-xl text-warning shrink-0">lock</span>
          <span className="flex-1 font-medium">
            {t('projects.workspaceDisabledBanner', 'Ruang kerja ini tidak aktif atau kedaluwarsa. Silakan selesaikan pembayaran tagihan untuk mengaktifkan project.')}
          </span>
        </div>
      )}

      {/* Filter and Search Bar with Quick Filter Pills */}
      <div className="px-6 py-3 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 border-b border-outline-variant/40 bg-surface-container-low/40 shrink-0">
        {/* Search Input with Clear Button */}
        <div className="relative w-full md:w-72">
          <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-on-surface-variant text-base">
            search
          </span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('projects.searchPlaceholder', 'Search projects or role...')}
            className="w-full pl-8 pr-7 py-1.5 bg-surface-container border border-outline-variant hover:border-outline rounded-xl text-xs text-on-surface placeholder:text-on-surface-variant/60 focus:outline-hidden focus:border-primary transition-all shadow-2xs"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface p-0.5 rounded cursor-pointer transition-colors"
              title="Clear search"
            >
              <span className="material-symbols-outlined text-sm">close</span>
            </button>
          )}
        </div>

        {/* Fast Filter Pills (Hidden in Guest Mode) */}
        {!isGuest && (
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {[
            { id: 'all', label: t('projects.filterAll', 'All'), count: projects.length },
            { id: 'owner', label: t('projects.filterOwner', 'Owner'), count: projects.filter((p) => (p.role || '').toLowerCase() === 'owner').length },
            { id: 'admin', label: t('projects.filterAdmin', 'Admin'), count: projects.filter((p) => (p.role || '').toLowerCase() === 'admin').length },
            { id: 'member', label: t('projects.filterMember', 'Member'), count: projects.filter((p) => (p.role || '').toLowerCase() === 'member').length },
          ].map((pill) => {
            const isActive = filterRole === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setFilterRole(pill.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer select-none ${
                  isActive
                    ? 'bg-primary/10 text-primary border border-primary/25 shadow-2xs font-semibold'
                    : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high border border-transparent'
                }`}
              >
                <span>{pill.label}</span>
                <span
                  className={`text-2xs font-mono px-1 rounded ${
                    isActive ? 'bg-primary/20 text-primary font-bold' : 'bg-surface-container text-on-surface-variant'
                  }`}
                >
                  {pill.count}
                </span>
              </button>
            );
          })}
        </div>
        )}
      </div>

      {/* Project Grid */}
      <div
        className="flex-1 overflow-y-auto px-6 py-5"
        onContextMenu={(e) => handleContextMenu(e, null)}
      >
        {filteredProjects.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-56 text-center border border-dashed border-outline-variant/60 rounded-2xl p-6 bg-surface-container-low animate-fade-in">
            <div className="size-12 rounded-xl bg-surface-container flex items-center justify-center text-on-surface-variant/50 mb-2 border border-outline-variant/50 shadow-2xs">
              <span className="material-symbols-outlined text-2xl">folder_off</span>
            </div>
            <h3 className="font-headline-sm text-xs font-semibold text-on-surface">{t('projects.noProjects', 'No Projects Found')}</h3>
            <p className="font-body-sm text-label text-on-surface-variant mt-0.5 max-w-sm">
              {isLoading
                ? t('projects.noProjectsSyncing', 'Syncing projects with server...')
                : isWorkspaceDisabled
                ? t('projects.workspaceDisabledToast', 'Ruang kerja ini tidak aktif atau kedaluwarsa. Pembuatan dan pengelolaan project dinonaktifkan.')
                : canCreate
                ? t('projects.noProjectsDesc', 'No projects found matching the filter. Click "Create Project" to add one.')
                : t('projects.empty', 'No projects found matching the filter.')}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {filteredProjects.map((project) => (
              <div
                key={project.id}
                onClick={() => {
                  if (isWorkspaceDisabled) {
                    error(t('projects.workspaceDisabledToast', 'Ruang kerja ini tidak aktif atau kedaluwarsa. Pembuatan dan pengelolaan project dinonaktifkan.'));
                    return;
                  }
                  if (onOpenProject) {
                    onOpenProject(project);
                  }
                }}
                onContextMenu={(e) => handleContextMenu(e, project)}
                className={`bg-surface-container-low border rounded-xl p-3.5 transition-all duration-150 flex flex-col justify-between shadow-2xs ${
                  isWorkspaceDisabled
                    ? 'opacity-60 border-outline-variant/40 cursor-not-allowed select-none'
                    : 'hover:bg-surface-container border-outline-variant/70 hover:border-outline cursor-pointer group hover:shadow-xs hover:-translate-y-0.5'
                }`}
              >
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <div className="flex items-center gap-1.5 min-w-0 pr-2">
                      <h3 className={`font-headline-sm text-xs font-semibold truncate ${
                        isWorkspaceDisabled ? 'text-on-surface-variant' : 'text-on-surface group-hover:text-primary transition-colors'
                      }`}>
                        {project.name}
                      </h3>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 relative">
                      {project.role && (
                        <span className="font-label-xs text-2xs px-1.5 py-0.5 rounded uppercase tracking-wider font-medium border bg-surface-container-high text-on-surface-variant border-outline-variant">
                          {project.role}
                        </span>
                      )}

                      {/* Card Action Menu Dropdown */}
                      <div className="relative">
                        <button
                          type="button"
                          disabled={writeBlocked}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (writeBlocked) {
                              error(writeBlockedMessage);
                              return;
                            }
                            setActiveMenuProjectId(activeMenuProjectId === project.id ? null : project.id);
                          }}
                          className={`p-1 rounded-md text-on-surface-variant transition-colors flex items-center justify-center ${
                            writeBlocked ? 'opacity-30 cursor-not-allowed' : 'hover:text-on-surface hover:bg-surface-container-high cursor-pointer'
                          }`}
                          title={writeBlocked ? writeBlockedMessage : 'Project actions'}
                        >
                          <span className="material-symbols-outlined text-icon-sm">
                            {writeBlocked ? 'lock' : 'more_vert'}
                          </span>
                        </button>

                        {!writeBlocked && activeMenuProjectId === project.id && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-0 top-full mt-1 w-38 bg-surface border border-outline-variant rounded-xl shadow-xl py-1 z-30 animate-scale-up"
                          >
                            {canEdit(project) && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  setActiveMenuProjectId(null);
                                  handleOpenEdit(project, e);
                                }}
                                className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer transition-colors"
                              >
                                <span className="material-symbols-outlined text-icon-sm text-on-surface-variant">edit</span>
                                <span>{t('projects.editProject', 'Edit Project')}</span>
                              </button>
                            )}

                            {!isGuest && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveMenuProjectId(null);
                                  setSelectedProjectForMembers(project);
                                  setShowMembersModal(true);
                                }}
                                className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer transition-colors"
                              >
                                <span className="material-symbols-outlined text-icon-sm text-on-surface-variant">group</span>
                                <span>{t('projects.manageMembers', 'Manage Members')}</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={(e) => handleDuplicateProject(project, e)}
                              className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer transition-colors"
                            >
                              <span className="material-symbols-outlined text-icon-sm text-on-surface-variant">content_copy</span>
                              <span>{t('projects.duplicate', 'Duplicate')}</span>
                            </button>

                            {canEdit(project) && (
                              <>
                                <div className="my-1 border-t border-outline-variant/50" />
                                <button
                                  type="button"
                                  onClick={(e) => handleOpenDelete(project, e)}
                                  className="w-full px-3 py-1.5 text-left text-xs text-error hover:bg-error/10 flex items-center gap-2 cursor-pointer transition-colors"
                                >
                                  <span className="material-symbols-outlined text-icon-sm text-error">delete</span>
                                  <span>{t('projects.delete', 'Delete Project')}</span>
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <p className="font-body-sm text-xs text-on-surface-variant truncate mt-1">
                    {project.description || 'No description provided'}
                  </p>
                </div>

                <div className="border-t border-outline-variant/40 pt-2.5 mt-3 flex items-center justify-between text-on-surface-variant text-label">
                  <div className="flex items-center gap-1.5 font-mono text-2xs">
                    <span className={`size-1.5 rounded-full inline-block ${
                      isWorkspaceDisabled ? 'bg-warning' : 'bg-success'
                    }`}></span>
                    <span>{isWorkspaceDisabled ? (currentWorkspace?.status || 'inactive') : (project.status || 'active')}</span>
                  </div>

                  {project.created_at && (
                    <div className="flex items-center gap-1 text-on-surface-variant/70 text-2xs font-mono">
                      <span>{new Date(project.created_at).toLocaleDateString()}</span>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Right-click Context Menu */}
      {contextMenu && (
        <div
          style={{
            position: 'fixed',
            left: `${contextMenu.x}px`,
            top: `${contextMenu.y}px`,
            zIndex: 9999,
          }}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
          className="w-48 bg-surface border border-outline-variant rounded-xl shadow-xl py-1 text-xs animate-scale-up"
        >
          {contextMenu.project ? (
            <>
              {onOpenProject && (
                <button
                  type="button"
                  onClick={() => {
                    const target = contextMenu.project!;
                    setContextMenu(null);
                    if (isWorkspaceDisabled) {
                      error(t('projects.workspaceDisabledToast', 'Ruang kerja ini tidak aktif atau kedaluwarsa. Pembuatan dan pengelolaan project dinonaktifkan.'));
                      return;
                    }
                    onOpenProject(target);
                  }}
                  className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <span className="material-symbols-outlined text-icon-sm text-on-surface-variant">open_in_new</span>
                  <span>{t('projects.openProject', 'Open Project')}</span>
                </button>
              )}

              {!writeBlocked && canEdit(contextMenu.project) && (
                <button
                  type="button"
                  onClick={(e) => {
                    const target = contextMenu.project!;
                    setContextMenu(null);
                    handleOpenEdit(target, e);
                  }}
                  className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <span className="material-symbols-outlined text-icon-sm text-on-surface-variant">edit</span>
                  <span>{t('projects.editProject', 'Edit Project')}</span>
                </button>
              )}

              {!writeBlocked && !isGuest && (
                <button
                  type="button"
                  onClick={() => {
                    const target = contextMenu.project!;
                    setContextMenu(null);
                    setSelectedProjectForMembers(target);
                    setShowMembersModal(true);
                  }}
                  className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <span className="material-symbols-outlined text-icon-sm text-on-surface-variant">group</span>
                  <span>{t('projects.manageMembers', 'Manage Members')}</span>
                </button>
              )}

              {!writeBlocked && (
                <button
                  type="button"
                  onClick={(e) => {
                    const target = contextMenu.project!;
                    setContextMenu(null);
                    handleDuplicateProject(target, e);
                  }}
                  className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <span className="material-symbols-outlined text-icon-sm text-on-surface-variant">content_copy</span>
                  <span>{t('projects.duplicate', 'Duplicate')}</span>
                </button>
              )}

              {!writeBlocked && canEdit(contextMenu.project) && (
                <>
                  <div className="my-1 border-t border-outline-variant/50" />
                  <button
                    type="button"
                    onClick={(e) => {
                      const target = contextMenu.project!;
                      setContextMenu(null);
                      handleOpenDelete(target, e);
                    }}
                    className="w-full px-3 py-1.5 text-left text-error hover:bg-error/10 flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <span className="material-symbols-outlined text-icon-sm text-error">delete</span>
                    <span>{t('projects.delete', 'Delete Project')}</span>
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              {canCreate && (
                <button
                  type="button"
                  onClick={() => {
                    setContextMenu(null);
                    if (writeBlocked) {
                      error(writeBlockedMessage);
                      return;
                    }
                    setShowCreateModal(true);
                  }}
                  disabled={writeBlocked}
                  className={`w-full px-3 py-1.5 text-left flex items-center gap-2 transition-colors ${
                    writeBlocked
                      ? 'text-on-surface-variant/40 cursor-not-allowed'
                      : 'text-on-surface hover:bg-surface-container-high cursor-pointer'
                  }`}
                >
                  <span className={`material-symbols-outlined text-icon-sm ${writeBlocked ? 'text-on-surface-variant/40' : 'text-primary'}`}>add</span>
                  <span>{t('projects.createNew', 'Create New Project')}</span>
                </button>
              )}

              {onRefresh && (
                <button
                  type="button"
                  onClick={() => {
                    setContextMenu(null);
                    onRefresh();
                  }}
                  disabled={isLoading}
                  className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
                >
                  <span className={`material-symbols-outlined text-icon-sm text-on-surface-variant ${isLoading ? 'animate-spin' : ''}`}>sync</span>
                  <span>{t('projects.refresh', 'Refresh Projects')}</span>
                </button>
              )}
            </>
          )}
        </div>
      )}

      {/* Create Project Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-md bg-surface-container border border-outline-variant rounded-xl shadow-2xl p-6 relative">
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-outline-variant">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">create_new_folder</span>
                <h3 className="font-headline-sm text-headline-sm text-on-surface">{t('projects.createNew', 'Create New Project')}</h3>
              </div>
              <button
                onClick={() => setShowCreateModal(false)}
                className="text-on-surface-variant hover:text-on-surface transition-colors"
              >
                <span className="material-symbols-outlined text-xl">close</span>
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-4">
              <div>
                <label className="block font-label-xs text-label-xs text-on-surface-variant uppercase tracking-wider mb-1.5">
                  {t('projects.nameLabel', 'Project Name *')}
                </label>
                <input
                  type="text"
                  required
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  placeholder={t('projects.namePlaceholder', 'e.g. Identity Service API')}
                  className="w-full px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-lg text-body-md text-on-surface placeholder:text-on-surface-variant/50 focus:outline-hidden focus:border-primary focus:ring-1 focus:ring-primary transition-colors"
                />
              </div>

              <div>
                <label className="block font-label-xs text-label-xs text-on-surface-variant uppercase tracking-wider mb-1.5">
                  {t('projects.descLabel', 'Description')}
                </label>
                <textarea
                  rows={3}
                  value={newProjectDesc}
                  onChange={(e) => setNewProjectDesc(e.target.value)}
                  placeholder={t('projects.descPlaceholder', 'Summary of API endpoints and service role...')}
                  className="w-full px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-lg text-body-md text-on-surface placeholder:text-on-surface-variant/50 focus:outline-hidden focus:border-primary focus:ring-1 focus:ring-primary transition-colors resize-none"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-outline-variant mt-6">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 border border-outline-variant text-on-surface-variant hover:text-on-surface rounded-lg font-label-xs text-label-xs transition-colors"
                >
                  {t('common.cancel', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingCreate}
                  className="px-4 py-2 bg-primary hover:bg-primary-fixed text-on-primary rounded-lg font-label-xs text-label-xs font-semibold shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <span>{isSubmittingCreate ? t('projects.creating', 'Creating...') : t('projects.create', 'Create Project')}</span>
                  <span className="material-symbols-outlined text-base">arrow_forward</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Project Modal */}
      {editingProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-md bg-surface-container border border-outline-variant rounded-xl shadow-2xl p-6 relative">
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-outline-variant">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">edit_note</span>
                <h3 className="font-headline-sm text-headline-sm text-on-surface">{t('projects.editProject', 'Edit Project')}</h3>
              </div>
              <button
                onClick={() => setEditingProject(null)}
                className="text-on-surface-variant hover:text-on-surface transition-colors"
              >
                <span className="material-symbols-outlined text-xl">close</span>
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="space-y-4">
              <div>
                <label className="block font-label-xs text-label-xs text-on-surface-variant uppercase tracking-wider mb-1.5">
                  {t('projects.nameLabel', 'Project Name *')}
                </label>
                <input
                  type="text"
                  required
                  value={editProjectName}
                  onChange={(e) => setEditProjectName(e.target.value)}
                  placeholder={t('projects.namePlaceholder', 'e.g. Identity Service API')}
                  className="w-full px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-lg text-body-md text-on-surface placeholder:text-on-surface-variant/50 focus:outline-hidden focus:border-primary focus:ring-1 focus:ring-primary transition-colors"
                />
              </div>

              <div>
                <label className="block font-label-xs text-label-xs text-on-surface-variant uppercase tracking-wider mb-1.5">
                  {t('projects.descLabel', 'Description')}
                </label>
                <textarea
                  rows={3}
                  value={editProjectDesc}
                  onChange={(e) => setEditProjectDesc(e.target.value)}
                  placeholder={t('projects.descPlaceholder', 'Summary of API endpoints and service role...')}
                  className="w-full px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-lg text-body-md text-on-surface placeholder:text-on-surface-variant/50 focus:outline-hidden focus:border-primary focus:ring-1 focus:ring-primary transition-colors resize-none"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-outline-variant mt-6">
                <button
                  type="button"
                  onClick={() => setEditingProject(null)}
                  className="px-4 py-2 border border-outline-variant text-on-surface-variant hover:text-on-surface rounded-lg font-label-xs text-label-xs transition-colors"
                >
                  {t('common.cancel', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingEdit}
                  className="px-4 py-2 bg-primary hover:bg-primary-fixed text-on-primary rounded-lg font-label-xs text-label-xs font-semibold shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <span>{isSubmittingEdit ? t('projects.saving', 'Saving...') : t('projects.saveChanges', 'Save Changes')}</span>
                  <span className="material-symbols-outlined text-base">check</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Project Confirmation Modal */}
      {projectToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-md bg-surface-container border border-error/30 rounded-xl shadow-2xl p-6 relative">
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-outline-variant">
              <div className="flex items-center gap-2 text-error">
                <span className="material-symbols-outlined text-error">delete_forever</span>
                <h3 className="font-headline-sm text-headline-sm text-on-surface">
                  {t('projects.deleteTitle', 'Delete Project')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setProjectToDelete(null)}
                className="text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-xl">close</span>
              </button>
            </div>

            <form onSubmit={handleDeleteSubmit} className="space-y-4">
              <div className="bg-error/10 border border-error/20 rounded-lg p-3 text-xs text-on-surface flex items-start gap-2.5">
                <span className="material-symbols-outlined text-error text-lg shrink-0 mt-0.5">warning</span>
                <p>
                  {t('projects.deleteWarning', 'Are you sure you want to delete ')}
                  <strong className="font-semibold text-error font-mono">{projectToDelete.name}</strong>?
                  {' '}{t('projects.deleteDetails', 'This action will remove all requests, folders, and environments in this project.')}
                </p>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-outline-variant mt-6">
                <button
                  type="button"
                  onClick={() => setProjectToDelete(null)}
                  disabled={isSubmittingDelete}
                  className="px-4 py-2 border border-outline-variant text-on-surface-variant hover:text-on-surface rounded-lg font-label-xs text-label-xs transition-colors cursor-pointer"
                >
                  {t('common.cancel', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingDelete}
                  className="px-4 py-2 bg-error hover:bg-error/90 text-on-error rounded-lg font-label-xs text-label-xs font-semibold shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingDelete && (
                    <span className="material-symbols-outlined text-base animate-spin">progress_activity</span>
                  )}
                  <span>{isSubmittingDelete ? t('projects.deleting', 'Deleting...') : t('projects.confirmDelete', 'Delete Project')}</span>
                  {!isSubmittingDelete && (
                    <span className="material-symbols-outlined text-base">delete</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Project Members Modal */}
      {selectedProjectForMembers && currentWorkspace?.id && (
        <ProjectMembersModal
          isOpen={showMembersModal}
          onClose={() => {
            setShowMembersModal(false);
            setSelectedProjectForMembers(null);
          }}
          workspaceId={currentWorkspace.id}
          projectId={selectedProjectForMembers.id}
          projectName={selectedProjectForMembers.name}
          currentUserRole={currentWorkspace.role || 'member'}
          onShowToast={(msg, type) => showToast(msg, type)}
          onSuccess={() => {
            if (onRefresh) onRefresh();
          }}
        />
      )}
    </div>
  );
};

export default ProjectsView;
