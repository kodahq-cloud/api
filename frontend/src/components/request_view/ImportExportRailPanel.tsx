import React from 'react';
import { LocalProject } from '../../types/workspace';

interface ImportExportRailPanelProps {
  currentProject?: LocalProject;
  onOpenImportPostman: () => void;
  onOpenImportCurl: () => void;
  onOpenExportCollection: () => void;
  onOpenApiDocs?: () => void;
  onOpenMockServer?: () => void;
}

export const ImportExportRailPanel: React.FC<ImportExportRailPanelProps> = ({
  currentProject,
  onOpenImportPostman,
  onOpenImportCurl,
  onOpenExportCollection,
  onOpenApiDocs,
  onOpenMockServer,
}) => {
  return (
    <div className="w-full h-full bg-surface-container-low border-r border-outline-variant/60 flex flex-col p-4 select-none space-y-4 overflow-y-auto">
      <div className="border-b border-outline-variant pb-2">
        <h2 className="font-headline-sm text-xs font-bold text-on-surface">
          Import & Export
        </h2>
        <p className="text-[11px] text-on-surface-variant">
          Manage data interoperability for {currentProject?.name || 'Project'}
        </p>
      </div>

      {/* Import Section */}
      <div className="space-y-2">
        <div className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant/80">
          Import
        </div>
        <button
          type="button"
          data-testid="sidebar-import-postman-btn"
          onClick={onOpenImportPostman}
          className="w-full py-2 px-3 bg-primary hover:bg-primary/90 text-on-primary rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
        >
          <span className="material-symbols-outlined text-[16px]">upload_file</span>
          <span>Import (Postman / OpenAPI / Koda API)</span>
        </button>
        <button
          type="button"
          data-testid="sidebar-import-curl-btn"
          onClick={onOpenImportCurl}
          className="w-full py-2 px-3 bg-surface-container hover:bg-surface-container-high text-on-surface border border-outline-variant rounded-xl text-xs font-medium transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <span className="material-symbols-outlined text-[16px]">terminal</span>
          <span>Import cURL</span>
        </button>
      </div>

      {/* Export Section */}
      <div className="space-y-2 pt-2 border-t border-outline-variant/60">
        <div className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant/80">
          Export
        </div>
        <button
          type="button"
          data-testid="sidebar-export-collection-btn"
          onClick={onOpenExportCollection}
          className="w-full py-2 px-3 bg-surface-container hover:bg-surface-container-high text-on-surface border border-outline-variant rounded-xl text-xs font-medium transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <span className="material-symbols-outlined text-[16px]">download</span>
          <span>Export Collection</span>
        </button>
        {onOpenApiDocs && (
          <button
            type="button"
            onClick={onOpenApiDocs}
            className="w-full py-2 px-3 bg-surface-container hover:bg-surface-container-high text-on-surface border border-outline-variant rounded-xl text-xs font-medium transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">menu_book</span>
            <span>Generate API Docs</span>
          </button>
        )}
      </div>

      {/* Mock Server Section */}
      {onOpenMockServer && (
        <div className="space-y-2 pt-2 border-t border-outline-variant/60">
          <div className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant/80">
            Mock & Offline
          </div>
          <button
            type="button"
            onClick={onOpenMockServer}
            className="w-full py-2 px-3 bg-surface-container hover:bg-surface-container-high text-on-surface border border-outline-variant rounded-xl text-xs font-medium transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">dns</span>
            <span>Local Mock Server</span>
          </button>
        </div>
      )}

      {/* Info Badge */}
      <div className="mt-auto p-3 bg-surface-container-lowest/80 border border-outline-variant rounded-xl text-[11px] text-on-surface-variant space-y-1.5">
        <div className="font-semibold text-on-surface flex items-center gap-1">
          <span className="material-symbols-outlined text-[14px] text-primary">info</span>
          <span>Compatibility</span>
        </div>
        <p className="text-[10px] text-on-surface-variant/80">
          Full support for Postman v2.1, OpenAPI 3.x & Swagger 2.0 (JSON/YAML), cURL syntax, environments, pre-request & test scripts.
        </p>
      </div>
    </div>
  );
};
