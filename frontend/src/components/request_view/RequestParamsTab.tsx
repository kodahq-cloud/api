import React, { useState } from 'react';
import { KeyValuePair, Environment, VariableHoverState } from '../../types/request';
import { VariableHighlightInput } from './VariableHighlightInput';
import { generateUUID } from '../../utils/uuid';
import { useI18n } from '../../utils/i18n';

interface RequestParamsTabProps {
  params: KeyValuePair[];
  pathParams?: KeyValuePair[];
  activeEnvironment: Environment | null;
  onChange: (params: KeyValuePair[]) => void;
  onPathParamsChange?: (pathParams: KeyValuePair[]) => void;
  onHoverVar: (hover: VariableHoverState | null) => void;
}

export const RequestParamsTab: React.FC<RequestParamsTabProps> = ({
  params,
  pathParams = [],
  activeEnvironment,
  onChange,
  onPathParamsChange,
  onHoverVar,
}) => {
  const { t } = useI18n();
  const [isBulkEdit, setIsBulkEdit] = useState(false);
  const [bulkText, setBulkText] = useState('');

  const handleToggleBulk = () => {
    if (!isBulkEdit) {
      // Convert params to bulk string
      const lines = params
        .filter((p) => p.key || p.value)
        .map((p) => `${p.enabled ? '' : '// '}${p.key}:${p.value}`);
      setBulkText(lines.join('\n'));
      setIsBulkEdit(true);
    } else {
      // Parse bulk string to params
      const lines = bulkText.split('\n');
      const newParams: KeyValuePair[] = [];
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const isCommented = trimmed.startsWith('//');
        const clean = isCommented ? trimmed.substring(2).trim() : trimmed;
        const colonIdx = clean.indexOf(':');
        if (colonIdx !== -1) {
          newParams.push({
            id: generateUUID(),
            key: clean.substring(0, colonIdx).trim(),
            value: clean.substring(colonIdx + 1).trim(),
            enabled: !isCommented,
          });
        } else if (clean) {
          newParams.push({
            id: generateUUID(),
            key: clean,
            value: '',
            enabled: !isCommented,
          });
        }
      }
      if (newParams.length === 0) {
        newParams.push({ id: generateUUID(), key: '', value: '', enabled: true });
      }
      onChange(newParams);
      setIsBulkEdit(false);
    }
  };

  // Ensure a trailing empty param row always exists for adding new parameters
  const hasTrailingEmpty =
    params.length > 0 &&
    !params[params.length - 1].key &&
    !params[params.length - 1].value &&
    !params[params.length - 1].description;

  const effectiveParams: KeyValuePair[] =
    params.length === 0
      ? [{ id: generateUUID(), key: '', value: '', enabled: true }]
      : hasTrailingEmpty
        ? params
        : [...params, { id: generateUUID(), key: '', value: '', enabled: true }];

  const handleParamChange = (index: number, field: keyof KeyValuePair, val: any) => {
    const updated = [...effectiveParams];
    updated[index] = { ...updated[index], [field]: val };

    // Auto-append empty row if last row is filled
    const last = updated[updated.length - 1];
    if (last && (last.key || last.value)) {
      updated.push({ id: generateUUID(), key: '', value: '', enabled: true });
    }
    onChange(updated);
  };

  const handleDeleteParam = (index: number) => {
    const updated = effectiveParams.filter((_, i) => i !== index);
    if (updated.length === 0) {
      updated.push({ id: generateUUID(), key: '', value: '', enabled: true });
    }
    onChange(updated);
  };

  const handleClearAll = () => {
    onChange([{ id: generateUUID(), key: '', value: '', enabled: true }]);
  };

  const handlePathParamChange = (index: number, field: keyof KeyValuePair, val: any) => {
    if (!onPathParamsChange) return;
    const updated = [...pathParams];
    updated[index] = { ...updated[index], [field]: val };
    onPathParamsChange(updated);
  };

  return (
    <div className="p-2.5 space-y-4">
      {/* 1. Query Parameters Section */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-label-xs text-[10px] font-semibold text-on-surface uppercase tracking-wider flex items-center gap-1.5">
            <span>{t('request.queryParams', 'Query Parameters')}</span>
            <span className="text-[10px] text-on-surface-variant font-mono">
              ({params.filter((p) => p.key).length})
            </span>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClearAll}
              className="text-[10px] text-on-surface-variant hover:text-error transition-colors cursor-pointer"
            >
              {t('common.clear', 'Clear All')}
            </button>
            <button
              type="button"
              onClick={handleToggleBulk}
              className="text-[10px] font-medium text-primary hover:underline cursor-pointer"
            >
              {isBulkEdit ? t('request.keyValues', 'Key-Value Edit') : t('request.bulkEdit', 'Bulk Edit')}
            </button>
          </div>
        </div>

        {isBulkEdit ? (
          <textarea
            rows={6}
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            placeholder={`id: 101\n// filter: active\nsearch: keyword`}
            className="w-full p-2 bg-surface-container-lowest border border-outline-variant rounded-lg font-mono text-[11px] text-on-surface focus:outline-none focus:border-primary resize-none"
          />
        ) : (
          <div className="border border-outline-variant/60 rounded-lg overflow-hidden bg-surface-container-low">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-outline-variant bg-surface-container-high/40 text-[10px] font-semibold text-on-surface-variant uppercase tracking-wider">
                  <th className="w-6 px-1.5 py-1 text-center"></th>
                  <th className="px-2 py-1 w-1/3">{t('request.paramKey', 'Parameter')}</th>
                  <th className="px-2 py-1 w-1/3">{t('request.paramValue', 'Value')}</th>
                  <th className="px-2 py-1">{t('request.description', 'Description')}</th>
                  <th className="w-6 px-1 py-1 text-center"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/40 text-[11px]">
                {effectiveParams.map((param: KeyValuePair, index: number) => (
                  <tr key={param.id || index} className="group hover:bg-surface-container-high/30 transition-colors">
                    <td className="px-1.5 py-0.5 text-center">
                      <input
                        type="checkbox"
                        checked={param.enabled}
                        onChange={(e) => handleParamChange(index, 'enabled', e.target.checked)}
                        className="w-3 h-3 rounded border-outline-variant text-primary accent-primary cursor-pointer align-middle"
                      />
                    </td>
                    <td className="px-1.5 py-0.5">
                      <VariableHighlightInput
                        value={param.key}
                        onChange={(v) => handleParamChange(index, 'key', v)}
                        placeholder={t('request.paramKeyPlaceholder', 'Key')}
                        activeEnvironment={activeEnvironment}
                        onHoverVar={onHoverVar}
                        dataTestId="param-key-input"
                        className="py-0 px-1 text-on-surface text-[11px]"
                      />
                    </td>
                    <td className="px-1.5 py-0.5">
                      <VariableHighlightInput
                        value={param.value}
                        onChange={(v) => handleParamChange(index, 'value', v)}
                        placeholder={t('request.paramValuePlaceholder', 'Value')}
                        activeEnvironment={activeEnvironment}
                        onHoverVar={onHoverVar}
                        dataTestId="param-val-input"
                        className="py-0 px-1 text-on-surface text-[11px]"
                      />
                    </td>
                    <td className="px-1.5 py-0.5">
                      <input
                        type="text"
                        value={param.description || ''}
                        onChange={(e) => handleParamChange(index, 'description', e.target.value)}
                        placeholder={t('request.paramDescPlaceholder', 'Description')}
                        className="w-full bg-transparent px-1 py-0 text-[11px] text-on-surface-variant placeholder:text-on-surface-variant/40 outline-none"
                      />
                    </td>
                    <td className="px-1 py-0.5 text-center">
                      {index < effectiveParams.length - 1 && (
                        <button
                          type="button"
                          onClick={() => handleDeleteParam(index)}
                          className="opacity-0 group-hover:opacity-100 p-0.5 text-on-surface-variant hover:text-error rounded transition-opacity cursor-pointer inline-flex items-center justify-center"
                          title={t('common.delete', 'Delete')}
                        >
                          <span className="material-symbols-outlined text-[13px]">close</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 2. Path Variables Section */}
      <div className="space-y-2 pt-1 border-t border-outline-variant/40">
        <div className="flex items-center justify-between">
          <span className="font-label-xs text-[10px] font-semibold text-on-surface uppercase tracking-wider flex items-center gap-1.5">
            <span className="text-amber-500 font-bold">Path Variables</span>
            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-500 border border-amber-500/30">
              {pathParams.length}
            </span>
          </span>
        </div>

        {pathParams.length > 0 ? (
          <div className="border border-outline-variant/60 rounded-lg overflow-hidden bg-surface-container-low">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-outline-variant bg-surface-container-high/40 text-[10px] font-semibold text-on-surface-variant uppercase tracking-wider">
                  <th className="w-6 px-1.5 py-1 text-center"></th>
                  <th className="px-2 py-1 w-1/3">Path Variable</th>
                  <th className="px-2 py-1 w-1/3">{t('request.paramValue', 'Value')}</th>
                  <th className="px-2 py-1">{t('request.description', 'Description')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/40 text-[11px]">
                {pathParams.map((param: KeyValuePair, index: number) => (
                  <tr key={param.id || param.key || index} className="group hover:bg-surface-container-high/30 transition-colors">
                    <td className="px-1.5 py-0.5 text-center">
                      <input
                        type="checkbox"
                        checked={param.enabled}
                        onChange={(e) => handlePathParamChange(index, 'enabled', e.target.checked)}
                        className="w-3 h-3 rounded border-outline-variant text-amber-500 accent-amber-500 cursor-pointer align-middle"
                      />
                    </td>
                    <td className="px-1.5 py-1">
                      <div className="flex items-center gap-1 font-mono text-xs font-semibold text-amber-500 px-1">
                        <span>{param.key.startsWith(':') ? param.key.slice(1) : param.key}</span>
                      </div>
                    </td>
                    <td className="px-1.5 py-0.5">
                      <VariableHighlightInput
                        value={param.value}
                        onChange={(v) => handlePathParamChange(index, 'value', v)}
                        placeholder="Value"
                        activeEnvironment={activeEnvironment}
                        onHoverVar={onHoverVar}
                        dataTestId={`path-val-input-${param.key}`}
                        className="py-0 px-1 text-on-surface text-[11px]"
                      />
                    </td>
                    <td className="px-1.5 py-0.5">
                      <input
                        type="text"
                        value={param.description || ''}
                        onChange={(e) => handlePathParamChange(index, 'description', e.target.value)}
                        placeholder={t('request.paramDescPlaceholder', 'Description')}
                        className="w-full bg-transparent px-1 py-0 text-[11px] text-on-surface-variant placeholder:text-on-surface-variant/40 outline-none"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-3 py-2.5 bg-surface-container-lowest border border-dashed border-outline-variant/80 rounded-lg flex items-center gap-2 text-xs text-on-surface-variant/70">
            <span className="material-symbols-outlined text-[16px] text-amber-500/70">info</span>
            <span>
              No path variables detected. Use <code className="text-amber-500 font-mono bg-amber-500/10 px-1 py-0.5 rounded text-[11px]">:variable_name</code> in the URL path (e.g. <code className="text-on-surface-variant font-mono text-[10px]">/users/:userId</code>) to automatically create path variables.
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
