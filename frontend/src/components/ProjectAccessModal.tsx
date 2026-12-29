import { compact } from '../lib/compact';
import React, { useState, useEffect } from 'react';
import {
  Button,
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '../../../../core/ui';
import { GetUserProjectAccess, SetUserProjectAccess } from '../../bindings/github.com/kodahq-cloud/api/app';
import * as domain from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { useI18n } from '../utils/i18n';

interface ProjectAccessModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId: string;
  targetMember: domain.TeamMember | null;
  currentUserRole?: string;
  onSuccess?: () => void;
  onShowToast?: (message: string, type: 'success' | 'error') => void;
}

interface EditableProjectAccess {
  project_id: string;
  project_name: string;
  project_description: string;
  has_access: boolean;
  role: string;
  can_manage: boolean;
}

export const ProjectAccessModal: React.FC<ProjectAccessModalProps> = ({
  isOpen,
  onClose,
  workspaceId,
  targetMember,
  currentUserRole = 'member',
  onSuccess,
  onShowToast,
}) => {
  const { t } = useI18n();
  const [projects, setProjects] = useState<EditableProjectAccess[]>([]);
  const [canManageOverall, setCanManageOverall] = useState<boolean>(false);
  const [targetUserRole, setTargetUserRole] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    if (isOpen && workspaceId && targetMember) {
      loadAccess();
    } else {
      setProjects([]);
      setErrorMsg('');
      setSearchQuery('');
    }
  }, [isOpen, workspaceId, targetMember]);

  const loadAccess = async () => {
    if (!targetMember) return;
    setIsLoading(true);
    setErrorMsg('');
    try {
      const res = await GetUserProjectAccess(workspaceId, targetMember.user_id || targetMember.id);
      if (res) {
        setCanManageOverall(res.can_manage);
        setTargetUserRole(res.target_user_role || targetMember.role || 'member');
        const list = compact(res.projects).map((p) => ({
          project_id: p.project_id,
          project_name: p.project_name,
          project_description: p.project_description || '',
          has_access: !!p.has_access,
          role: p.role || 'member',
          can_manage: p.can_manage,
        }));
        setProjects(list);
      }
    } catch (err: any) {
      console.error('Failed to load project access:', err);
      setErrorMsg(err?.message || 'Failed to load project access details.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleToggleAccess = (projectId: string) => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.project_id === projectId && p.can_manage) {
          const nextAccess = !p.has_access;
          return {
            ...p,
            has_access: nextAccess,
            role: nextAccess && !p.role ? 'member' : p.role,
          };
        }
        return p;
      })
    );
  };

  const handleRoleChange = (projectId: string, newRole: string) => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.project_id === projectId && p.can_manage) {
          return { ...p, role: newRole };
        }
        return p;
      })
    );
  };

  const handleSelectAllManageable = () => {
    setProjects((prev) =>
      prev.map((p) => (p.can_manage ? { ...p, has_access: true, role: p.role || 'member' } : p))
    );
  };

  const handleDeselectAllManageable = () => {
    setProjects((prev) =>
      prev.map((p) => (p.can_manage ? { ...p, has_access: false } : p))
    );
  };

  const handleSave = async () => {
    if (!targetMember) return;
    setIsSaving(true);
    setErrorMsg('');

    try {
      const assignments: domain.ProjectAccessAssignment[] = projects
        .filter((p) => p.can_manage)
        .map((p) => ({
          project_id: p.project_id,
          has_access: p.has_access,
          role: p.role || 'member',
        }));

      await SetUserProjectAccess(workspaceId, targetMember.user_id || targetMember.id, assignments);
      if (onShowToast) {
        onShowToast(`Project access updated for ${targetMember.name}`, 'success');
      }
      if (onSuccess) {
        onSuccess();
      }
      onClose();
    } catch (err: any) {
      console.error('Failed to save project access:', err);
      setErrorMsg(err?.message || 'Failed to update project access permissions.');
    } finally {
      setIsSaving(false);
    }
  };

  if (!targetMember) return null;

  const isOwner = currentUserRole.toLowerCase() === 'owner';
  const isAdmin = currentUserRole.toLowerCase() === 'admin';
  const targetIsOwner = (targetMember.role || targetUserRole || '').toLowerCase() === 'owner';

  const filteredProjects = projects.filter((p) =>
    p.project_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    p.project_description.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const activeCount = projects.filter((p) => p.has_access).length;
  const manageableCount = projects.filter((p) => p.can_manage).length;

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      overlayClassName="z-50 animate-in fade-in duration-200"
      className="bg-surface-container-low border-outline-variant/80 rounded-2xl w-full max-w-2xl shadow-2xl max-h-[90vh]"
    >
      {/* Header */}
      <DialogHeader className="p-5 border-outline-variant/60 bg-surface-container/50">
        <div className="flex items-center gap-3">
          <div className="size-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
            <span className="material-symbols-outlined text-xl">folder_supervised</span>
          </div>
          <div>
            <DialogTitle className="text-base font-bold text-on-surface flex items-center gap-2">
              {t('projectAccess.title', 'Project Access Control')}
              <span className="text-xs font-normal text-on-surface-variant font-mono">
                ({activeCount} / {projects.length} accessible)
              </span>
            </DialogTitle>
            <DialogDescription className="text-xs text-on-surface-variant flex items-center gap-1.5 mt-0.5">
              Member: <span className="font-medium text-on-surface">{targetMember.name}</span>
              <span className="text-outline">·</span>
              <span className="font-mono text-label text-on-surface-variant">{targetMember.email}</span>
              <span className="px-1.5 py-0.2 rounded text-2xs font-semibold uppercase bg-surface-container-highest text-primary border border-outline-variant">
                {targetMember.role}
              </span>
            </DialogDescription>
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          className="text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest"
          title="Close"
        >
          <span className="material-symbols-outlined text-lg">close</span>
        </Button>
      </DialogHeader>

        {/* Notice & Search Bar */}
        <div className="px-5 py-3 border-b border-outline-variant/40 bg-surface-container-low space-y-2.5">
          {targetIsOwner && (
            <div className="p-2.5 rounded-lg bg-primary/10 border border-primary/20 text-primary flex items-center gap-2 text-xs">
              <span className="material-symbols-outlined text-base shrink-0">info</span>
              <span>Workspace Owners automatically have full access to all workspace projects.</span>
            </div>
          )}

          {!isOwner && isAdmin && (
            <div className="p-2.5 rounded-lg bg-primary-hover/10 border border-primary/20 text-primary flex items-center gap-2 text-xs">
              <span className="material-symbols-outlined text-base shrink-0">admin_panel_settings</span>
              <span>
                As Workspace Admin, you can grant or edit access only for projects where you have been assigned as <strong>Project Admin</strong> by the Owner.
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-error/10 border border-error/20 text-error flex items-center gap-2 text-xs">
              <span className="material-symbols-outlined text-base shrink-0">error</span>
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <div className="relative flex-1">
              <span className="material-symbols-outlined absolute left-3 top-2 text-on-surface-variant text-base pointer-events-none z-10">
                search
              </span>
              <Input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search projects..."
                className="pl-8 pr-3 py-1.5 bg-surface-container-lowest border-outline-variant text-on-surface placeholder:text-on-surface-variant/50 focus:border-primary"
              />
            </div>

            {canManageOverall && manageableCount > 0 && !targetIsOwner && (
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleSelectAllManageable}
                  className="bg-surface-container hover:bg-surface-container-high text-on-surface border-outline-variant rounded"
                >
                  Select All
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDeselectAllManageable}
                  className="bg-surface-container hover:bg-surface-container-high text-on-surface-variant border-outline-variant rounded"
                >
                  Deselect All
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Project List */}
        <DialogBody className="p-5 divide-y divide-outline-variant/30 space-y-1">
          {isLoading && (
            <div className="py-12 text-center text-on-surface-variant space-y-2">
              <span className="material-symbols-outlined text-icon-xl text-primary animate-spin">sync</span>
              <p className="text-xs">Loading project permissions...</p>
            </div>
          )}

          {!isLoading && filteredProjects.length === 0 && (
            <div className="py-12 text-center text-on-surface-variant">
              <span className="material-symbols-outlined text-icon-hero text-outline-variant mb-1">folder_off</span>
              <p className="text-sm font-medium text-on-surface">No projects found</p>
              <p className="text-xs text-on-surface-variant mt-0.5">
                {searchQuery ? 'Try changing your search terms' : 'No projects created in this workspace yet.'}
              </p>
            </div>
          )}

          {!isLoading && filteredProjects.map((p) => {
            const isManageable = p.can_manage && !targetIsOwner;

            return (
              <div
                key={p.project_id}
                className={`py-3 px-3.5 rounded-xl transition-colors flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
                  p.has_access
                    ? 'bg-surface-container/60 hover:bg-surface-container'
                    : 'bg-transparent hover:bg-surface-container/30 opacity-75'
                }`}
              >
                {/* Left: Checkbox & Name */}
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <label className="flex items-center gap-2.5 cursor-pointer mt-0.5">
                    <input
                      type="checkbox"
                      checked={p.has_access}
                      disabled={!isManageable}
                      onChange={() => handleToggleAccess(p.project_id)}
                      className="size-4 rounded border-outline text-primary focus:ring-primary/20 accent-primary cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                    />
                  </label>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-xs text-on-surface truncate">
                        {p.project_name}
                      </span>
                      {p.has_access && (
                        <span className="px-1.5 py-0.2 rounded text-2xs font-semibold uppercase bg-primary/10 text-primary border border-primary/20">
                          Active
                        </span>
                      )}
                      {!p.can_manage && !targetIsOwner && (
                        <span
                          className="px-1.5 py-0.2 rounded text-2xs font-medium bg-surface-container-highest text-on-surface-variant border border-outline-variant"
                          title="Requires project admin access from Owner"
                        >
                          View Only
                        </span>
                      )}
                    </div>
                    {p.project_description && (
                      <p className="text-label text-on-surface-variant truncate mt-0.5 max-w-md">
                        {p.project_description}
                      </p>
                    )}
                  </div>
                </div>

                {/* Right: Project Role Selector */}
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <span className="text-label text-on-surface-variant font-medium">Role:</span>
                  <div className="relative">
                    <select
                      value={p.role || 'member'}
                      disabled={!isManageable || !p.has_access}
                      onChange={(e) => handleRoleChange(p.project_id, e.target.value)}
                      className="bg-surface-container-lowest border border-outline-variant text-on-surface text-xs rounded-lg pl-2.5 pr-7 py-1 focus:outline-hidden focus:border-primary disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer appearance-none"
                    >
                      <option value="admin" className="bg-surface-container-lowest text-on-surface">Admin (Full Control)</option>
                      <option value="member" className="bg-surface-container-lowest text-on-surface">Member (Editor)</option>
                      <option value="read_only" className="bg-surface-container-lowest text-on-surface">Read Only (Viewer)</option>
                    </select>
                    <span className="material-symbols-outlined text-base text-on-surface-variant pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2">
                      expand_more
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </DialogBody>

        {/* Footer Actions */}
        <DialogFooter className="p-4 border-outline-variant/60 justify-between bg-surface-container/50">
          <span className="text-xs text-on-surface-variant">
            {canManageOverall && !targetIsOwner
              ? `${manageableCount} manageable projects`
              : 'View-only permissions mode'}
          </span>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={onClose}
              disabled={isSaving}
              className="border-outline-variant hover:bg-surface-container-high text-on-surface"
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            {canManageOverall && !targetIsOwner && (
              <Button
                onClick={handleSave}
                disabled={isSaving || isLoading}
                className="bg-primary hover:bg-primary/90 text-on-primary font-semibold shadow-sm"
              >
                {isSaving ? (
                  <>
                    <span className="material-symbols-outlined text-icon-sm animate-spin">sync</span>
                    {t('projects.saving', 'Saving...')}
                  </>
                ) : (
                  <>
                    <span className="material-symbols-outlined text-icon-sm">check</span>
                    {t('projects.saveChanges', 'Save Changes')}
                  </>
                )}
              </Button>
            )}
          </div>
        </DialogFooter>
    </Dialog>
  );
};
