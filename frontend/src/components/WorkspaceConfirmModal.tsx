import React, { useState } from 'react';
import { useI18n } from '../utils/i18n';

export type WorkspaceActionType = 'delete' | 'leave' | 'downgrade' | 'remove_member';

interface WorkspaceConfirmModalProps {
  isOpen: boolean;
  type: WorkspaceActionType;
  workspaceName: string;
  targetMemberName?: string;
  targetMemberEmail?: string;
  activeMemberCount?: number;
  onClose: () => void;
  onConfirm: (password?: string) => Promise<void>;
}

export const WorkspaceConfirmModal: React.FC<WorkspaceConfirmModalProps> = ({
  isOpen,
  type,
  workspaceName,
  targetMemberName,
  targetMemberEmail,
  activeMemberCount = 0,
  onClose,
  onConfirm,
}) => {
  const { t } = useI18n();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const requiresPassword = type === 'delete' || type === 'leave';
  const isDowngradeBlocked = type === 'downgrade' && activeMemberCount > 2;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (requiresPassword && !password.trim()) {
      setError('Password is required to confirm this action.');
      return;
    }
    if (isDowngradeBlocked) {
      setError('Cannot downgrade. Active members must be 2 or fewer. Please remove extra members first.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      await onConfirm(password);
      setPassword('');
      onClose();
    } catch (err: any) {
      console.error(`Failed to execute ${type}:`, err);
      const msg = typeof err === 'string' ? err : err?.message || 'Action failed. Please check your input and try again.';
      setError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const getModalConfig = () => {
    switch (type) {
      case 'delete':
        return {
          title: t('confirm.deleteWorkspaceTitle', 'Delete Workspace Permanently'),
          icon: 'delete_forever',
          iconBg: 'bg-error-container/20 text-error border-error/30',
          confirmText: t('confirm.delete', 'Yes, Delete Permanently'),
          confirmBtnBg: 'bg-error hover:bg-error/90 text-on-error',
          badgeText: 'Permanent Action',
          warningMessage:
            t('confirm.deleteWorkspaceWarning', 'This action is permanent and cannot be undone. All workspace collections, projects, and member associations will be erased permanently.'),
          promptMessage: `Are you sure you want to delete "${workspaceName}"?`,
        };
      case 'leave':
        return {
          title: t('confirm.leaveWorkspaceTitle', 'Leave Workspace'),
          icon: 'exit_to_app',
          iconBg: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
          confirmText: t('confirm.leave', 'Yes, Leave Workspace'),
          confirmBtnBg: 'bg-amber-500 hover:bg-amber-600 text-black',
          badgeText: 'Irreversible',
          warningMessage:
            t('confirm.leaveWorkspaceWarning', 'You will immediately lose access to this workspace and all its projects. This action cannot be rolled back without a new invitation from the workspace owner.'),
          promptMessage: `Are you sure you want to leave "${workspaceName}"?`,
        };
      case 'downgrade':
        return {
          title: t('workspace.downgradePlan', 'Downgrade to Free Plan'),
          icon: 'arrow_downward',
          iconBg: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
          confirmText: t('workspace.downgradePlan', 'Yes, Downgrade to Free'),
          confirmBtnBg: 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white',
          badgeText: 'Downgrade Plan',
          warningMessage:
            'Free plan has a maximum capacity of 2 member seats. You can only have 1 active Free workspace per account.',
          promptMessage: `Are you sure you want to downgrade "${workspaceName}" to the Free plan?`,
        };
      case 'remove_member':
        return {
          title: t('confirm.removeMemberTitle', 'Remove Member'),
          icon: 'person_remove',
          iconBg: 'bg-error-container/20 text-error border-error/30',
          confirmText: t('confirm.remove', 'Yes, Remove Member'),
          confirmBtnBg: 'bg-error hover:bg-error/90 text-on-error',
          badgeText: 'Remove Member',
          warningMessage:
            t('confirm.removeMemberWarning', 'The member will lose all access to this workspace and will need to be re-invited to rejoin.'),
          promptMessage: `Are you sure you want to remove ${targetMemberName || 'this user'} (${targetMemberEmail || ''}) from "${workspaceName}"?`,
        };
    }
  };

  const config = getModalConfig();

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-md bg-surface-container border border-outline-variant rounded-2xl shadow-2xl overflow-hidden animate-scale-up">
        {/* Header */}
        <div className="p-5 border-b border-outline-variant flex items-center justify-between bg-surface-container-high">
          <div className="flex items-center gap-2.5">
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center border ${config.iconBg}`}>
              <span className="material-symbols-outlined text-[20px]">{config.icon}</span>
            </div>
            <div>
              <h3 className="font-headline-sm text-base font-bold text-on-surface">{config.title}</h3>
              <span className="text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.2 rounded bg-surface-container-highest text-on-surface-variant">
                {config.badgeText}
              </span>
            </div>
          </div>
          <button
            onClick={() => {
              if (!isSubmitting) {
                setPassword('');
                setError(null);
                onClose();
              }
            }}
            disabled={isSubmitting}
            className="text-on-surface-variant hover:text-on-surface transition-colors p-1 rounded hover:bg-surface-container-highest disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Content Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* Warning Banner */}
          <div className="p-3.5 bg-error-container/15 border border-error/30 rounded-xl flex items-start gap-2.5">
            <span className="material-symbols-outlined text-error text-[20px] shrink-0 mt-0.5">
              warning
            </span>
            <p className="text-xs text-on-surface font-medium leading-relaxed">
              {config.warningMessage}
            </p>
          </div>

          {/* Question / Prompt */}
          <p className="text-sm font-semibold text-on-surface">
            {config.promptMessage}
          </p>

          {/* Downgrade block warning if > 2 active members */}
          {isDowngradeBlocked && (
            <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs space-y-1 text-amber-300">
              <p className="font-bold flex items-center gap-1">
                <span className="material-symbols-outlined text-[16px]">info</span>
                Active Members Limit Exceeded
              </p>
              <p className="text-on-surface-variant">
                You currently have <strong className="text-on-surface">{activeMemberCount}</strong> active members. Free plan allows at most <strong>2</strong> members. Please remove extra members before downgrading.
              </p>
            </div>
          )}

          {/* Password Input for Delete and Leave */}
          {requiresPassword && (
            <div className="space-y-1.5 pt-1">
              <label className="block font-label-xs text-label-xs text-on-surface-variant uppercase tracking-wider font-semibold">
                Confirm your password *
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password..."
                  className="w-full px-3 py-2 pr-10 bg-surface-container-lowest border border-outline-variant rounded-xl text-body-sm text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none focus:border-primary text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface p-0.5"
                >
                  <span className="material-symbols-outlined text-[18px]">
                    {showPassword ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="p-3 bg-error/10 border border-error/30 rounded-xl text-error text-xs flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px] shrink-0">error</span>
              <span>{error}</span>
            </div>
          )}

          {/* Buttons: Yes / No */}
          <div className="pt-3 flex items-center justify-end gap-2.5 border-t border-outline-variant">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => {
                setPassword('');
                setError(null);
                onClose();
              }}
              className="px-4 py-2 border border-outline-variant text-on-surface-variant hover:text-on-surface rounded-xl font-label-xs text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {t('common.cancel', 'No, Cancel')}
            </button>
            <button
              type="submit"
              disabled={isSubmitting || (requiresPassword && !password.trim()) || isDowngradeBlocked}
              className={`px-4 py-2 rounded-xl font-label-xs text-xs font-bold shadow-md transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${config.confirmBtnBg}`}
            >
              {isSubmitting ? (
                <>
                  <span className="material-symbols-outlined text-[16px] animate-spin">
                    progress_activity
                  </span>
                  <span>{t('common.loading', 'Processing...')}</span>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[16px]">check</span>
                  <span>{config.confirmText}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
