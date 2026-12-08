import React from 'react';
import { LocalProject } from '../../types/workspace';
import {
  ApiFolder,
  ApiRequestItem,
  Environment,
  CookieItem,
  VariableHoverState,
} from '../../types/request';
import { EnvironmentModal } from './EnvironmentModal';
import { CookieJarModal } from './CookieJarModal';
import { EditProjectModal } from './EditProjectModal';
import { DeleteConfirmModal } from './DeleteConfirmModal';
import { SaveTargetModal } from './SaveTargetModal';
import { UnsavedChangesModal } from './UnsavedChangesModal';
import { ImportPostmanModal } from './ImportPostmanModal';
import { ImportCurlModal } from './ImportCurlModal';
import { ExportCollectionModal } from './ExportCollectionModal';
import { ApiDocsModal } from './ApiDocsModal';
import { MockServerModal } from './MockServerModal';
import { VariableHoverPopup } from './VariableHoverPopup';
import { SaveEnvironment } from '../../../bindings/github.com/kodahq-cloud/api/app';
import { generateUUID } from '../../utils/uuid';
import { useToast } from '../Toast';

export interface UnsavedClosingTabState {
  mode: 'single' | 'other' | 'all';
  targetTabId?: string;
  closingTabIds: string[];
  dirtyTabIds: string[];
  name: string;
}

interface RequestViewModalsProps {
  activeProjectId: string;
  currentProject?: LocalProject;
  folders: ApiFolder[];
  requests: ApiRequestItem[];
  environments: Environment[];
  setEnvironments: React.Dispatch<React.SetStateAction<Environment[]>>;
  activeEnvironmentId: string;
  setActiveEnvironmentId: (id: string) => void;
  activeEnvironment: Environment | null;
  currentRequest: ApiRequestItem | null;
  projectCookies: CookieItem[];
  saveCookies: (cookies: CookieItem[]) => void;
  // Modals state
  showEnvModal: boolean;
  setShowEnvModal: (open: boolean) => void;
  showCookieJarModal: boolean;
  setShowCookieJarModal: (open: boolean) => void;
  showEditProjectModal: boolean;
  setShowEditProjectModal: (open: boolean) => void;
  deleteTarget: { id: string; name: string; type: 'folder' | 'request'; ids?: string[] } | null;
  setDeleteTarget: (target: { id: string; name: string; type: 'folder' | 'request'; ids?: string[] } | null) => void;
  saveTargetReq: ApiRequestItem | null;
  setSaveTargetReq: (req: ApiRequestItem | null) => void;
  unsavedClosingTab: UnsavedClosingTabState | null;
  setUnsavedClosingTab: (state: UnsavedClosingTabState | null) => void;
  isImportPostmanOpen: boolean;
  setIsImportPostmanOpen: (open: boolean) => void;
  isImportCurlOpen: boolean;
  setIsImportCurlOpen: (open: boolean) => void;
  isExportModalOpen: boolean;
  setIsExportModalOpen: (open: boolean) => void;
  isApiDocsOpen?: boolean;
  setIsApiDocsOpen?: (open: boolean) => void;
  isMockServerOpen?: boolean;
  setIsMockServerOpen?: (open: boolean) => void;
  onEditMock?: (req: ApiRequestItem) => void;
  onDeleteMock?: (req: ApiRequestItem) => Promise<void> | void;
  hoverVar: VariableHoverState | null;
  setHoverVar: (hover: VariableHoverState | null) => void;
  cancelHoverClose: () => void;
  scheduleHoverClose: (delay?: number) => void;
  // Handlers
  onRenameProject?: (projectId: string, newName: string, newDescription?: string) => Promise<void>;
  onConfirmDelete: () => Promise<void>;
  onSaveTargetConfirm: (name: string, folderId?: string) => Promise<void>;
  onUnsavedDiscard: () => void;
  onUnsavedSave: () => Promise<void>;
  onUnsavedDiscardAll: () => void;
  onUnsavedSaveAll: () => Promise<void>;
  handleImportPostman: (
    folders: ApiFolder[],
    requests: ApiRequestItem[],
    collectionName?: string,
    targetOption?: any,
    environments?: Environment[]
  ) => Promise<void>;
  handleImportCurlAsNew: (curlReq: ApiRequestItem, targetOption?: any) => Promise<void>;
  handleApplyCurlToCurrent: (curlReq: ApiRequestItem) => void;
  handleUpdateRequest: (updates: Partial<ApiRequestItem>) => void;
}

export const RequestViewModals: React.FC<RequestViewModalsProps> = ({
  activeProjectId,
  currentProject,
  folders,
  requests,
  environments,
  setEnvironments,
  activeEnvironmentId,
  setActiveEnvironmentId,
  activeEnvironment,
  currentRequest,
  projectCookies,
  saveCookies,
  showEnvModal,
  setShowEnvModal,
  showCookieJarModal,
  setShowCookieJarModal,
  showEditProjectModal,
  setShowEditProjectModal,
  deleteTarget,
  setDeleteTarget,
  saveTargetReq,
  setSaveTargetReq,
  unsavedClosingTab,
  setUnsavedClosingTab,
  isImportPostmanOpen,
  setIsImportPostmanOpen,
  isImportCurlOpen,
  setIsImportCurlOpen,
  isExportModalOpen,
  setIsExportModalOpen,
  isApiDocsOpen,
  setIsApiDocsOpen,
  isMockServerOpen,
  setIsMockServerOpen,
  onEditMock,
  onDeleteMock,
  hoverVar,
  setHoverVar,
  cancelHoverClose,
  scheduleHoverClose,
  onRenameProject,
  onConfirmDelete,
  onSaveTargetConfirm,
  onUnsavedDiscard,
  onUnsavedSave,
  onUnsavedDiscardAll,
  onUnsavedSaveAll,
  handleImportPostman,
  handleImportCurlAsNew,
  handleApplyCurlToCurrent,
  handleUpdateRequest,
}) => {
  const { showToast } = useToast();

  return (
    <>
      {/* Variable Hover Popup */}
      {hoverVar && (
        <VariableHoverPopup
          hoverVar={hoverVar}
          activeEnvironment={activeEnvironment}
          onClose={() => {
            cancelHoverClose();
            setHoverVar(null);
          }}
          onMouseEnter={cancelHoverClose}
          onMouseLeave={() => scheduleHoverClose(200)}
          onUpdateVar={async (varName, newValue) => {
            if (hoverVar.type === 'path') {
              if (!currentRequest) return;
              const currentPaths = currentRequest.pathParams || [];
              const updatedPaths = currentPaths.map((p) => (p.key === varName ? { ...p, value: newValue } : p));
              if (!updatedPaths.some((p) => p.key === varName)) {
                updatedPaths.push({ id: generateUUID(), key: varName, value: newValue, enabled: true });
              }
              handleUpdateRequest({ pathParams: updatedPaths });
              return;
            }

            if (!activeEnvironment) return;
            const updatedVars = [...activeEnvironment.variables];
            const existingIdx = updatedVars.findIndex((v) => v.key === varName);
            if (existingIdx !== -1) {
              updatedVars[existingIdx] = { ...updatedVars[existingIdx], value: newValue };
            } else {
              updatedVars.push({ id: generateUUID(), key: varName, value: newValue, enabled: true });
            }
            const updatedEnv: Environment = { ...activeEnvironment, variables: updatedVars };
            await SaveEnvironment(activeProjectId, updatedEnv as any);
            setEnvironments((prev) => prev.map((e) => (e.id === updatedEnv.id ? updatedEnv : e)));
            showToast(`Updated ${varName}`, 'success');
          }}
        />
      )}

      {/* Environment Modal */}
      <EnvironmentModal
        isOpen={showEnvModal}
        environments={environments}
        setEnvironments={setEnvironments}
        selectedEnvId={activeEnvironmentId || null}
        setSelectedEnvId={(id) => setActiveEnvironmentId(id || '')}
        selectedProject={currentProject}
        onClose={() => setShowEnvModal(false)}
        onSuccessToast={(msg) => showToast(msg, 'success')}
        onErrorToast={(msg) => showToast(msg, 'error')}
      />

      {/* Cookie Jar Manager Modal */}
      <CookieJarModal
        isOpen={showCookieJarModal}
        cookies={projectCookies}
        onClose={() => setShowCookieJarModal(false)}
        saveCookiesToStorage={saveCookies}
        onSaveCookies={saveCookies}
        onSuccessToast={(msg) => showToast(msg, 'success')}
        onErrorToast={(msg) => showToast(msg, 'error')}
      />

      {/* Edit Project Modal */}
      {showEditProjectModal && currentProject && (
        <EditProjectModal
          isOpen={showEditProjectModal}
          initialName={currentProject.name}
          initialDescription={currentProject.description || ''}
          onClose={() => setShowEditProjectModal(false)}
          onSave={async (name, desc) => {
            if (onRenameProject) {
              if (desc !== (currentProject.description || '')) {
                await onRenameProject(currentProject.id, name, desc);
              } else {
                await onRenameProject(currentProject.id, name);
              }
            }
            showToast('Project updated', 'success');
          }}
        />
      )}

      {/* Delete Confirmation Modal (Single & Batch) */}
      {deleteTarget && (
        <DeleteConfirmModal
          isOpen={Boolean(deleteTarget)}
          targetName={deleteTarget.name}
          targetType={deleteTarget.type}
          itemCount={deleteTarget.ids?.length}
          onClose={() => setDeleteTarget(null)}
          onConfirm={onConfirmDelete}
        />
      )}

      {/* Save Draft Target Modal */}
      {saveTargetReq && (
        <SaveTargetModal
          isOpen={Boolean(saveTargetReq)}
          folders={folders}
          initialName={saveTargetReq.name}
          onClose={() => setSaveTargetReq(null)}
          onSave={onSaveTargetConfirm}
        />
      )}

      {/* Unsaved Changes Modal */}
      {unsavedClosingTab && (
        <UnsavedChangesModal
          isOpen={Boolean(unsavedClosingTab)}
          requestName={unsavedClosingTab.name}
          isBatch={unsavedClosingTab.mode !== 'single'}
          currentIndex={1}
          totalDirtyCount={unsavedClosingTab.dirtyTabIds.length}
          onClose={() => setUnsavedClosingTab(null)}
          onDiscardAndClose={onUnsavedDiscard}
          onSaveAndClose={onUnsavedSave}
          onDiscardAllAndClose={onUnsavedDiscardAll}
          onSaveAllAndClose={onUnsavedSaveAll}
        />
      )}

      {/* Import Postman Modal */}
      <ImportPostmanModal
        isOpen={isImportPostmanOpen}
        activeProjectId={activeProjectId}
        folders={folders}
        requests={requests}
        onClose={() => setIsImportPostmanOpen(false)}
        onImport={handleImportPostman}
      />

      {/* Import cURL Modal */}
      <ImportCurlModal
        isOpen={isImportCurlOpen}
        activeProjectId={activeProjectId}
        folders={folders}
        onClose={() => setIsImportCurlOpen(false)}
        onImportAsNew={handleImportCurlAsNew}
        onApplyToCurrent={handleApplyCurlToCurrent}
        hasActiveTab={Boolean(currentRequest)}
      />

      {/* Export Collection Modal */}
      <ExportCollectionModal
        isOpen={isExportModalOpen}
        projectName={currentProject?.name || 'My Project'}
        folders={folders}
        requests={requests}
        environments={environments}
        onClose={() => setIsExportModalOpen(false)}
      />

      {/* API Documentation Generator Modal */}
      {isApiDocsOpen !== undefined && setIsApiDocsOpen && (
        <ApiDocsModal
          isOpen={isApiDocsOpen}
          projectName={currentProject?.name || 'My Project'}
          projectDescription={currentProject?.description}
          folders={folders}
          requests={requests}
          onClose={() => setIsApiDocsOpen(false)}
        />
      )}

      {/* Local Mock Server Modal */}
      {isMockServerOpen !== undefined && setIsMockServerOpen && (
        <MockServerModal
          isOpen={isMockServerOpen}
          activeProjectId={activeProjectId}
          projectName={currentProject?.name || 'My Project'}
          requests={requests}
          onClose={() => setIsMockServerOpen(false)}
          onEditMock={onEditMock}
          onDeleteMock={onDeleteMock}
        />
      )}
    </>
  );
};
