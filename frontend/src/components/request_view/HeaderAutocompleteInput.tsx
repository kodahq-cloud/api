import React, { useState } from 'react';
import { HeaderSuggestionItem, Environment, VariableHoverState } from '../../types/request';

export interface HeaderAutocompleteInputProps {
  value: string;
  onChange: (value: string, defaultDesc?: string) => void;
  placeholder?: string;
  suggestions: HeaderSuggestionItem[];
  className?: string;
  dataTestId?: string;
  activeEnv?: Environment | null;
  activeEnvironment?: Environment | null;
  onHoverVar?: (hover: VariableHoverState | null) => void;
}

export const HeaderAutocompleteInput = React.memo(
  ({
    value,
    onChange,
    placeholder,
    suggestions,
    className = '',
    dataTestId,
    activeEnv,
    activeEnvironment,
    onHoverVar,
  }: HeaderAutocompleteInputProps) => {
    const [isOpen, setIsOpen] = useState(false);
    const [highlightedIndex, setHighlightedIndex] = useState(-1);
    const containerRef = React.useRef<HTMLDivElement>(null);
    const inputRef = React.useRef<HTMLInputElement>(null);
    const mirrorRef = React.useRef<HTMLDivElement>(null);
    const listRef = React.useRef<HTMLUListElement>(null);
    const resolvedEnv = activeEnvironment || activeEnv;

    // -- Variable highlight segments --
    const segments = React.useMemo(() => {
      const parts: { type: 'text' | 'var'; content: string; varName?: string }[] = [];
      const str = value || '';
      if (!str) return parts;
      const tokenRegex = /\{\{([^}]+)\}\}/g;
      let last = 0;
      let match;
      while ((match = tokenRegex.exec(str)) !== null) {
        if (match.index > last) {
          parts.push({ type: 'text', content: str.slice(last, match.index) });
        }
        parts.push({ type: 'var', content: match[0], varName: match[1].trim() });
        last = match.index + match[0].length;
      }
      if (last < str.length) {
        parts.push({ type: 'text', content: str.slice(last) });
      }
      return parts;
    }, [value]);

    const hasVars = segments.some((s) => s.type === 'var');

    const handleScroll = () => {
      if (inputRef.current && mirrorRef.current) {
        mirrorRef.current.scrollLeft = inputRef.current.scrollLeft;
      }
    };

    const MONO_FONT_FAMILY =
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace';
    const sharedTextStyle: React.CSSProperties = {
      fontFamily: MONO_FONT_FAMILY,
      fontSize: '11px',
      lineHeight: '18px',
      letterSpacing: 'normal',
      wordSpacing: 'normal',
      boxSizing: 'border-box',
    };

    // -- Autocomplete helpers --
    const envSuggestions = React.useMemo(() => {
      if (!resolvedEnv || !resolvedEnv.variables) return [];
      return resolvedEnv.variables
        .filter((v) => v.enabled && v.key)
        .map((v) => ({
          value: `{{${v.key}}}`,
          description: v.value ? `Value: ${v.value}` : '(empty)',
          category: 'Environment',
        }));
    }, [resolvedEnv]);

    const normalizedSuggestions = React.useMemo(() => {
      const regular = (suggestions || []).map((s: any) => {
        if (typeof s === 'string') {
          return { value: s, description: '' };
        }
        return {
          value: s?.value || s?.name || '',
          description: s?.description || '',
          category: s?.category || '',
        };
      });
      return [...envSuggestions, ...regular];
    }, [suggestions, envSuggestions]);

    const filtered = React.useMemo(() => {
      if (!value) return normalizedSuggestions.slice(0, 15);
      const isTypingVar = value.includes('{{');
      const q = value.toLowerCase();

      if (isTypingVar) {
        const lastOpen = value.lastIndexOf('{{');
        const varPrefix = value.slice(lastOpen).toLowerCase();
        return envSuggestions
          .filter((s) => s.value.toLowerCase().includes(varPrefix) || s.description.toLowerCase().includes(varPrefix))
          .slice(0, 15);
      }

      return normalizedSuggestions
        .filter((s) => s.value.toLowerCase().includes(q) || (s.description && s.description.toLowerCase().includes(q)))
        .sort((a, b) => {
          const aVal = a.value.toLowerCase();
          const bVal = b.value.toLowerCase();
          const aStarts = aVal.startsWith(q);
          const bStarts = bVal.startsWith(q);
          if (aStarts && !bStarts) return -1;
          if (!aStarts && bStarts) return 1;
          return aVal.localeCompare(bVal);
        })
        .slice(0, 15);
    }, [normalizedSuggestions, envSuggestions, value]);

    React.useEffect(() => {
      setHighlightedIndex(-1);
    }, [filtered.length, isOpen]);

    React.useEffect(() => {
      if (highlightedIndex >= 0 && listRef.current) {
        const activeEl = listRef.current.children[highlightedIndex] as HTMLElement;
        if (activeEl) {
          activeEl.scrollIntoView({ block: 'nearest' });
        }
      }
    }, [highlightedIndex]);

    React.useEffect(() => {
      const handleClickOutside = (e: MouseEvent) => {
        if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
          setIsOpen(false);
        }
      };
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const handleSelect = (item: any) => {
      onChange(item.value, item.description);
      setIsOpen(false);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (!isOpen) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          setIsOpen(true);
          e.preventDefault();
        }
        return;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedIndex((prev) => (prev < filtered.length - 1 ? prev + 1 : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : filtered.length - 1));
      } else if (e.key === 'Enter') {
        if (highlightedIndex >= 0 && highlightedIndex < filtered.length) {
          e.preventDefault();
          handleSelect(filtered[highlightedIndex]);
        }
      } else if (e.key === 'Tab') {
        if (highlightedIndex >= 0 && highlightedIndex < filtered.length) {
          handleSelect(filtered[highlightedIndex]);
        } else {
          setIsOpen(false);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setIsOpen(false);
      }
    };

    return (
      <div ref={containerRef} className="relative w-full">
        {/* Input wrapper with highlight overlay */}
        <div className="relative flex items-center w-full">
          {/* Actual input */}
          <input
            ref={inputRef}
            type="text"
            value={value}
            placeholder={hasVars ? '' : placeholder}
            data-testid={dataTestId}
            onFocus={() => setIsOpen(true)}
            onChange={(e) => {
              onChange(e.target.value);
              setIsOpen(true);
            }}
            onKeyDown={handleKeyDown}
            onScroll={handleScroll}
            className={`${className} ${hasVars ? 'text-transparent!' : ''}`}
            style={{
              ...sharedTextStyle,
              caretColor: '#3b82f6',
            }}
          />

          {/* Highlight overlay layer */}
          {hasVars && (
            <div
              ref={mirrorRef}
              aria-hidden="true"
              className="absolute inset-0 flex items-center pointer-events-none overflow-x-hidden select-none whitespace-pre"
              style={{
                ...sharedTextStyle,
                paddingLeft: '6px',
                paddingRight: '6px',
                zIndex: 2,
              }}
            >
              {segments.map((seg, i) => {
                if (seg.type === 'text') {
                  return (
                    <span key={i} className="text-on-surface" style={sharedTextStyle}>
                      {seg.content}
                    </span>
                  );
                }

                // env variable token
                const envVar = resolvedEnv?.variables.find((v) => v.enabled && v.key === seg.varName);
                const isDefined = !!envVar;
                return (
                  <span
                    key={i}
                    data-testid={`header-var-token-${seg.varName}`}
                    className={`pointer-events-auto cursor-pointer font-mono transition-all inline-block rounded-xs ${
                      isDefined
                        ? 'text-primary bg-primary/20 hover:bg-primary/30'
                        : 'text-destructive bg-destructive/20 hover:bg-destructive/30'
                    }`}
                    style={sharedTextStyle}
                    title={isDefined ? `${seg.varName}: ${envVar?.value || '(empty)'}` : `${seg.varName} (Undefined)`}
                    onMouseEnter={(e) => {
                      if (onHoverVar) {
                        onHoverVar({
                          varName: seg.varName!,
                          editValue: envVar?.value ?? '',
                          anchorEl: e.currentTarget,
                          type: 'env',
                        });
                      }
                    }}
                    onMouseLeave={() => {
                      if (onHoverVar) {
                        onHoverVar(null);
                      }
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onHoverVar) {
                        onHoverVar({
                          varName: seg.varName!,
                          editValue: envVar?.value ?? '',
                          anchorEl: e.currentTarget,
                          type: 'env',
                        });
                      }
                    }}
                  >
                    {seg.content}
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {/* Autocomplete dropdown */}
        {isOpen && filtered.length > 0 && (
          <ul
            ref={listRef}
            role="listbox"
            className="absolute left-0 top-full mt-1 w-full min-w-[260px] max-w-sm bg-surface-container border border-outline-variant rounded-xl shadow-2xl z-50 max-h-56 overflow-y-auto py-1 animate-scale-up backdrop-blur-md"
          >
            {filtered.map((item, idx) => {
              const isSelected = idx === highlightedIndex;
              return (
                <li
                  key={`${item.value}-${idx}`}
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelect(item);
                  }}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  className={`px-3 py-1.5 flex items-center justify-between gap-3 text-xs cursor-pointer transition-colors ${
                    isSelected ? 'bg-primary/20 text-on-surface' : 'text-on-surface hover:bg-surface-container-high'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono font-medium text-xs text-primary truncate">{item.value}</span>
                    {item.category && (
                      <span className="text-3xs px-1 py-0.5 rounded bg-surface-container-highest text-on-surface-variant font-sans uppercase">
                        {item.category}
                      </span>
                    )}
                  </div>
                  {item.description && (
                    <span className="text-label text-on-surface-variant/70 truncate text-right max-w-[150px]">
                      {item.description}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }
);
