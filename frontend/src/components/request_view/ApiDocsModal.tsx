import React, { useState, useMemo } from 'react';
import { ApiFolder, ApiRequestItem } from '../../types/request';
import { generateMarkdownDocs, generateHtmlDocs } from '../../utils/apiDocsGenerator';

interface ApiDocsModalProps {
  isOpen: boolean;
  projectName: string;
  projectDescription?: string;
  folders: ApiFolder[];
  requests: ApiRequestItem[];
  onClose: () => void;
}

export const ApiDocsModal: React.FC<ApiDocsModalProps> = ({
  isOpen,
  projectName,
  projectDescription,
  folders,
  requests,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'preview' | 'markdown'>('preview');
  const [copied, setCopied] = useState(false);

  const markdownDocs = useMemo(() => {
    return generateMarkdownDocs(projectName, folders, requests, projectDescription);
  }, [projectName, folders, requests, projectDescription]);

  const htmlDocs = useMemo(() => {
    return generateHtmlDocs(projectName, folders, requests, projectDescription);
  }, [projectName, folders, requests, projectDescription]);

  if (!isOpen) return null;

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(markdownDocs);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy docs:', err);
    }
  };

  const handleDownload = (format: 'md' | 'html') => {
    const content = format === 'md' ? markdownDocs : htmlDocs;
    const mime = format === 'md' ? 'text/markdown;charset=utf-8' : 'text/html;charset=utf-8';
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_api_docs.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in">
      <div
        className="w-full max-w-4xl bg-surface border border-outline-variant rounded-2xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-outline-variant/60 bg-surface-container-low">
          <div className="flex items-center gap-2.5">
            <span className="material-symbols-outlined text-primary text-[22px]">menu_book</span>
            <div>
              <h2 className="text-sm font-bold text-on-surface">API Documentation Generator</h2>
              <p className="text-[11px] text-on-surface-variant font-mono">
                {projectName} • {requests.length} Requests • {folders.length} Folders
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Toolbar */}
        <div className="flex items-center justify-between px-6 py-2.5 border-b border-outline-variant/40 bg-surface-container">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('preview')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'preview'
                  ? 'bg-primary text-on-primary shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
              }`}
            >
              Interactive Preview
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('markdown')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'markdown'
                  ? 'bg-primary text-on-primary shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
              }`}
            >
              Markdown Source
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyMarkdown}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer border ${
                copied
                  ? 'bg-primary/20 text-primary border-primary/40'
                  : 'bg-surface hover:bg-surface-container-high border-outline-variant text-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[15px]">
                {copied ? 'check' : 'content_copy'}
              </span>
              <span>{copied ? 'Copied!' : 'Copy Markdown'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleDownload('md')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-surface hover:bg-surface-container-high border border-outline-variant text-on-surface flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <span className="material-symbols-outlined text-[15px]">download</span>
              <span>.md</span>
            </button>

            <button
              type="button"
              onClick={() => handleDownload('html')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-surface hover:bg-surface-container-high border border-outline-variant text-on-surface flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <span className="material-symbols-outlined text-[15px]">download</span>
              <span>.html</span>
            </button>
          </div>
        </div>

        {/* Content Viewer */}
        <div className="flex-1 overflow-auto bg-surface-container-lowest min-h-0">
          {activeTab === 'preview' ? (
            <iframe
              srcDoc={htmlDocs}
              title="API Docs Preview"
              className="w-full h-full border-0 min-h-[450px]"
              sandbox="allow-scripts allow-modals"
            />
          ) : (
            <div className="p-4 bg-[var(--koda-surface-alt)] text-gray-200 font-mono text-xs leading-relaxed select-text min-h-full">
              <pre className="whitespace-pre-wrap">
                <code>{markdownDocs}</code>
              </pre>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-3 border-t border-outline-variant/60 bg-surface-container-low text-xs text-on-surface-variant">
          <span>Documentation is automatically synchronized with your current folders and requests.</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-surface-container-high hover:bg-surface-container-highest border border-outline-variant rounded-xl text-on-surface font-semibold transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

