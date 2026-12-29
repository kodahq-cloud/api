import React from 'react';
import { Environment, KeyValuePair, VariableHoverState } from '../../types/request';

export interface VariableHighlightInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  activeEnv?: Environment | null;
  activeEnvironment?: Environment | null;
  pathParams?: KeyValuePair[];
  onHoverVar?: (info: VariableHoverState | null) => void;
  onPaste?: (e: React.ClipboardEvent<HTMLInputElement>) => void;
  dataTestId?: string;
}

export const VariableHighlightInput: React.FC<VariableHighlightInputProps> = React.memo(
  ({
    value,
    onChange,
    placeholder,
    className = '',
    activeEnv,
    activeEnvironment,
    pathParams,
    onHoverVar,
    onPaste,
    dataTestId,
  }: VariableHighlightInputProps) => {
    const inputRef = React.useRef<HTMLInputElement>(null);
    const mirrorRef = React.useRef<HTMLDivElement>(null);
    const resolvedEnv = activeEnvironment || activeEnv;

    // Split the URL string into plain-text segments, {{variable}} tokens, and :pathVar tokens
    const segments = React.useMemo(() => {
      const parts: { type: 'text' | 'var' | 'path'; content: string; varName?: string }[] = [];
      const str = value || '';
      if (!str) return parts;

      const tokenRegex = /(?:\{\{([^}]+)\}\})|(?:(?<=^|[\/\s]):([a-zA-Z_][a-zA-Z0-9_]*))/g;
      let last = 0;
      let match;
      const queryIdx = str.indexOf('?');

      while ((match = tokenRegex.exec(str)) !== null) {
        if (match.index > last) {
          parts.push({ type: 'text', content: str.slice(last, match.index) });
        }

        if (match[1] !== undefined) {
          parts.push({ type: 'var', content: match[0], varName: match[1].trim() });
        } else if (match[2] !== undefined) {
          if (queryIdx === -1 || match.index < queryIdx) {
            parts.push({ type: 'path', content: match[0], varName: match[2].trim() });
          } else {
            parts.push({ type: 'text', content: match[0] });
          }
        }
        last = match.index + match[0].length;
      }
      if (last < str.length) {
        parts.push({ type: 'text', content: str.slice(last) });
      }
      return parts;
    }, [value]);

    const hasVars = segments.some((s) => s.type === 'var' || s.type === 'path');

    const handleScroll = () => {
      if (inputRef.current && mirrorRef.current) {
        mirrorRef.current.scrollLeft = inputRef.current.scrollLeft;
      }
    };

    const MONO_FONT_FAMILY = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace';
    const sharedTextStyle: React.CSSProperties = {
      fontFamily: MONO_FONT_FAMILY,
      fontSize: '12px',
      lineHeight: '18px',
      letterSpacing: 'normal',
      wordSpacing: 'normal',
      boxSizing: 'border-box',
    };

    return (
      <div className={`relative flex-1 flex items-center min-w-0 font-mono ${className}`}>
        {/* Layer 1: Base input with invisible text when vars exist so tokens render on top cleanly, with colored caret */}
        <input
          ref={inputRef}
          type="text"
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          onPaste={onPaste}
          onScroll={handleScroll}
          placeholder={placeholder}
          data-testid={dataTestId}
          className={`w-full bg-transparent px-2.5 py-1 font-mono outline-hidden placeholder:text-on-surface-variant/40 tracking-normal border-0 m-0 ${
            hasVars ? 'text-transparent selection:bg-primary/30' : 'text-on-surface'
          }`}
          style={{
            ...sharedTextStyle,
            caretColor: '#3b82f6',
          }}
        />

        {/* Layer 2: Overlay token highlights above the input (pointer-events-none on container, pointer-events-auto on variable badges) */}
        {hasVars && (
          <div
            ref={mirrorRef}
            aria-hidden="true"
            className="absolute inset-0 px-2.5 py-1 font-mono whitespace-pre pointer-events-none overflow-x-hidden flex items-center select-none tracking-normal border-0 m-0"
            style={sharedTextStyle}
          >
            {segments.map((seg, i) => {
              if (seg.type === 'text') {
                return (
                  <span key={i} className="text-on-surface" style={sharedTextStyle}>
                    {seg.content}
                  </span>
                );
              }

              if (seg.type === 'path') {
                const pathParam = pathParams?.find((p) => p.key === seg.varName);
                const hasValue = !!(pathParam && pathParam.value);
                return (
                  <span
                    key={i}
                    data-testid={`path-token-${seg.varName}`}
                    className={`pointer-events-auto cursor-pointer font-mono transition-all inline-block rounded-xs ${
                      hasValue
                        ? 'text-warning bg-warning/20 hover:bg-warning/30'
                        : 'text-warning bg-warning/15 hover:bg-warning/25'
                    }`}
                    style={sharedTextStyle}
                    title={hasValue ? `:${seg.varName}: ${pathParam?.value}` : `:${seg.varName} (Path Variable)`}
                    onMouseEnter={(e) => {
                      if (onHoverVar) {
                        onHoverVar({
                          varName: seg.varName!,
                          editValue: pathParam?.value ?? '',
                          anchorEl: e.currentTarget,
                          type: 'path',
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
                          editValue: pathParam?.value ?? '',
                          anchorEl: e.currentTarget,
                          type: 'path',
                        });
                      }
                    }}
                  >
                    {seg.content}
                  </span>
                );
              }

              // variable token
              const envVar = resolvedEnv?.variables.find((v) => v.enabled && v.key === seg.varName);
              const isDefined = !!envVar;
              return (
                <span
                  key={i}
                  data-testid={`var-token-${seg.varName}`}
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
    );
  }
);
