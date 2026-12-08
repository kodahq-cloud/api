import React, { useState } from 'react';
import { ApiFolder, ApiRequestItem, Environment } from '../../types/request';
import { exportToPostmanCollection, downloadJsonFile } from '../../utils/postman';
import { exportToOpenApi, toOpenApiYaml, downloadTextFile } from '../../utils/openapi';
import { useI18n } from '../../utils/i18n';

interface ExportCollectionModalProps {
  isOpen: boolean;
  projectName: string;
  folders: ApiFolder[];
  requests: ApiRequestItem[];
  environments?: Environment[];
  onClose: () => void;
}

export const ExportCollectionModal: React.FC<ExportCollectionModalProps> = ({
  isOpen,
  projectName,
  folders,
  requests,
  environments = [],
  onClose,
}) => {
  const { t } = useI18n();
  const [format, setFormat] = useState<'postman' | 'openapi-json' | 'openapi-yaml' | 'koda'>('postman');
  const [includeEnvironments, setIncludeEnvironments] = useState(true);

  if (!isOpen) return null;

  const handleExport = () => {
    const safeProjectName = projectName || 'Koda_API_Collection';

    if (format === 'postman') {
      const collection = exportToPostmanCollection(safeProjectName, folders, requests);
      downloadJsonFile(`${safeProjectName}.postman_collection.json`, collection);
    } else if (format === 'openapi-json') {
      const spec = exportToOpenApi(safeProjectName, folders, requests);
      downloadJsonFile(`${safeProjectName}.openapi.json`, spec);
    } else if (format === 'openapi-yaml') {
      const spec = exportToOpenApi(safeProjectName, folders, requests);
      downloadTextFile(`${safeProjectName}.openapi.yaml`, toOpenApiYaml(spec), 'text/yaml');
    } else {
      // Native Koda API Backup Format
      const kodaBackup = {
        version: '1.0',
        exportedAt: new Date().toISOString(),
        project: {
          name: safeProjectName,
        },
        folders,
        requests,
        environments: includeEnvironments ? environments : [],
      };
      downloadJsonFile(`${safeProjectName}.koda.json`, kodaBackup);
    }

    onClose();
  };

  return (
    <div
      data-testid="export-collection-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-surface-container-high border border-outline-variant rounded-2xl w-full max-w-md shadow-2xl flex flex-col max-h-[90vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-outline-variant/60">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
              <span className="material-symbols-outlined text-[18px]">download</span>
            </div>
            <div>
              <h2 className="text-sm font-bold text-on-surface">Export Collection</h2>
              <p className="text-[11px] text-on-surface-variant">{projectName || 'Current Project'}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        {/* Content */}
        <div className="p-4 space-y-4 text-xs">
          {/* Format Options */}
          <div className="space-y-2">
            <label className="font-semibold text-on-surface">Choose Export Format</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFormat('postman')}
                className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all cursor-pointer ${
                  format === 'postman'
                    ? 'border-primary bg-primary/10 text-primary font-bold shadow-xs'
                    : 'border-outline-variant hover:border-outline bg-surface-container-lowest text-on-surface'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs">Postman v2.1</span>
                  {format === 'postman' && (
                    <span className="material-symbols-outlined text-[16px] text-primary">check_circle</span>
                  )}
                </div>
                <span className="text-[10px] text-on-surface-variant font-normal">
                  Standard collection format (.json) compatible with Postman, Insomnia, and Bruno.
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFormat('openapi-json')}
                className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all cursor-pointer ${
                  format === 'openapi-json'
                    ? 'border-primary bg-primary/10 text-primary font-bold shadow-xs'
                    : 'border-outline-variant hover:border-outline bg-surface-container-lowest text-on-surface'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs">OpenAPI 3.0 (JSON)</span>
                  {format === 'openapi-json' && (
                    <span className="material-symbols-outlined text-[16px] text-primary">check_circle</span>
                  )}
                </div>
                <span className="text-[10px] text-on-surface-variant font-normal">
                  OpenAPI 3.0.3 specification (.openapi.json) for Swagger UI and codegen.
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFormat('openapi-yaml')}
                className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all cursor-pointer ${
                  format === 'openapi-yaml'
                    ? 'border-primary bg-primary/10 text-primary font-bold shadow-xs'
                    : 'border-outline-variant hover:border-outline bg-surface-container-lowest text-on-surface'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs">OpenAPI 3.0 (YAML)</span>
                  {format === 'openapi-yaml' && (
                    <span className="material-symbols-outlined text-[16px] text-primary">check_circle</span>
                  )}
                </div>
                <span className="text-[10px] text-on-surface-variant font-normal">
                  OpenAPI 3.0.3 specification (.openapi.yaml) for docs and gateways.
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFormat('koda')}
                className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all cursor-pointer ${
                  format === 'koda'
                    ? 'border-primary bg-primary/10 text-primary font-bold shadow-xs'
                    : 'border-outline-variant hover:border-outline bg-surface-container-lowest text-on-surface'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs">Koda API Backup</span>
                  {format === 'koda' && (
                    <span className="material-symbols-outlined text-[16px] text-primary">check_circle</span>
                  )}
                </div>
                <span className="text-[10px] text-on-surface-variant font-normal">
                  Full Koda API backup format including environments and metadata.
                </span>
              </button>
            </div>
          </div>

          {/* Options */}
          {format === 'koda' && environments.length > 0 && (
            <label className="flex items-center gap-2 text-on-surface cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={includeEnvironments}
                onChange={(e) => setIncludeEnvironments(e.target.checked)}
                className="w-4 h-4 rounded border-outline-variant text-primary focus:ring-primary accent-primary"
              />
              <span>Include {environments.length} Environment(s)</span>
            </label>
          )}

          {/* Summary Box */}
          <div className="bg-surface-container-lowest/80 border border-outline-variant rounded-xl p-3 flex items-center justify-around text-on-surface">
            <div className="text-center">
              <div className="font-bold text-sm text-primary">{folders.length}</div>
              <div className="text-[10px] text-on-surface-variant">Folders</div>
            </div>
            <div className="h-6 border-r border-outline-variant/60" />
            <div className="text-center">
              <div className="font-bold text-sm text-emerald-500">{requests.length}</div>
              <div className="text-[10px] text-on-surface-variant">Requests</div>
            </div>
            {format === 'koda' && (
              <>
                <div className="h-6 border-r border-outline-variant/60" />
                <div className="text-center">
                  <div className="font-bold text-sm text-amber-500">{environments.length}</div>
                  <div className="text-[10px] text-on-surface-variant">Envs</div>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-outline-variant/60 flex items-center justify-end gap-2 bg-surface-container">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
          >
            {t('common.cancel', 'Cancel')}
          </button>
          <button
            type="button"
            data-testid="confirm-export-btn"
            onClick={handleExport}
            className="px-4 py-1.5 rounded-xl text-xs font-bold bg-primary hover:bg-primary/90 text-on-primary shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[14px]">file_download</span>
            <span>{format === 'openapi-yaml' ? 'Download .yaml' : 'Download .json'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
