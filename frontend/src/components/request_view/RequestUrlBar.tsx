import React, { useRef, useState } from 'react';
import { HttpMethod, Environment, VariableHoverState, KeyValuePair } from '../../types/request';
import { METHOD_COLORS, getMethodColor } from '../../constants/headers';
import { VariableHighlightInput } from './VariableHighlightInput';
import { useI18n } from '../../utils/i18n';

interface RequestUrlBarProps {
  name?: string;
  method: HttpMethod;
  url: string;
  isLoading: boolean;
  activeEnvironment: Environment | null;
  pathParams?: KeyValuePair[];
  onNameChange?: (name: string) => void;
  onMethodChange: (method: HttpMethod) => void;
  onUrlChange: (url: string) => void;
  onUrlPaste?: (e: React.ClipboardEvent<HTMLInputElement>) => void;
  onSend: () => void;
  onCancel: () => void;
  onSave: () => void;
  onOpenCodeSnippet?: () => void;
  onOpenHistory?: () => void;
  onHoverVar: (hover: VariableHoverState | null) => void;
}

const HTTP_METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'QUERY', 'DELETE', 'HEAD', 'OPTIONS'];

export const RequestUrlBar: React.FC<RequestUrlBarProps> = ({
  name,
  method,
  url,
  isLoading,
  activeEnvironment,
  pathParams,
  onNameChange,
  onMethodChange,
  onUrlChange,
  onUrlPaste,
  onSend,
  onCancel,
  onSave,
  onOpenCodeSnippet,
  onOpenHistory,
  onHoverVar,
}) => {
  const { t } = useI18n();
  const [isMethodOpen, setIsMethodOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const currentMethodColor = getMethodColor(method).text;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !isLoading) {
      e.preventDefault();
      onSend();
    }
  };

  return (
    <div className="flex flex-col bg-surface border-b border-outline-variant/60">
      {/* Request Name Bar + History / Save / Code Snippet */}
      <div className="px-3 pt-2.5 pb-1 flex items-center gap-2">
        {name !== undefined && (
          <input
            type="text"
            value={name}
            onChange={(e) => onNameChange && onNameChange(e.target.value)}
            placeholder="Request Name"
            className="w-full max-w-sm bg-transparent border-b border-transparent hover:border-outline-variant focus:border-primary text-xs font-bold text-on-surface outline-none px-1 py-0.5 transition-colors"
          />
        )}
        <div className="ml-auto flex items-center gap-1.5 shrink-0">
        {/* Request History Button */}
        {onOpenHistory && (
          <button
            type="button"
            aria-label="Request History"
            onClick={onOpenHistory}
            className="p-1.5 border border-outline-variant hover:border-outline hover:bg-surface-container-high rounded-lg text-on-surface-variant hover:text-on-surface transition-all cursor-pointer shrink-0 shadow-2xs flex items-center justify-center"
            title="Request History"
          >
            <span className="material-symbols-outlined text-[16px]">history</span>
          </button>
        )}
        {/* Save Button */}
        <button
          type="button"
          aria-label="Save"
          onClick={onSave}
          className="p-1.5 border border-outline-variant hover:border-outline hover:bg-surface-container-high rounded-lg text-on-surface-variant hover:text-on-surface transition-all cursor-pointer shrink-0 shadow-2xs flex items-center justify-center"
          title={t('request.save', 'Save Request (Ctrl+S)')}
        >
          <span className="material-symbols-outlined text-[16px]">save</span>
        </button>

        {/* Code Snippet Button */}
        {onOpenCodeSnippet && (
          <button
            type="button"
            aria-label="Code Snippet"
            onClick={onOpenCodeSnippet}
            className="p-1.5 border border-outline-variant hover:border-primary/50 hover:bg-primary/10 rounded-lg text-on-surface-variant hover:text-primary transition-all cursor-pointer shrink-0 shadow-2xs flex items-center justify-center"
            title="Generate Code Snippet"
          >
            <span className="material-symbols-outlined text-[16px]">code</span>
          </button>
        )}
        </div>
      </div>
      {/* URL & Actions Bar */}
      <div className="flex items-center gap-2 p-3 pt-1">
        {/* Method Dropdown */}
        <div className="relative shrink-0" ref={dropdownRef}>
          <button
            type="button"
            onClick={() => setIsMethodOpen(!isMethodOpen)}
            className={`flex items-center gap-1.5 px-3 py-2 bg-surface-container hover:bg-surface-container-high border border-outline-variant rounded-xl text-xs font-mono font-bold transition-all cursor-pointer shadow-2xs ${currentMethodColor}`}
          >
            <span>{method}</span>
            <span className="material-symbols-outlined text-[16px] text-on-surface-variant">
              {isMethodOpen ? 'expand_less' : 'expand_more'}
            </span>
          </button>

          {isMethodOpen && (
            <div
              className="absolute left-0 top-full mt-1.5 w-32 bg-surface border border-outline-variant rounded-xl shadow-xl py-1 z-30 animate-scale-up"
              onClick={(e) => e.stopPropagation()}
            >
              {HTTP_METHODS.map((m) => {
                const itemColor = getMethodColor(m).text;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      onMethodChange(m);
                      setIsMethodOpen(false);
                    }}
                    className={`w-full px-3 py-1.5 text-left text-xs font-mono font-bold flex items-center justify-between hover:bg-surface-container-high cursor-pointer transition-colors ${
                      itemColor
                    } ${method === m ? 'bg-primary/10' : ''}`}
                  >
                    <span>{m}</span>
                    {method === m && (
                      <span className="material-symbols-outlined text-[14px]">check</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* URL Input with Variable Highlighting */}
        <div className="flex-1 min-w-0" onKeyDown={handleKeyDown}>
          <VariableHighlightInput
            value={url}
            onChange={onUrlChange}
            onPaste={onUrlPaste}
            activeEnvironment={activeEnvironment}
            pathParams={pathParams}
            onHoverVar={onHoverVar}
            placeholder={t('request.urlPlaceholder', 'https://api.example.com/v1/resource or {{base_url}}/endpoint')}
            dataTestId="url-input"
            className="rounded-xl border border-outline-variant focus-within:border-primary bg-surface-container-lowest"
          />
        </div>

        {/* Send or Cancel Button */}
        {isLoading ? (
          <button
            type="button"
            onClick={onCancel}
            className="flex items-center gap-1.5 px-4 py-2 bg-error hover:bg-error/90 text-on-error rounded-xl font-label-xs text-xs font-semibold shadow-sm transition-all cursor-pointer shrink-0"
          >
            <span className="material-symbols-outlined text-[16px] animate-spin">progress_activity</span>
            <span>{t('request.cancel', 'Cancel')}</span>
          </button>
        ) : (
          <button
            type="button"
            aria-label="Send"
            onClick={onSend}
            className="flex items-center gap-1.5 px-4 py-2 bg-primary hover:bg-primary/90 text-on-primary rounded-xl font-label-xs text-xs font-bold shadow-sm hover:shadow-xs active:scale-98 transition-all cursor-pointer shrink-0"
          >
            <span>{t('request.send', 'Send')}</span>
            <span className="material-symbols-outlined text-[16px]">send</span>
          </button>
        )}

      </div>
    </div>
  );

  function setIsOpenMethod(open: boolean) {
    setIsMethodOpen(open);
  }
};
