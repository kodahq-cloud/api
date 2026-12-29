import React, { useState, useMemo } from 'react';
import {
  Button,
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../core/ui';
import { ApiRequestItem, Environment } from '../../types/request';
import { SNIPPET_LANGUAGES, generateCodeSnippet } from '../../utils/codeGenerator';
import { CodeEditor } from '../CodeEditor';

interface CodeSnippetModalProps {
  isOpen: boolean;
  onClose: () => void;
  request: ApiRequestItem;
  activeEnvironment: Environment | null;
}

export const CodeSnippetModal: React.FC<CodeSnippetModalProps> = ({
  isOpen,
  onClose,
  request,
  activeEnvironment,
}) => {
  const [selectedLang, setSelectedLang] = useState<string>('curl');
  const [copied, setCopied] = useState<boolean>(false);

  const snippetCode = useMemo(() => {
    return generateCodeSnippet(selectedLang, {
      method: request.method,
      url: request.url,
      headers: request.headers,
      params: request.params,
      pathParams: request.pathParams,
      auth: request.auth,
      body: request.body,
      environment: activeEnvironment,
    });
  }, [selectedLang, request, activeEnvironment]);

  const editorLanguage = useMemo(() => {
    if (
      selectedLang === 'javascript_fetch' ||
      selectedLang === 'javascript_axios' ||
      selectedLang === 'nodejs_http'
    ) {
      return 'javascript';
    }
    return 'text';
  }, [selectedLang]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(snippetCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy snippet:', err);
    }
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
          <span className="material-symbols-outlined text-primary text-icon-lg">code</span>
          <div>
            <DialogTitle className="text-sm font-bold text-on-surface">Generate Code Snippet</DialogTitle>
            <DialogDescription className="text-label text-on-surface-variant font-mono">
              {request.method} {request.url || 'untitled request'}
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

        {/* Body Content */}
        <div className="flex flex-1 min-h-0">
          {/* Languages Sidebar */}
          <div className="w-56 border-r border-outline-variant/60 bg-surface-container-lowest flex flex-col p-2 overflow-y-auto">
            <span className="text-2xs uppercase font-bold tracking-wider text-on-surface-variant px-3 py-1.5">
              Languages & Clients
            </span>
            <div className="space-y-0.5 mt-1">
              {SNIPPET_LANGUAGES.map((lang) => {
                const isSelected = selectedLang === lang.id;
                return (
                  <button
                    key={lang.id}
                    type="button"
                    onClick={() => setSelectedLang(lang.id)}
                    className={`w-full text-left px-3 py-2 rounded-xl text-xs font-medium transition-all flex items-center justify-between cursor-pointer ${
                      isSelected
                        ? 'bg-primary text-on-primary font-bold shadow-xs'
                        : 'text-on-surface hover:bg-surface-container-high'
                    }`}
                  >
                    <span>{lang.name}</span>
                    {isSelected && (
                      <span className="material-symbols-outlined text-icon-sm">chevron_right</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Snippet Display */}
          <div className="flex-1 flex flex-col bg-surface-container-low min-w-0">
            {/* Top Toolbar */}
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-outline-variant/40 bg-surface-container">
              <span className="text-xs font-mono font-semibold text-on-surface-variant">
                {SNIPPET_LANGUAGES.find((l) => l.id === selectedLang)?.name || selectedLang}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer shadow-2xs ${
                  copied
                    ? 'bg-primary/20 text-primary border border-primary/40'
                    : 'bg-surface hover:bg-surface-container-high border border-outline-variant text-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-base">
                  {copied ? 'check' : 'content_copy'}
                </span>
                <span>{copied ? 'Copied!' : 'Copy Code'}</span>
              </button>
            </div>

            {/* Code Box */}
            <div className="flex-1 min-h-0 p-3 bg-surface-container-low overflow-hidden">
              <CodeEditor
                value={snippetCode}
                language={editorLanguage}
                readOnly={true}
                height="100%"
                className="w-full h-full"
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <DialogFooter className="justify-between px-6 py-3 border-outline-variant/60 bg-surface-container-low text-xs text-on-surface-variant">
          <span>Variables in URLs and headers are resolved using active environment values.</span>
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

