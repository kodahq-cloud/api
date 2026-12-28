import { compact } from '../lib/compact';
import React, { useState, useEffect } from 'react';
import { GetProjectMembers, SetProjectMembers } from '../../bindings/github.com/kodahq-cloud/api/app';
import * as domain from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { useI18n } from '../utils/i18n';

interface ProjectMembersModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId: string;
  projectId: string;
  projectName?: string;
  currentUserRole?: string;
  onSuccess?: () => void;
  onShowToast?: (message: string, type: 'success' | 'error') => void;
}

interface EditableMemberDetail {
  user_id: string;
  name: string;
  email: string;
  workspace_role: string;
  has_access: boolean;
  project_role: string;
  can_manage: boolean;
}

export const ProjectMembersModal: React.FC<ProjectMembersModalProps> = ({
  isOpen,
  onClose,
  workspaceId,
  projectId,
  projectName = 'Project',
  currentUserRole = 'member',
  onSuccess,
  onShowToast,
}) => {
  const { t } = useI18n();
  const [members, setMembers] = useState<EditableMemberDetail[]>([]);
  const [canManageOverall, setCanManageOverall] = useState<boolean>(false);
  const [currentProjectName, setCurrentProjectName] = useState<string>(projectName);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    if (isOpen && workspaceId && projectId) {
      loadMembers();
    } else {
      setMembers([]);
      setErrorMsg('');
      setSearchQuery('');
    }
  }, [isOpen, workspaceId, projectId]);

  const loadMembers = async () => {
    setIsLoading(true);
    setErrorMsg('');
    try {
      const res = await GetProjectMembers(workspaceId, projectId);
      if (res) {
        setCanManageOverall(res.can_manage);
        if (res.project_name) {
          setCurrentProjectName(res.project_name);
        }
        const list = compact(res.members).map((m) => ({
          user_id: m.user_id,
          name: m.name || '',
          email: m.email || '',
          workspace_role: m.workspace_role || 'member',
          has_access: !!m.has_access,
          project_role: m.project_role || 'member',
          can_manage: m.can_manage,
        }));
        setMembers(list);
      }
    } catch (err: any) {
      console.error('Failed to load project members:', err);
      setErrorMsg(err?.message || 'Failed to load project members.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleToggleAccess = (userId: string) => {
    setMembers((prev) =>
      prev.map((m) => {
        if (m.user_id === userId && m.can_manage) {
          const nextAccess = !m.has_access;
          return {
            ...m,
            has_access: nextAccess,
            project_role: nextAccess && !m.project_role ? 'member' : m.project_role,
          };
        }
        return m;
      })
    );
  };

  const handleRoleChange = (userId: string, newRole: string) => {
    setMembers((prev) =>
      prev.map((m) => {
        if (m.user_id === userId && m.can_manage) {
          return { ...m, project_role: newRole };
        }
        return m;
      })
    );
  };

  const handleSelectAllManageable = () => {
    setMembers((prev) =>
      prev.map((m) =>
        m.can_manage ? { ...m, has_access: true, project_role: m.project_role || 'member' } : m
      )
    );
  };

  const handleDeselectAllManageable = () => {
    setMembers((prev) =>
      prev.map((m) => (m.can_manage ? { ...m, has_access: false } : m))
    );
  };

  const handleSave = async () => {
    setIsSaving(true);
    setErrorMsg('');

    try {
      const assignments: domain.ProjectMemberAssignment[] = members
        .filter((m) => m.can_manage)
        .map((m) => ({
          user_id: m.user_id,
          has_access: m.has_access,
          role: m.project_role || 'member',
        }));

      await SetProjectMembers(workspaceId, projectId, assignments);
      if (onShowToast) {
        onShowToast(`Members updated for project "${currentProjectName}"`, 'success');
      }
      if (onSuccess) {
        onSuccess();
      }
      onClose();
    } catch (err: any) {
      console.error('Failed to save project members:', err);
      setErrorMsg(err?.message || 'Failed to update project members.');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  const isWorkspaceOwner = currentUserRole.toLowerCase() === 'owner';
  const isWorkspaceAdmin = currentUserRole.toLowerCase() === 'admin';

  const filteredMembers = members.filter((m) =>
    m.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    m.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
    m.workspace_role.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const activeCount = members.filter((m) => m.has_access).length;
  const manageableCount = members.filter((m) => m.can_manage).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-surface-container-low border border-outline-variant/80 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="p-5 border-b border-outline-variant/60 flex items-center justify-between bg-surface-container/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
              <span className="material-symbols-outlined text-[20px]">group_add</span>
            </div>
            <div>
              <h2 className="text-base font-bold text-on-surface flex items-center gap-2">
                {t('projectMembers.title', 'Manage Project Members')}
                <span className="text-xs font-normal text-on-surface-variant font-mono">
                  ({activeCount} / {members.length} members with access)
                </span>
              </h2>
              <p className="text-xs text-on-surface-variant flex items-center gap-1.5 mt-0.5">
                Project: <span className="font-semibold text-on-surface">{currentProjectName}</span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest transition-colors cursor-pointer"
            title="Close"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        {/* Notice & Search Bar */}
        <div className="px-5 py-3 border-b border-outline-variant/40 bg-surface-container-low space-y-2.5">
          {!isWorkspaceOwner && isWorkspaceAdmin && (
            <div className="p-2.5 rounded-lg bg-[var(--koda-accent-hover)]/10 border border-[var(--koda-accent)]/20 text-[var(--koda-accent)] flex items-center gap-2 text-xs">
              <span className="material-symbols-outlined text-[16px] shrink-0">admin_panel_settings</span>
              <span>
                As Project Admin, you can grant or change access for workspace <strong>Members</strong> only. Workspace Owner and Admins have fixed permissions.
              </span>
            </div>
          )}

          {!canManageOverall && (
            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center gap-2 text-xs">
              <span className="material-symbols-outlined text-[16px] shrink-0">visibility</span>
              <span>You are viewing project members in read-only mode (Project Admin or Owner permissions required to edit).</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-error/10 border border-error/20 text-error flex items-center gap-2 text-xs">
              <span className="material-symbols-outlined text-[16px] shrink-0">error</span>
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <div className="relative flex-1">
              <span className="material-symbols-outlined absolute left-3 top-2 text-on-surface-variant text-[16px]">
                search
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search team member by name or email..."
                className="w-full pl-8 pr-3 py-1.5 bg-surface-container-lowest border border-outline-variant rounded-lg text-xs text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none focus:border-primary"
              />
            </div>

            {canManageOverall && manageableCount > 0 && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleSelectAllManageable}
                  className="px-2 py-1 bg-surface-container hover:bg-surface-container-high text-on-surface border border-outline-variant rounded text-[11px] font-medium transition-colors cursor-pointer"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={handleDeselectAllManageable}
                  className="px-2 py-1 bg-surface-container hover:bg-surface-container-high text-on-surface-variant border border-outline-variant rounded text-[11px] font-medium transition-colors cursor-pointer"
                >
                  Deselect All
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Member List */}
        <div className="flex-1 overflow-y-auto p-5 divide-y divide-outline-variant/30 space-y-1">
          {isLoading && (
            <div className="py-12 text-center text-on-surface-variant space-y-2">
              <span className="material-symbols-outlined text-[28px] text-primary animate-spin">sync</span>
              <p className="text-xs">Loading project members...</p>
            </div>
          )}

          {!isLoading && filteredMembers.length === 0 && (
            <div className="py-12 text-center text-on-surface-variant">
              <span className="material-symbols-outlined text-[40px] text-outline-variant mb-1">group_off</span>
              <p className="text-sm font-medium text-on-surface">No team members found</p>
              <p className="text-xs text-on-surface-variant mt-0.5">
                {searchQuery ? 'Try changing your search terms' : 'No workspace members available.'}
              </p>
            </div>
          )}

          {!isLoading && filteredMembers.map((m) => {
            const isOwner = m.workspace_role.toLowerCase() === 'owner';
            const isManageable = m.can_manage && !isOwner;

            return (
              <div
                key={m.user_id}
                className={`py-3 px-3.5 rounded-xl transition-colors flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
                  m.has_access
                    ? 'bg-surface-container/60 hover:bg-surface-container'
                    : 'bg-transparent hover:bg-surface-container/30 opacity-75'
                }`}
              >
                {/* Left: Checkbox, Avatar, Name & Role */}
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <label className="flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={m.has_access}
                      disabled={!isManageable}
                      onChange={() => handleToggleAccess(m.user_id)}
                      className="w-4 h-4 rounded border-outline text-primary focus:ring-primary/20 accent-primary cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                    />
                  </label>

                  <div className="w-8 h-8 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center font-bold text-xs text-primary shrink-0">
                    {(m.name || 'U').charAt(0).toUpperCase()}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-xs text-on-surface truncate">
                        {m.name || 'Unnamed User'}
                      </span>
                      <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold uppercase bg-surface-container-highest text-primary border border-outline-variant">
                        {m.workspace_role}
                      </span>
                      {isOwner && (
                        <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold uppercase bg-primary/10 text-primary border border-primary/20">
                          Full Access
                        </span>
                      )}
                      {!m.can_manage && !isOwner && (
                        <span
                          className="px-1.5 py-0.2 rounded text-[10px] font-medium bg-surface-container-highest text-on-surface-variant border border-outline-variant"
                          title="Permission cannot be modified"
                        >
                          View Only
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-mono text-on-surface-variant truncate mt-0.5">
                      {m.email}
                    </p>
                  </div>
                </div>

                {/* Right: Role Selector */}
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <span className="text-[11px] text-on-surface-variant font-medium">Project Role:</span>
                  {isOwner ? (
                    <span className="text-xs font-semibold text-primary px-2 py-1 bg-primary/10 border border-primary/20 rounded-lg">
                      Owner
                    </span>
                  ) : (
                    <div className="relative">
                      <select
                        value={m.project_role || 'member'}
                        disabled={!isManageable || !m.has_access}
                        onChange={(e) => handleRoleChange(m.user_id, e.target.value)}
                        className="bg-surface-container-lowest border border-outline-variant text-on-surface text-xs rounded-lg pl-2.5 pr-7 py-1 focus:outline-none focus:border-primary disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer appearance-none"
                      >
                        <option value="admin" className="bg-surface-container-lowest text-on-surface">Admin (Full Control)</option>
                        <option value="member" className="bg-surface-container-lowest text-on-surface">Member (Editor)</option>
                        <option value="read_only" className="bg-surface-container-lowest text-on-surface">Read Only (Viewer)</option>
                      </select>
                      <span className="material-symbols-outlined text-[16px] text-on-surface-variant pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2">
                        expand_more
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-outline-variant/60 flex items-center justify-between bg-surface-container/50">
          <span className="text-xs text-on-surface-variant">
            {canManageOverall
              ? `${manageableCount} manageable member(s)`
              : 'View-only permissions mode'}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-3.5 py-1.5 rounded-lg border border-outline-variant hover:bg-surface-container-high text-xs font-medium text-on-surface transition-colors cursor-pointer disabled:opacity-50"
            >
              {t('common.cancel', 'Cancel')}
            </button>
            {canManageOverall && (
              <button
                type="button"
                onClick={handleSave}
                disabled={isSaving || isLoading}
                className="px-4 py-1.5 rounded-lg bg-primary hover:bg-primary/90 text-on-primary text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm disabled:opacity-50"
              >
                {isSaving ? (
                  <>
                    <span className="material-symbols-outlined text-[15px] animate-spin">sync</span>
                    {t('projects.saving', 'Saving...')}
                  </>
                ) : (
                  <>
                    <span className="material-symbols-outlined text-[15px]">check</span>
                    {t('projects.saveChanges', 'Save Changes')}
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
