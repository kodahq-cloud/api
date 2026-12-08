import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ApiFolder, ApiRequestItem, Environment } from '../../types/request';
import {
  exportToPostmanCollection,
  exportToPostmanEnvironment,
  downloadJsonFile,
} from '../../utils/postman';
import { exportToOpenApi, toOpenApiYaml, downloadTextFile } from '../../utils/openapi';
import { exportToGitYaml } from '../../utils/bruno';
import {
  sanitizeEnvironmentsForExport,
  sanitizeRequestsForExport,
} from '../../utils/exportSanitizer';
import { generateSnippet } from '../../utils/codeGenerator';
import { useI18n } from '../../utils/i18n';

export type ExportFormat =
  | 'postman'
  | 'postman-env'
  | 'openapi-json'
  | 'openapi-yaml'
  | 'git-yaml'
  | 'koda'
  | 'curl-sh';

interface ExportCollectionModalProps {
  isOpen: boolean;
  projectName: string;
  folders: ApiFolder[];
  requests: ApiRequestItem[];
  environments?: Environment[];
  onClose: () => void;
}

const EMPTY_ENVIRONMENTS: Environment[] = [];

const FORMAT_EXTENSIONS: Record<ExportFormat, string> = {
  postman: '.postman_collection.json',
  'postman-env': '.postman_environment.json',
  'openapi-json': '.openapi.json',
  'openapi-yaml': '.openapi.yaml',
  'git-yaml': '.koda.yaml',
  koda: '.koda.json',
  'curl-sh': '.sh',
};

function buildExportFilename(baseName: string, format: ExportFormat): string {
  const ext = FORMAT_EXTENSIONS[format];
  const trimmed = baseName.trim();
  if (!trimmed) return `Koda_API_Collection${ext}`;
  if (
    trimmed.endsWith(ext) ||
    trimmed.endsWith('.json') ||
    trimmed.endsWith('.yaml') ||
    trimmed.endsWith('.yml') ||
    trimmed.endsWith('.sh')
  ) {
    return trimmed;
  }
  return `${trimmed}${ext}`;
}

interface IndeterminateCheckboxProps {
  checked: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  onChange: () => void;
  className?: string;
}

const IndeterminateCheckbox: React.FC<IndeterminateCheckboxProps> = ({
  checked,
  indeterminate = false,
  disabled = false,
  onChange,
  className = '',
}) => {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (ref.current) {
      ref.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);

  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={onChange}
      className={className}
    />
  );
};

function collectDescendantFolderIds(rootId: string, folders: ApiFolder[]): Set<string> {
  const result = new Set<string>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const f of folders) {
      if (f.parentId && result.has(f.parentId) && !result.has(f.id)) {
        result.add(f.id);
        added = true;
      }
    }
  }
  return result;
}

function collectIncludedFolders(
  folders: ApiFolder[],
  selectedRequests: ApiRequestItem[]
): ApiFolder[] {
  const folderById = new Map(folders.map((f) => [f.id, f]));
  const includedIds = new Set<string>();

  for (const req of selectedRequests) {
    let currId = req.folder_id || req.folderId;
    while (currId && folderById.has(currId) && !includedIds.has(currId)) {
      includedIds.add(currId);
      currId = folderById.get(currId)?.parentId;
    }
  }

  return folders.filter((f) => includedIds.has(f.id));
}

export const ExportCollectionModal: React.FC<ExportCollectionModalProps> = ({
  isOpen,
  projectName,
  folders,
  requests,
  environments = EMPTY_ENVIRONMENTS,
  onClose,
}) => {
  const { t } = useI18n();
  const [format, setFormat] = useState<ExportFormat>('postman');
  const [customFilename, setCustomFilename] = useState('');
  const [openApiVersion, setOpenApiVersion] = useState('1.0.0');
  const [openApiServerUrl, setOpenApiServerUrl] = useState('');
  const [includeEnvironments, setIncludeEnvironments] = useState(true);
  const [sanitizeSecrets, setSanitizeSecrets] = useState(false);
  const [minifyJson, setMinifyJson] = useState(false);
  const [selectedEnvId, setSelectedEnvId] = useState<string>('');
  const [customSelection, setCustomSelection] = useState(false);
  const [scopeQuery, setScopeQuery] = useState('');
  const [selectedRequestIds, setSelectedRequestIds] = useState<Set<string>>(new Set());
  const [showPreview, setShowPreview] = useState(false);
  const [copied, setCopied] = useState(false);

  const requestIdsKey = useMemo(() => requests.map((r) => r.id).join(','), [requests]);
  const envIdsKey = useMemo(() => environments.map((e) => e.id).join(','), [environments]);

  useEffect(() => {
    if (isOpen) {
      setSelectedRequestIds(new Set(requests.map((r) => r.id)));
      setSelectedEnvId((prev) =>
        prev && environments.some((e) => e.id === prev) ? prev : environments[0]?.id || ''
      );
      setCopied(false);
    }
  }, [isOpen, requestIdsKey, envIdsKey]);

  const filteredRequests = useMemo(() => {
    if (!customSelection) return requests;
    return requests.filter((r) => selectedRequestIds.has(r.id));
  }, [customSelection, requests, selectedRequestIds]);

  const filteredFolders = useMemo(() => {
    if (!customSelection) return folders;
    return collectIncludedFolders(folders, filteredRequests);
  }, [customSelection, folders, filteredRequests]);

  const isOpenApi = format === 'openapi-json' || format === 'openapi-yaml';
  const isHttpOnlyFormat = isOpenApi || format === 'curl-sh' || format === 'git-yaml';
  const isJsonFormat = format !== 'openapi-yaml' && format !== 'curl-sh' && format !== 'git-yaml';

  const httpCompatibleCount = useMemo(() => {
    return filteredRequests.filter(
      (r) => !r.protocol || r.protocol === 'rest' || r.protocol === 'graphql'
    ).length;
  }, [filteredRequests]);

  const skippedProtocolCount = isHttpOnlyFormat
    ? filteredRequests.length - httpCompatibleCount
    : 0;

  const selectedEnv = useMemo(
    () => environments.find((e) => e.id === selectedEnvId) || environments[0],
    [environments, selectedEnvId]
  );

  const defaultBaseName = useMemo(() => {
    if (format === 'postman-env') {
      return (selectedEnv?.name || 'environment').replace(/[^a-zA-Z0-9_-]+/g, '_');
    }
    return projectName || 'Koda_API_Collection';
  }, [format, selectedEnv, projectName]);

  const resolvedFilename = useMemo(
    () => buildExportFilename(customFilename || defaultBaseName, format),
    [customFilename, defaultBaseName, format]
  );

  const exportPayload = useMemo(() => {
    const safeProjectName = projectName || 'Koda_API_Collection';
    const exportRequests = sanitizeSecrets
      ? sanitizeRequestsForExport(filteredRequests)
      : filteredRequests;
    const exportEnvs = sanitizeSecrets
      ? sanitizeEnvironmentsForExport(environments)
      : environments;

    const jsonIndent = minifyJson ? undefined : 2;

    if (format === 'postman-env') {
      if (!selectedEnv) return null;
      const targetEnv = sanitizeSecrets
        ? sanitizeEnvironmentsForExport([selectedEnv])[0]
        : selectedEnv;
      const envPayload = exportToPostmanEnvironment(targetEnv);
      return {
        filename: resolvedFilename,
        content: JSON.stringify(envPayload, null, jsonIndent),
        mimeType: 'application/json',
      };
    }

    if (format === 'postman') {
      const collection = exportToPostmanCollection(safeProjectName, filteredFolders, exportRequests);
      return {
        filename: resolvedFilename,
        content: JSON.stringify(collection, null, jsonIndent),
        mimeType: 'application/json',
      };
    }

    if (format === 'openapi-json') {
      const spec = exportToOpenApi(safeProjectName, filteredFolders, exportRequests, {
        version: openApiVersion,
        serverUrl: openApiServerUrl,
      });
      return {
        filename: resolvedFilename,
        content: JSON.stringify(spec, null, jsonIndent),
        mimeType: 'application/json',
      };
    }

    if (format === 'openapi-yaml') {
      const spec = exportToOpenApi(safeProjectName, filteredFolders, exportRequests, {
        version: openApiVersion,
        serverUrl: openApiServerUrl,
      });
      return {
        filename: resolvedFilename,
        content: toOpenApiYaml(spec),
        mimeType: 'text/yaml',
      };
    }

    if (format === 'git-yaml') {
      return {
        filename: resolvedFilename,
        content: exportToGitYaml(safeProjectName, filteredFolders, exportRequests),
        mimeType: 'application/yaml',
      };
    }

    if (format === 'curl-sh') {
      const httpReqs = exportRequests.filter(
        (r) => !r.protocol || r.protocol === 'rest' || r.protocol === 'graphql'
      );
      const lines = [
        '#!/usr/bin/env bash',
        `# Exported from ${safeProjectName}`,
        '',
        ...httpReqs.map((req, idx) => `# [${idx + 1}] ${req.name}\n${generateSnippet('curl', req, null)}\n`),
      ];
      return {
        filename: resolvedFilename,
        content: lines.join('\n'),
        mimeType: 'text/x-shellscript',
      };
    }

    const kodaBackup = {
      version: '1.0',
      exportedAt: new Date().toISOString(),
      project: {
        name: safeProjectName,
      },
      folders: filteredFolders,
      requests: exportRequests,
      environments: includeEnvironments ? exportEnvs : [],
    };
    return {
      filename: resolvedFilename,
      content: JSON.stringify(kodaBackup, null, jsonIndent),
      mimeType: 'application/json',
    };
  }, [
    projectName,
    format,
    resolvedFilename,
    filteredFolders,
    filteredRequests,
    environments,
    selectedEnv,
    includeEnvironments,
    sanitizeSecrets,
    minifyJson,
    openApiVersion,
    openApiServerUrl,
  ]);

  if (!isOpen) return null;

  const canExport =
    format === 'postman-env' ? Boolean(exportPayload) : filteredRequests.length > 0 || !customSelection;

  const handleExport = () => {
    if (!exportPayload || !canExport) return;
    if (exportPayload.mimeType !== 'application/json') {
      downloadTextFile(exportPayload.filename, exportPayload.content, exportPayload.mimeType);
    } else {
      downloadJsonFile(exportPayload.filename, exportPayload.content);
    }
    onClose();
  };

  const handleCopy = async () => {
    if (!exportPayload || !canExport) return;
    try {
      await navigator.clipboard.writeText(exportPayload.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard write may be unavailable in restricted contexts
    }
  };

  const toggleRequest = (id: string) => {
    setSelectedRequestIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleFolder = (folderId: string) => {
    const folderIds = collectDescendantFolderIds(folderId, folders);
    const matchingReqIds = requests
      .filter((r) => {
        const fId = r.folder_id || r.folderId;
        return fId && folderIds.has(fId);
      })
      .map((r) => r.id);

    if (matchingReqIds.length === 0) return;

    setSelectedRequestIds((prev) => {
      const next = new Set(prev);
      const allSelected = matchingReqIds.every((id) => next.has(id));
      for (const id of matchingReqIds) {
        if (allSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };

  const selectAllRequests = () => {
    setSelectedRequestIds(new Set(requests.map((r) => r.id)));
  };

  const deselectAllRequests = () => {
    setSelectedRequestIds(new Set());
  };

  const normalizedQuery = scopeQuery.trim().toLowerCase();
  const matchesScopeQuery = (req: ApiRequestItem) => {
    if (!normalizedQuery) return true;
    return (
      (req.name || '').toLowerCase().includes(normalizedQuery) ||
      (req.method || '').toLowerCase().includes(normalizedQuery) ||
      (req.url || '').toLowerCase().includes(normalizedQuery)
    );
  };

  const folderIdSet = new Set(folders.map((f) => f.id));
  const rootRequests = requests.filter(
    (r) => !(r.folder_id || r.folderId) && matchesScopeQuery(r)
  );

  const renderFolderTree = (parentId?: string, depth = 0): React.ReactNode => {
    const childFolders = folders.filter((f) =>
      parentId ? f.parentId === parentId : !f.parentId || !folderIdSet.has(f.parentId)
    );

    return childFolders.map((folder) => {
      const descendantIds = collectDescendantFolderIds(folder.id, folders);
      const directReqs = requests.filter(
        (r) => (r.folder_id || r.folderId) === folder.id && matchesScopeQuery(r)
      );
      const descendantReqs = requests.filter((r) => {
        const fId = r.folder_id || r.folderId;
        return fId && descendantIds.has(fId) && matchesScopeQuery(r);
      });
      if (normalizedQuery && descendantReqs.length === 0) {
        return null;
      }
      const selectedCount = descendantReqs.filter((r) => selectedRequestIds.has(r.id)).length;
      const allChecked = descendantReqs.length > 0 && selectedCount === descendantReqs.length;
      const isIndeterminate = selectedCount > 0 && selectedCount < descendantReqs.length;

      return (
        <div key={folder.id} className="space-y-0.5">
          <label
            style={{ paddingLeft: `${depth * 14 + 4}px` }}
            className="flex items-center gap-2 py-0.5 pr-1 rounded hover:bg-surface-container cursor-pointer font-medium text-on-surface"
          >
            <IndeterminateCheckbox
              checked={allChecked}
              indeterminate={isIndeterminate}
              disabled={descendantReqs.length === 0}
              onChange={() => toggleFolder(folder.id)}
              className="w-3.5 h-3.5 rounded border-outline-variant accent-primary"
            />
            <span className="material-symbols-outlined text-[14px] text-amber-500">folder</span>
            <span className="truncate">{folder.name}</span>
          </label>
          {directReqs.map((req) => (
            <label
              key={req.id}
              style={{ paddingLeft: `${(depth + 1) * 14 + 10}px` }}
              className="flex items-center gap-2 py-0.5 pr-1 rounded hover:bg-surface-container cursor-pointer text-on-surface-variant"
            >
              <input
                type="checkbox"
                checked={selectedRequestIds.has(req.id)}
                onChange={() => toggleRequest(req.id)}
                className="w-3.5 h-3.5 rounded border-outline-variant accent-primary"
              />
              <span className="text-[10px] font-bold uppercase w-10 shrink-0 text-primary">
                {req.method}
              </span>
              <span className="truncate">{req.name}</span>
            </label>
          ))}
          {renderFolderTree(folder.id, depth + 1)}
        </div>
      );
    });
  };

  const formatCards: Array<{
    id: ExportFormat;
    label: string;
    desc: string;
  }> = [
    {
      id: 'postman',
      label: t('export.formatPostman', 'Postman v2.1'),
      desc: t(
        'export.formatPostmanDesc',
        'Standard collection format (.json) compatible with Postman, Insomnia, and Bruno.'
      ),
    },
    {
      id: 'openapi-json',
      label: t('export.formatOpenApiJson', 'OpenAPI 3.0 (JSON)'),
      desc: t(
        'export.formatOpenApiJsonDesc',
        'OpenAPI 3.0.3 specification (.openapi.json) for Swagger UI and codegen.'
      ),
    },
    {
      id: 'openapi-yaml',
      label: t('export.formatOpenApiYaml', 'OpenAPI 3.0 (YAML)'),
      desc: t(
        'export.formatOpenApiYamlDesc',
        'OpenAPI 3.0.3 specification (.openapi.yaml) for docs and gateways.'
      ),
    },
    {
      id: 'git-yaml',
      label: t('export.formatGitYaml', 'Git-Friendly YAML'),
      desc: t(
        'export.formatGitYamlDesc',
        'Clean, diff-friendly YAML (.koda.yaml) compatible with Git & Bruno workflows.'
      ),
    },
    {
      id: 'koda',
      label: t('export.formatKoda', 'Koda API Backup'),
      desc: t(
        'export.formatKodaDesc',
        'Full Koda API backup format including environments and metadata.'
      ),
    },
    {
      id: 'postman-env',
      label: t('export.formatPostmanEnv', 'Postman Environment'),
      desc: t(
        'export.formatPostmanEnvDesc',
        'Standalone environment variables (.postman_environment.json).'
      ),
    },
    {
      id: 'curl-sh',
      label: t('export.formatCurlSh', 'cURL Script (.sh)'),
      desc: t(
        'export.formatCurlShDesc',
        'Runnable bash script containing cURL commands for HTTP requests.'
      ),
    },
  ];

  return (
    <div
      data-testid="export-collection-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-surface-container-high border border-outline-variant rounded-2xl w-full max-w-lg shadow-2xl flex flex-col max-h-[90vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-outline-variant/60 shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
              <span className="material-symbols-outlined text-[18px]">download</span>
            </div>
            <div>
              <h2 className="text-sm font-bold text-on-surface">
                {t('export.title', 'Export Collection')}
              </h2>
              <p className="text-[11px] text-on-surface-variant">
                {projectName || t('export.currentProject', 'Current Project')}
              </p>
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
        <div className="p-4 space-y-4 text-xs overflow-y-auto">
          {/* Format Options */}
          <div className="space-y-2">
            <label className="font-semibold text-on-surface">
              {t('export.chooseFormat', 'Choose Export Format')}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {formatCards.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setFormat(card.id)}
                  className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all cursor-pointer ${
                    format === card.id
                      ? 'border-primary bg-primary/10 text-primary font-bold shadow-xs'
                      : 'border-outline-variant hover:border-outline bg-surface-container-lowest text-on-surface'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs">{card.label}</span>
                    {format === card.id && (
                      <span className="material-symbols-outlined text-[16px] text-primary">
                        check_circle
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] text-on-surface-variant font-normal">
                    {card.desc}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Custom Filename */}
          <div className="space-y-1.5">
            <label className="font-semibold text-on-surface">
              {t('export.filenameLabel', 'File Name')}
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                data-testid="export-filename-input"
                value={customFilename}
                onChange={(e) => setCustomFilename(e.target.value)}
                placeholder={defaultBaseName}
                className="flex-1 px-3 py-1.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface text-xs focus:outline-none focus:border-primary"
              />
              <span className="text-[11px] font-mono text-on-surface-variant shrink-0">
                {FORMAT_EXTENSIONS[format]}
              </span>
            </div>
          </div>

          {/* OpenAPI Metadata Options */}
          {isOpenApi && (
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <label className="font-semibold text-on-surface">
                  {t('export.openApiVersion', 'API Version')}
                </label>
                <input
                  type="text"
                  data-testid="openapi-version-input"
                  value={openApiVersion}
                  onChange={(e) => setOpenApiVersion(e.target.value)}
                  placeholder="1.0.0"
                  className="w-full px-2.5 py-1.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface text-xs focus:outline-none focus:border-primary"
                />
              </div>
              <div className="col-span-2 space-y-1">
                <label className="font-semibold text-on-surface">
                  {t('export.openApiServerUrl', 'Server URL (optional)')}
                </label>
                <input
                  type="text"
                  data-testid="openapi-server-input"
                  value={openApiServerUrl}
                  onChange={(e) => setOpenApiServerUrl(e.target.value)}
                  placeholder="https://api.example.com"
                  className="w-full px-2.5 py-1.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface text-xs focus:outline-none focus:border-primary"
                />
              </div>
            </div>
          )}

          {/* Standalone Environment Picker */}
          {format === 'postman-env' && (
            <div className="space-y-1.5">
              <label className="font-semibold text-on-surface">
                {t('export.selectEnvironment', 'Select Environment')}
              </label>
              {environments.length > 0 ? (
                <select
                  value={selectedEnv?.id || ''}
                  onChange={(e) => setSelectedEnvId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface text-xs focus:outline-none focus:border-primary"
                >
                  {environments.map((env) => (
                    <option key={env.id} value={env.id}>
                      {env.name} ({env.variables?.length || 0} {t('export.variables', 'vars')})
                    </option>
                  ))}
                </select>
              ) : (
                <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface-variant text-[11px]">
                  {t('export.noEnvironments', 'No environments available in this project.')}
                </div>
              )}
            </div>
          )}

          {/* Selective Export */}
          {format !== 'postman-env' && requests.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-on-surface">
                  {t('export.scopeLabel', 'Export Scope')}
                </label>
                <button
                  type="button"
                  data-testid="export-scope-toggle"
                  onClick={() => setCustomSelection((prev) => !prev)}
                  className="text-[11px] font-medium text-primary hover:underline cursor-pointer"
                >
                  {customSelection
                    ? t('export.useAllItems', 'Export all items')
                    : t('export.selectSpecific', 'Select specific items')}
                </button>
              </div>

              {customSelection && (
                <div className="bg-surface-container-lowest border border-outline-variant rounded-xl p-2.5 space-y-2">
                  <input
                    type="text"
                    data-testid="export-scope-search"
                    value={scopeQuery}
                    onChange={(e) => setScopeQuery(e.target.value)}
                    placeholder={t('export.searchScopePlaceholder', 'Filter requests by name, method, or URL...')}
                    className="w-full px-2.5 py-1 rounded-lg bg-surface-container border border-outline-variant text-on-surface text-[11px] focus:outline-none focus:border-primary"
                  />
                  <div className="flex items-center justify-between border-b border-outline-variant/50 pb-1.5 text-[11px]">
                    <span className="text-on-surface-variant">
                      {selectedRequestIds.size} / {requests.length}{' '}
                      {t('export.selectedCount', 'selected')}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={selectAllRequests}
                        className="text-primary hover:underline cursor-pointer"
                      >
                        {t('export.selectAll', 'Select All')}
                      </button>
                      <button
                        type="button"
                        onClick={deselectAllRequests}
                        className="text-on-surface-variant hover:text-on-surface hover:underline cursor-pointer"
                      >
                        {t('export.deselectAll', 'Deselect All')}
                      </button>
                    </div>
                  </div>

                  <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                    {renderFolderTree()}
                    {rootRequests.map((req) => (
                      <label
                        key={req.id}
                        className="flex items-center gap-2 py-0.5 px-1 rounded hover:bg-surface-container cursor-pointer text-on-surface-variant"
                      >
                        <input
                          type="checkbox"
                          checked={selectedRequestIds.has(req.id)}
                          onChange={() => toggleRequest(req.id)}
                          className="w-3.5 h-3.5 rounded border-outline-variant accent-primary"
                        />
                        <span className="text-[10px] font-bold uppercase w-10 shrink-0 text-primary">
                          {req.method}
                        </span>
                        <span className="truncate">{req.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Options */}
          <div className="space-y-2 pt-1">
            {format === 'koda' && environments.length > 0 && (
              <label className="flex items-center gap-2 text-on-surface cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeEnvironments}
                  onChange={(e) => setIncludeEnvironments(e.target.checked)}
                  className="w-4 h-4 rounded border-outline-variant text-primary focus:ring-primary accent-primary"
                />
                <span>
                  {t('export.includeEnvironments', 'Include {count} Environment(s)').replace(
                    '{count}',
                    String(environments.length)
                  )}
                </span>
              </label>
            )}

            <label className="flex items-center gap-2 text-on-surface cursor-pointer">
              <input
                type="checkbox"
                data-testid="sanitize-secrets-checkbox"
                checked={sanitizeSecrets}
                onChange={(e) => setSanitizeSecrets(e.target.checked)}
                className="w-4 h-4 rounded border-outline-variant text-primary focus:ring-primary accent-primary"
              />
              <span>
                {t(
                  'export.sanitizeSecrets',
                  'Strip sensitive values (auth tokens, passwords, env values)'
                )}
              </span>
            </label>

            {isJsonFormat && (
              <label className="flex items-center gap-2 text-on-surface cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="minify-json-checkbox"
                  checked={minifyJson}
                  onChange={(e) => setMinifyJson(e.target.checked)}
                  className="w-4 h-4 rounded border-outline-variant text-primary focus:ring-primary accent-primary"
                />
                <span>{t('export.minifyJson', 'Minify JSON output')}</span>
              </label>
            )}
          </div>

          {/* OpenAPI Protocol Warning */}
          {skippedProtocolCount > 0 && (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-2.5 flex items-start gap-2 text-[11px] text-amber-400">
              <span className="material-symbols-outlined text-[16px] shrink-0 mt-0.5">warning</span>
              <span>
                {t(
                  'export.openApiSkippedWarning',
                  '{count} non-HTTP request(s) (gRPC / WebSocket / SSE) will be skipped in OpenAPI 3.0 export.'
                ).replace('{count}', String(skippedProtocolCount))}
              </span>
            </div>
          )}

          {/* Summary Box */}
          <div className="bg-surface-container-lowest/80 border border-outline-variant rounded-xl p-3 flex items-center justify-around text-on-surface">
            {format === 'postman-env' ? (
              <>
                <div className="text-center">
                  <div className="font-bold text-sm text-amber-500">
                    {selectedEnv ? 1 : 0}
                  </div>
                  <div className="text-[10px] text-on-surface-variant">
                    {t('export.summaryEnvs', 'Envs')}
                  </div>
                </div>
                <div className="h-6 border-r border-outline-variant/60" />
                <div className="text-center">
                  <div className="font-bold text-sm text-primary">
                    {selectedEnv?.variables?.length || 0}
                  </div>
                  <div className="text-[10px] text-on-surface-variant">
                    {t('export.summaryVariables', 'Variables')}
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="text-center">
                  <div className="font-bold text-sm text-primary">{filteredFolders.length}</div>
                  <div className="text-[10px] text-on-surface-variant">
                    {t('export.summaryFolders', 'Folders')}
                  </div>
                </div>
                <div className="h-6 border-r border-outline-variant/60" />
                <div className="text-center">
                  <div className="font-bold text-sm text-emerald-500">
                    {isHttpOnlyFormat ? httpCompatibleCount : filteredRequests.length}
                    {skippedProtocolCount > 0 && (
                      <span className="text-[11px] text-on-surface-variant font-normal">
                        {' '}
                        / {filteredRequests.length}
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-on-surface-variant">
                    {t('export.summaryRequests', 'Requests')}
                  </div>
                </div>
                {format === 'koda' && (
                  <>
                    <div className="h-6 border-r border-outline-variant/60" />
                    <div className="text-center">
                      <div className="font-bold text-sm text-amber-500">
                        {includeEnvironments ? environments.length : 0}
                      </div>
                      <div className="text-[10px] text-on-surface-variant">
                        {t('export.summaryEnvs', 'Envs')}
                      </div>
                    </div>
                  </>
                )}
              </>
            )}
          </div>

          {/* Preview Drawer */}
          {showPreview && exportPayload && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-on-surface-variant">
                <span className="font-semibold text-on-surface">
                  {t('export.previewTitle', 'Output Preview')}
                </span>
                <span className="font-mono text-[10px]">{exportPayload.filename}</span>
              </div>
              <pre
                data-testid="export-preview-code"
                className="bg-surface-container-lowest border border-outline-variant rounded-xl p-3 max-h-52 overflow-auto font-mono text-[11px] text-on-surface whitespace-pre-wrap break-all"
              >
                {exportPayload.content}
              </pre>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-outline-variant/60 flex items-center justify-between gap-2 bg-surface-container shrink-0">
          <button
            type="button"
            data-testid="toggle-preview-btn"
            disabled={!exportPayload || !canExport}
            onClick={() => setShowPreview((prev) => !prev)}
            className="px-3 py-1.5 rounded-xl text-xs font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <span className="material-symbols-outlined text-[15px]">
              {showPreview ? 'visibility_off' : 'visibility'}
            </span>
            <span>
              {showPreview
                ? t('export.hidePreview', 'Hide Preview')
                : t('export.preview', 'Preview')}
            </span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
            >
              {t('common.cancel', 'Cancel')}
            </button>

            <button
              type="button"
              data-testid="copy-export-btn"
              disabled={!exportPayload || !canExport}
              onClick={handleCopy}
              className="px-3.5 py-1.5 rounded-xl text-xs font-semibold border border-outline-variant bg-surface-container-high hover:bg-surface-container-highest text-on-surface transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <span className="material-symbols-outlined text-[14px]">
                {copied ? 'check' : 'content_copy'}
              </span>
              <span>
                {copied ? t('export.copied', 'Copied!') : t('export.copy', 'Copy')}
              </span>
            </button>

            <button
              type="button"
              data-testid="confirm-export-btn"
              disabled={!exportPayload || !canExport}
              onClick={handleExport}
              className="px-4 py-1.5 rounded-xl text-xs font-bold bg-primary hover:bg-primary/90 text-on-primary shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <span className="material-symbols-outlined text-[14px]">file_download</span>
              <span>
                {format === 'openapi-yaml'
                  ? t('export.downloadYaml', 'Download .yaml')
                  : format === 'curl-sh'
                    ? t('export.downloadSh', 'Download .sh')
                    : t('export.downloadJson', 'Download .json')}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
