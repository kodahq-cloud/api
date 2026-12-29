import React, { useState, useMemo } from 'react';
import {
  Button,
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../core/ui';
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
    <Dialog
      open={isOpen}
      onClose={onClose}
      overlayClassName="z-50 animate-fade-in"
      className="w-full max-w-4xl bg-surface border-outline-variant rounded-2xl shadow-2xl max-h-[85vh]"
    >
      {/* Header */}
      <DialogHeader className="px-6 py-4 border-outline-variant/60 bg-surface-container-low">
        <div className="flex items-center gap-2.5">
          <span className="material-symbols-outlined text-primary text-icon-lg">menu_book</span>
          <div>
            <DialogTitle className="text-sm font-bold text-on-surface">API Documentation Generator</DialogTitle>
            <DialogDescription className="text-label text-on-surface-variant font-mono">
              {projectName} • {requests.length} Requests • {folders.length} Folders
            </DialogDescription>
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          className="text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high"
        >
          <span className="material-symbols-outlined text-xl">close</span>
        </Button>
      </DialogHeader>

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
              <span className="material-symbols-outlined text-icon-sm">
                {copied ? 'check' : 'content_copy'}
              </span>
              <span>{copied ? 'Copied!' : 'Copy Markdown'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleDownload('md')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-surface hover:bg-surface-container-high border border-outline-variant text-on-surface flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <span className="material-symbols-outlined text-icon-sm">download</span>
              <span>.md</span>
            </button>

            <button
              type="button"
              onClick={() => handleDownload('html')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-surface hover:bg-surface-container-high border border-outline-variant text-on-surface flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <span className="material-symbols-outlined text-icon-sm">download</span>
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
            <div className="p-4 bg-surface-alt text-on-surface font-mono text-xs leading-relaxed select-text min-h-full">
              <pre className="whitespace-pre-wrap">
                <code>{markdownDocs}</code>
              </pre>
            </div>
          )}
        </div>

        {/* Footer */}
        <DialogFooter className="justify-between px-6 py-3 border-outline-variant/60 bg-surface-container-low text-xs text-on-surface-variant">
          <span>Documentation is automatically synchronized with your current folders and requests.</span>
          <Button
            variant="outline"
            onClick={onClose}
            className="bg-surface-container-high hover:bg-surface-container-highest border-outline-variant rounded-xl text-on-surface font-semibold"
          >
            Close
          </Button>
        </DialogFooter>
    </Dialog>
  );
};

