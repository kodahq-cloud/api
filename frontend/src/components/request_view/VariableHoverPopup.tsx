import React, { useState, useEffect, useRef } from 'react';
import { VariableHoverState, Environment } from '../../types/request';

interface VariableHoverPopupProps {
  hoverVar: VariableHoverState;
  activeEnvironment: Environment | null;
  onClose: () => void;
  onUpdateVar: (varName: string, newValue: string) => Promise<void>;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}

export const VariableHoverPopup: React.FC<VariableHoverPopupProps> = ({
  hoverVar,
  activeEnvironment,
  onClose,
  onUpdateVar,
  onMouseEnter,
  onMouseLeave,
}) => {
  const [editValue, setEditValue] = useState(hoverVar.editValue);
  const [isSaving, setIsSaving] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const popupRef = useRef<HTMLDivElement>(null);
  const isHoveredRef = useRef(false);

  useEffect(() => {
    setEditValue(hoverVar.editValue);
  }, [hoverVar.editValue, hoverVar.varName]);

  useEffect(() => {
    if (hoverVar.anchorEl) {
      const rect = hoverVar.anchorEl.getBoundingClientRect();
      setPos({
        top: rect.bottom + 6,
        left: Math.max(10, Math.min(window.innerWidth - 300, rect.left)),
      });
    }
  }, [hoverVar]);

  // Click outside and Escape key handling
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        popupRef.current &&
        !popupRef.current.contains(target) &&
        hoverVar.anchorEl &&
        !hoverVar.anchorEl.contains(target)
      ) {
        onClose();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [hoverVar, onClose]);

  const handleMouseEnter = () => {
    isHoveredRef.current = true;
    onMouseEnter?.();
  };

  const handleMouseLeave = () => {
    isHoveredRef.current = false;
    if (!isInputFocused) {
      onMouseLeave?.();
    }
  };

  const handleInputBlur = () => {
    setIsInputFocused(false);
    if (!isHoveredRef.current) {
      onMouseLeave?.();
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await onUpdateVar(hoverVar.varName, editValue);
      onClose();
    } catch {
      // ignore
    } finally {
      setIsSaving(false);
    }
  };

  const isPathVar = hoverVar.type === 'path';
  const currentVar = !isPathVar ? activeEnvironment?.variables.find((v) => v.key === hoverVar.varName) : null;

  const handlePathChange = (value: string) => {
    setEditValue(value);
    void onUpdateVar(hoverVar.varName, value);
  };

  if (isPathVar) {
    return (
      <div
        ref={popupRef}
        data-testid="var-tooltip-popover"
        style={{ top: `${pos.top}px`, left: `${pos.left}px` }}
        className="fixed z-[100] w-72 bg-surface-container border border-outline-variant rounded-xl shadow-2xl overflow-hidden text-xs animate-scale-up"
        onClick={(e) => e.stopPropagation()}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        <div className="p-2.5">
          <input
            type="text"
            value={editValue}
            onChange={(e) => handlePathChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onClose();
              }
            }}
            onFocus={() => setIsInputFocused(true)}
            onBlur={handleInputBlur}
            placeholder="Path parameter value..."
            className="w-full px-2.5 py-1.5 bg-surface-container-lowest border border-outline-variant rounded-lg text-xs font-mono text-on-surface focus:outline-none focus:border-primary"
            autoFocus
          />
        </div>
        <div className="px-3 py-2 border-t border-outline-variant/60 flex items-center justify-between text-[11px] text-on-surface-variant">
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-surface-container-high font-mono font-bold text-[10px] text-on-surface">
              :
            </span>
            <span>Path variable</span>
          </div>
          <span className="font-mono text-[10px] text-amber-500/90 truncate max-w-[120px]">
            :{hoverVar.varName}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={popupRef}
      data-testid="var-tooltip-popover"
      style={{ top: `${pos.top}px`, left: `${pos.left}px` }}
      className="fixed z-[100] w-72 bg-surface-container border border-outline-variant rounded-xl shadow-2xl p-3 text-xs animate-scale-up"
      onClick={(e) => e.stopPropagation()}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-outline-variant/60">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isPathVar ? 'bg-amber-500' : currentVar ? 'bg-primary' : 'bg-red-500'
            }`}
          />
          <span className="font-mono font-bold text-on-surface truncate">
            {isPathVar ? `:${hoverVar.varName}` : hoverVar.varName}
          </span>
        </div>
        <span
          className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
            isPathVar
              ? 'bg-amber-500/15 text-amber-500 border-amber-500/30'
              : 'text-on-surface-variant bg-surface-container-high border-outline-variant'
          }`}
        >
          {isPathVar ? 'Path Variable' : activeEnvironment?.name || 'No Env'}
        </span>
      </div>

      <form onSubmit={handleSave} className="space-y-2.5">
        <div>
          <label className="block text-[10px] text-on-surface-variant uppercase tracking-wider mb-1 font-semibold">
            {isPathVar ? 'Path Variable Value' : 'Variable Value'}
          </label>
          <input
            type="text"
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onFocus={() => setIsInputFocused(true)}
            onBlur={handleInputBlur}
            placeholder={isPathVar ? 'Path parameter value...' : 'Variable value...'}
            className="w-full px-2.5 py-1.5 bg-surface-container-lowest border border-outline-variant rounded-lg text-xs font-mono text-on-surface focus:outline-none focus:border-primary"
            autoFocus
          />
        </div>

        <div className="flex items-center justify-between pt-1">
          <span
            className={`text-[10px] ${
              isPathVar
                ? 'text-amber-500/90 font-medium'
                : currentVar
                ? 'text-on-surface-variant'
                : 'text-red-400 font-medium'
            }`}
          >
            {isPathVar
              ? 'URL Path Parameter'
              : currentVar
              ? 'Defined in environment'
              : '⚠️ Undefined variable'}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onClose}
              className="px-2 py-1 text-[11px] text-on-surface-variant hover:text-on-surface rounded transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className={`px-2.5 py-1 text-on-primary font-semibold text-[11px] rounded-md transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                isPathVar ? 'bg-amber-600 hover:bg-amber-600/90' : 'bg-primary hover:bg-primary/90'
              }`}
            >
              {isSaving ? 'Saving...' : 'Set Value'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
