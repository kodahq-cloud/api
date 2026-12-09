import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BodyConfig, BodyType, KeyValuePair, Environment, VariableHoverState } from '../../types/request';
import { VariableHighlightInput } from './VariableHighlightInput';
import { CodeEditor } from '../CodeEditor';
import { generateUUID } from '../../utils/uuid';
import { useI18n } from '../../utils/i18n';
import { stripJsonComments } from '../../utils/jsonComments';
import { GRAPHQL_INTROSPECTION_QUERY, parseGraphQLSchema, formatGraphQLQuery, ParsedGraphQLSchema } from '../../utils/graphql';
import { ExecuteHttpRequest } from '../../../bindings/github.com/kodahq-cloud/api/app';
import { resolveTlsPayloadForUrl } from '../../utils/tlsSettings';

interface RequestBodyTabProps {
  body: BodyConfig;
  protocol?: string;
  url?: string;
  headers?: KeyValuePair[];
  activeEnvironment: Environment | null;
  onChange: (body: BodyConfig) => void;
  onHoverVar: (hover: VariableHoverState | null) => void;
}

const ALL_BODY_TYPES: { type: BodyType; label: string }[] = [
  { type: 'none', label: 'none' },
  { type: 'form-data', label: 'Form Data' },
  { type: 'x-www-form-urlencoded', label: 'x-www-form-urlencoded' },
  { type: 'raw', label: 'raw' },
  { type: 'binary', label: 'binary' },
  { type: 'graphql', label: 'GraphQL' },
];

export const RequestBodyTab: React.FC<RequestBodyTabProps> = ({
  body,
  protocol = 'rest',
  url,
  headers,
  activeEnvironment,
  onChange,
  onHoverVar,
}) => {
  const { t } = useI18n();
  const rawBodyType = body.type || 'none';
  const currentType: BodyType =
    rawBodyType === 'json' || rawBodyType === 'xml' ? 'raw' : rawBodyType;
  const rawType = body.rawType || (rawBodyType === 'xml' ? 'xml' : 'json');

  // GraphQL Schema Introspection State
  const [isFetchingSchema, setIsFetchingSchema] = useState(false);
  const [schemaExplorerOpen, setSchemaExplorerOpen] = useState(false);
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [schemaData, setSchemaData] = useState<ParsedGraphQLSchema | null>(null);

  // Form-data inline Text/File dropdown state
  const [openFormDataTypeIndex, setOpenFormDataTypeIndex] = useState<number | null>(null);
  const formDataTypeDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (openFormDataTypeIndex === null) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        formDataTypeDropdownRef.current &&
        !formDataTypeDropdownRef.current.contains(e.target as Node)
      ) {
        setOpenFormDataTypeIndex(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenFormDataTypeIndex(null);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openFormDataTypeIndex]);

  const handleFetchSchema = async () => {
    if (!url) {
      setSchemaError('Please enter a GraphQL endpoint URL first');
      return;
    }
    setIsFetchingSchema(true);
    setSchemaError(null);

    try {
      // Substitute environment variables in URL
      let resolvedUrl = url;
      if (activeEnvironment && Array.isArray(activeEnvironment.variables)) {
        for (const v of activeEnvironment.variables) {
          if (v.enabled && v.key) {
            resolvedUrl = resolvedUrl.split(`{{${v.key}}}`).join(v.value || '');
          }
        }
      }

      const reqHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (headers) {
        for (const h of headers) {
          if (h.enabled !== false && h.key) {
            reqHeaders[h.key] = h.value;
          }
        }
      }

      const payload = {
        method: 'POST',
        url: resolvedUrl,
        headers: reqHeaders,
        body: JSON.stringify({ query: GRAPHQL_INTROSPECTION_QUERY }),
        ...resolveTlsPayloadForUrl(resolvedUrl),
      };

      const res = await ExecuteHttpRequest(payload as any);
      if (res && res.body) {
        const json = JSON.parse(res.body);
        const parsed = parseGraphQLSchema(json);
        setSchemaData(parsed);
        setSchemaExplorerOpen(true);
      } else {
        throw new Error('No response received from GraphQL endpoint');
      }
    } catch (err: any) {
      setSchemaError(err?.message || 'Failed to fetch schema');
    } finally {
      setIsFetchingSchema(false);
    }
  };

  const handleBeautifyGraphQL = () => {
    const currentQ = body.graphqlQuery || body.graphql?.query || '';
    const beautified = formatGraphQLQuery(currentQ);
    onChange({
      ...body,
      graphqlQuery: beautified,
      graphql: { query: beautified, variables: body.graphqlVariables || body.graphql?.variables || '' },
    });
  };

  const handleInsertField = (field: { name: string; args: any[] }, isMutation = false) => {
    const currentQ = body.graphqlQuery || body.graphql?.query || '';
    const argsStr = field.args.length > 0
      ? `(${field.args.map((a) => `${a.name}: $${a.name}`).join(', ')})`
      : '';
    const snippet = `\n  ${field.name}${argsStr} {\n    id\n  }`;

    let newQ = '';
    if (!currentQ.trim()) {
      newQ = `${isMutation ? 'mutation' : 'query'} {\n  ${field.name}${argsStr} {\n    id\n  }\n}`;
    } else {
      newQ = currentQ.replace(/}\s*$/, `${snippet}\n}`);
    }

    onChange({
      ...body,
      graphqlQuery: newQ,
      graphql: { query: newQ, variables: body.graphqlVariables || body.graphql?.variables || '' },
    });
  };

  // Only include GraphQL in body types list if the request protocol is 'graphql'
  const bodyTypes = useMemo(() => {
    if (protocol === 'graphql') {
      return ALL_BODY_TYPES;
    }
    return ALL_BODY_TYPES.filter((bt) => bt.type !== 'graphql');
  }, [protocol]);

  const handleTypeChange = (type: BodyType) => {
    onChange({ ...body, type });
  };

  const handleRawChange = (raw: string) => {
    onChange({
      ...body,
      raw,
      json: rawType === 'json' ? raw : body.json,
    });
  };

  const handleRawTypeChange = (newRawType: 'json' | 'text' | 'xml' | 'html' | 'javascript') => {
    onChange({
      ...body,
      type: body.type === 'json' || body.type === 'xml' ? 'raw' : body.type,
      rawType: newRawType,
      json: newRawType === 'json' ? (body.raw || body.json || '') : body.json,
    });
  };

  const handleJsonBeautify = () => {
    try {
      const content = body.raw || body.json || '';
      if (rawType === 'json') {
        const parsed = JSON.parse(stripJsonComments(content));
        const formatted = JSON.stringify(parsed, null, 2);
        onChange({ ...body, raw: formatted, json: formatted });
      }
    } catch {
      // ignore JSON parse errors
    }
  };

  const ensureTrailingEmptyRow = (
    rows: KeyValuePair[] | undefined,
    extra: Partial<KeyValuePair> = {}
  ): KeyValuePair[] => {
    const list = rows || [];
    const last = list[list.length - 1];
    const hasTrailingEmpty =
      list.length > 0 && !last.key && !last.value && !last.description;
    if (list.length === 0) {
      return [{ id: generateUUID(), key: '', value: '', enabled: true, ...extra }];
    }
    return hasTrailingEmpty
      ? list
      : [...list, { id: generateUUID(), key: '', value: '', enabled: true, ...extra }];
  };

  const effectiveFormData = ensureTrailingEmptyRow(body.formData, { type: 'text' });

  const effectiveUrlencoded = ensureTrailingEmptyRow(
    (body.urlencoded && body.urlencoded.length > 0) ? body.urlencoded : body.urlEncoded
  );

  const handleFormDataChange = (index: number, field: keyof KeyValuePair, val: any) => {
    const updated = [...effectiveFormData];
    updated[index] = { ...updated[index], [field]: val };
    const last = updated[updated.length - 1];
    if (last && (last.key || last.value)) {
      updated.push({ id: generateUUID(), key: '', value: '', type: 'text', enabled: true });
    }
    onChange({ ...body, formData: updated });
  };

  const handleDeleteFormData = (index: number) => {
    const updated = effectiveFormData.filter((_, i) => i !== index);
    if (updated.length === 0) {
      updated.push({ id: generateUUID(), key: '', value: '', type: 'text', enabled: true });
    }
    onChange({ ...body, formData: updated });
  };

  const handleUrlencodedChange = (index: number, field: keyof KeyValuePair, val: any) => {
    const updated = [...effectiveUrlencoded];
    updated[index] = { ...updated[index], [field]: val };
    const last = updated[updated.length - 1];
    if (last && (last.key || last.value)) {
      updated.push({ id: generateUUID(), key: '', value: '', enabled: true });
    }
    onChange({ ...body, urlencoded: updated, urlEncoded: updated });
  };

  const handleDeleteUrlencoded = (index: number) => {
    const updated = effectiveUrlencoded.filter((_, i) => i !== index);
    if (updated.length === 0) {
      updated.push({ id: generateUUID(), key: '', value: '', enabled: true });
    }
    onChange({ ...body, urlencoded: updated, urlEncoded: updated });
  };

  return (
    <div className="p-2.5 space-y-2">
      {/* Radio Selector */}
      <div className="flex items-center gap-3 flex-wrap pb-1.5 border-b border-outline-variant/60 text-[11px]">
        {bodyTypes.map((bt) => (
          <label
            key={bt.type}
            className="flex items-center gap-1 cursor-pointer text-on-surface-variant hover:text-on-surface"
          >
            <input
              type="radio"
              name="body-type"
              checked={currentType === bt.type}
              onChange={() => handleTypeChange(bt.type)}
              className="w-3 h-3 accent-primary text-primary"
            />
            <span className={currentType === bt.type ? 'font-bold text-on-surface' : ''}>
              {bt.label}
            </span>
          </label>
        ))}
      </div>

      {/* None */}
      {currentType === 'none' && (
        <div className="p-4 text-center text-on-surface-variant/70 border border-dashed border-outline-variant rounded-lg bg-surface-container-low">
          <span className="material-symbols-outlined text-[20px] mb-0.5">block</span>
          <p className="text-[11px] font-medium text-on-surface">{t('request.noBody', 'This request does not have a body')}</p>
        </div>
      )}

      {/* Form Data */}
      {currentType === 'form-data' && (
        <div className="space-y-1.5">
          <div className="border border-outline-variant/60 rounded-lg overflow-visible bg-surface-container-low">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-outline-variant/60 bg-surface-container-high/30 text-[11px] font-semibold text-on-surface-variant">
                  <th className="w-8 px-1.5 py-1.5 text-center border-r border-outline-variant/40"></th>
                  <th className="px-2.5 py-1.5 w-[30%] border-r border-outline-variant/40">Key</th>
                  <th className="px-2.5 py-1.5 w-[35%] border-r border-outline-variant/40">Value</th>
                  <th className="px-2.5 py-1.5">Description</th>
                  <th className="w-7 px-1 py-1.5 text-center"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/40 text-xs">
                {effectiveFormData.map((item, index) => {
                  const isFileType = item.type === 'file';
                  const isTypeDropdownOpen = openFormDataTypeIndex === index;
                  const isTrailingEmptyRow =
                    index === effectiveFormData.length - 1 &&
                    !item.key &&
                    !item.value &&
                    !item.description;
                  return (
                    <tr key={item.id || index} className="group hover:bg-surface-container-high/25 transition-colors">
                      <td className="px-1.5 py-1 text-center border-r border-outline-variant/40">
                        {!isTrailingEmptyRow && (
                          <input
                            type="checkbox"
                            checked={item.enabled}
                            onChange={(e) => handleFormDataChange(index, 'enabled', e.target.checked)}
                            className="w-3.5 h-3.5 rounded border-outline-variant text-primary accent-primary cursor-pointer align-middle"
                          />
                        )}
                      </td>
                      <td className="px-2 py-0.5 border-r border-outline-variant/40">
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex-1 min-w-0">
                            <VariableHighlightInput
                              value={item.key}
                              onChange={(v) => handleFormDataChange(index, 'key', v)}
                              placeholder="Key"
                              activeEnvironment={activeEnvironment}
                              onHoverVar={onHoverVar}
                              className="py-0.5 px-0.5 text-on-surface text-xs"
                            />
                          </div>

                          {/* Inline Text / File Dropdown (Postman style) */}
                          <div
                            ref={isTypeDropdownOpen ? formDataTypeDropdownRef : undefined}
                            className={`relative shrink-0 ${
                              isTrailingEmptyRow && !isTypeDropdownOpen
                                ? 'opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity'
                                : ''
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setOpenFormDataTypeIndex(isTypeDropdownOpen ? null : index)
                              }
                              aria-haspopup="listbox"
                              aria-expanded={isTypeDropdownOpen}
                              className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
                            >
                              <span>{isFileType ? 'File' : 'Text'}</span>
                              <span
                                className={`material-symbols-outlined text-[14px] transition-transform ${
                                  isTypeDropdownOpen ? 'rotate-180' : ''
                                }`}
                              >
                                expand_more
                              </span>
                            </button>

                            {isTypeDropdownOpen && (
                              <div
                                role="listbox"
                                className="absolute right-0 top-full mt-1 min-w-[78px] bg-surface-container-high border border-outline-variant rounded-lg shadow-2xl p-1 z-50 animate-fade-in"
                              >
                                <button
                                  type="button"
                                  role="option"
                                  aria-selected={!isFileType}
                                  onClick={() => {
                                    handleFormDataChange(index, 'type', 'text');
                                    setOpenFormDataTypeIndex(null);
                                  }}
                                  className={`w-full px-2.5 py-1 rounded-md text-xs text-center transition-colors cursor-pointer ${
                                    !isFileType
                                      ? 'bg-white/10 text-on-surface font-semibold'
                                      : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest'
                                  }`}
                                >
                                  Text
                                </button>
                                <button
                                  type="button"
                                  role="option"
                                  aria-selected={isFileType}
                                  onClick={() => {
                                    handleFormDataChange(index, 'type', 'file');
                                    setOpenFormDataTypeIndex(null);
                                  }}
                                  className={`w-full px-2.5 py-1 rounded-md text-xs text-center transition-colors cursor-pointer ${
                                    isFileType
                                      ? 'bg-white/10 text-on-surface font-semibold'
                                      : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest'
                                  }`}
                                >
                                  File
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-0.5 border-r border-outline-variant/40">
                        {isFileType ? (
                          <div className="flex items-center gap-1.5 py-0.5">
                            {item.fileName || item.value ? (
                              <div className="flex items-center gap-1 px-2 py-0.5 bg-primary/10 border border-primary/30 rounded-md text-[10px] text-primary font-mono max-w-[180px]">
                                <span className="material-symbols-outlined text-[13px]">attach_file</span>
                                <span className="truncate" title={item.fileName || item.value}>{item.fileName || item.value}</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const updated = [...effectiveFormData];
                                    updated[index] = {
                                      ...updated[index],
                                      value: '',
                                      fileName: '',
                                      fileData: '',
                                    };
                                    onChange({ ...body, formData: updated });
                                  }}
                                  className="text-primary hover:text-error ml-1 cursor-pointer"
                                  title="Clear file"
                                >
                                  <span className="material-symbols-outlined text-[12px]">close</span>
                                </button>
                              </div>
                            ) : null}
                            <label className="px-2 py-0.5 bg-surface-container hover:bg-surface-container-high border border-outline-variant/60 rounded-md text-[10px] font-medium text-on-surface-variant hover:text-on-surface cursor-pointer flex items-center gap-1 transition-colors">
                              <span className="material-symbols-outlined text-[12px]">upload_file</span>
                              <span>{item.fileName || item.value ? 'Change' : 'Select Files'}</span>
                              <input
                                type="file"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) {
                                    const applyFileUpdate = (fileData?: string) => {
                                      const updated = [...effectiveFormData];
                                      updated[index] = {
                                        ...updated[index],
                                        value: file.name,
                                        fileName: file.name,
                                        fileData: fileData ?? updated[index]?.fileData ?? '',
                                      };
                                      const last = updated[updated.length - 1];
                                      if (last && (last.key || last.value)) {
                                        updated.push({ id: generateUUID(), key: '', value: '', type: 'text', enabled: true });
                                      }
                                      onChange({ ...body, formData: updated });
                                    };

                                    applyFileUpdate();
                                    if (typeof FileReader !== 'undefined') {
                                      const reader = new FileReader();
                                      reader.onload = () => {
                                        if (typeof reader.result === 'string') {
                                          applyFileUpdate(reader.result);
                                        }
                                      };
                                      reader.readAsDataURL(file);
                                    }
                                  }
                                }}
                              />
                            </label>
                          </div>
                        ) : (
                          <VariableHighlightInput
                            value={item.value}
                            onChange={(v) => handleFormDataChange(index, 'value', v)}
                            placeholder="Value"
                            activeEnvironment={activeEnvironment}
                            onHoverVar={onHoverVar}
                            className="py-0 px-1 text-on-surface text-[11px]"
                          />
                        )}
                      </td>
                      <td className="px-2 py-0.5 border-r border-outline-variant/40">
                        <input
                          type="text"
                          value={item.description || ''}
                          onChange={(e) => handleFormDataChange(index, 'description', e.target.value)}
                          placeholder="Description"
                          className="w-full bg-transparent px-0.5 py-0.5 text-xs text-on-surface-variant placeholder:text-on-surface-variant/40 outline-none"
                        />
                      </td>
                      <td className="px-1 py-0.5 text-center">
                        {index < effectiveFormData.length - 1 && (
                          <button
                            type="button"
                            onClick={() => handleDeleteFormData(index)}
                            className="opacity-0 group-hover:opacity-100 p-0.5 text-on-surface-variant hover:text-error rounded transition-opacity cursor-pointer inline-flex items-center justify-center"
                          >
                            <span className="material-symbols-outlined text-[13px]">close</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* x-www-form-urlencoded */}
      {currentType === 'x-www-form-urlencoded' && (
        <div className="space-y-1.5">
          <div className="border border-outline-variant/60 rounded-lg overflow-hidden bg-surface-container-low">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-outline-variant bg-surface-container-high/40 text-[10px] font-semibold text-on-surface-variant uppercase tracking-wider">
                  <th className="w-6 px-1.5 py-1 text-center"></th>
                  <th className="px-2 py-1 w-1/3">Key</th>
                  <th className="px-2 py-1 w-1/3">Value</th>
                  <th className="px-2 py-1">Description</th>
                  <th className="w-6 px-1 py-1 text-center"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/40 text-[11px]">
                {effectiveUrlencoded.map((item, index) => (
                  <tr key={item.id || index} className="group hover:bg-surface-container-high/30 transition-colors">
                    <td className="px-1.5 py-0.5 text-center">
                      <input
                        type="checkbox"
                        checked={item.enabled}
                        onChange={(e) => handleUrlencodedChange(index, 'enabled', e.target.checked)}
                        className="w-3 h-3 rounded border-outline-variant text-primary accent-primary cursor-pointer align-middle"
                      />
                    </td>
                    <td className="px-1.5 py-0.5">
                      <VariableHighlightInput
                        value={item.key}
                        onChange={(v) => handleUrlencodedChange(index, 'key', v)}
                        placeholder="Key"
                        activeEnvironment={activeEnvironment}
                        onHoverVar={onHoverVar}
                        className="py-0 px-1 text-on-surface text-[11px]"
                      />
                    </td>
                    <td className="px-1.5 py-0.5">
                      <VariableHighlightInput
                        value={item.value}
                        onChange={(v) => handleUrlencodedChange(index, 'value', v)}
                        placeholder="Value"
                        activeEnvironment={activeEnvironment}
                        onHoverVar={onHoverVar}
                        className="py-0 px-1 text-on-surface text-[11px]"
                      />
                    </td>
                    <td className="px-1.5 py-0.5">
                      <input
                        type="text"
                        value={item.description || ''}
                        onChange={(e) => handleUrlencodedChange(index, 'description', e.target.value)}
                        placeholder="Description (optional)"
                        className="w-full bg-transparent px-1 py-0 text-[11px] text-on-surface-variant placeholder:text-on-surface-variant/40 outline-none"
                      />
                    </td>
                    <td className="px-1 py-0.5 text-center">
                      {index < effectiveUrlencoded.length - 1 && (
                        <button
                          type="button"
                          onClick={() => handleDeleteUrlencoded(index)}
                          className="opacity-0 group-hover:opacity-100 p-0.5 text-on-surface-variant hover:text-error rounded transition-opacity cursor-pointer inline-flex items-center justify-center"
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
        </div>
      )}

      {/* Raw */}
      {currentType === 'raw' && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-semibold text-on-surface-variant uppercase tracking-wider">
                Raw Payload
              </span>
              {activeEnvironment && activeEnvironment.variables && activeEnvironment.variables.filter((v) => v.enabled && v.key).length > 0 && (
                <div className="hidden sm:flex items-center gap-1">
                  <span className="text-[9px] text-on-surface-variant font-medium">Insert Env:</span>
                  <div className="flex items-center gap-1 overflow-x-auto max-w-[280px] no-scrollbar">
                    {activeEnvironment.variables
                      .filter((v) => v.enabled && v.key)
                      .slice(0, 5)
                      .map((v) => (
                        <button
                          key={v.id || v.key}
                          type="button"
                          onClick={() => {
                            const current = body.raw || body.json || '';
                            const toInsert = `{{${v.key}}}`;
                            handleRawChange(current ? `${current} ${toInsert}` : toInsert);
                          }}
                          className="px-1.5 py-0.2 rounded bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 text-[9px] font-mono cursor-pointer transition-colors shrink-0"
                          title={`Click to insert {{${v.key}}} (Value: ${v.value})`}
                        >
                          {`{{${v.key}}}`}
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </div>
            <div className="flex items-center gap-2">
              {rawType === 'json' && (
                <button
                  type="button"
                  onClick={handleJsonBeautify}
                  className="text-[10px] px-2 py-0.5 bg-surface-container hover:bg-surface-container-high border border-outline-variant rounded-md text-primary hover:underline transition-colors cursor-pointer flex items-center gap-1 font-medium"
                >
                  <span className="material-symbols-outlined text-[12px]">auto_fix_high</span>
                  <span>{t('request.beautify', 'Beautify')}</span>
                </button>
              )}
              <select
                value={rawType}
                onChange={(e) => handleRawTypeChange(e.target.value as any)}
                className="bg-surface-container text-on-surface text-[10px] font-semibold rounded px-2 py-0.5 border border-outline-variant/60 focus:outline-none cursor-pointer appearance-none"
              >
                <option value="json" className="bg-surface-container text-on-surface">JSON</option>
                <option value="text" className="bg-surface-container text-on-surface">Text</option>
                <option value="xml" className="bg-surface-container text-on-surface">XML</option>
                <option value="html" className="bg-surface-container text-on-surface">HTML</option>
                <option value="javascript" className="bg-surface-container text-on-surface">JavaScript</option>
              </select>
            </div>
          </div>
          <CodeEditor
            language={
              rawType === 'xml'
                ? 'xml'
                : rawType === 'html'
                ? 'html'
                : rawType === 'text'
                ? 'text'
                : rawType === 'javascript'
                ? 'javascript'
                : 'json'
            }
            value={body.raw || body.json || ''}
            onChange={handleRawChange}
            minHeight="220px"
            className="w-full"
          />
        </div>
      )}

      {/* Binary */}
      {currentType === 'binary' && (
        <div className="p-4 border border-dashed border-outline-variant/80 rounded-xl bg-surface-container-low flex flex-col items-center justify-center text-center space-y-2.5">
          <div className="w-10 h-10 rounded-full bg-surface-container-high flex items-center justify-center text-primary">
            <span className="material-symbols-outlined text-[20px]">upload_file</span>
          </div>
          {body.binary?.fileName ? (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 px-3 py-1 bg-surface-container border border-outline-variant rounded-lg text-xs font-mono text-on-surface">
                <span className="material-symbols-outlined text-primary text-[15px]">description</span>
                <span className="font-bold">{body.binary.fileName}</span>
              </div>
              <div className="flex items-center justify-center gap-2">
                <label className="text-[10px] text-primary hover:underline cursor-pointer font-medium">
                  Change file
                  <input
                    type="file"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        const filePath = (file as any).path || file.name;
                        onChange({ ...body, binary: { fileName: file.name, filePath } });
                        if (typeof FileReader !== 'undefined') {
                          const reader = new FileReader();
                          reader.onload = () => {
                            if (typeof reader.result === 'string') {
                              onChange({
                                ...body,
                                binary: { fileName: file.name, filePath, fileData: reader.result },
                              });
                            }
                          };
                          reader.readAsDataURL(file);
                        }
                      }
                    }}
                  />
                </label>
                <span className="text-on-surface-variant/40">•</span>
                <button
                  type="button"
                  onClick={() => onChange({ ...body, binary: undefined })}
                  className="text-[10px] text-error hover:underline cursor-pointer font-medium"
                >
                  Remove
                </button>
              </div>
            </div>
          ) : (
            <>
              <div>
                <p className="text-xs font-semibold text-on-surface">Select a binary file to send in body</p>
                <p className="text-[10px] text-on-surface-variant mt-0.5">Supported any image, pdf, archive, or binary stream</p>
              </div>
              <label className="px-3 py-1 bg-primary text-on-primary rounded-lg text-xs font-bold hover:bg-primary/90 transition-colors cursor-pointer inline-flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[15px]">attach_file</span>
                <span>Select File</span>
                <input
                  type="file"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      const filePath = (file as any).path || file.name;
                      onChange({ ...body, binary: { fileName: file.name, filePath } });
                      if (typeof FileReader !== 'undefined') {
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (typeof reader.result === 'string') {
                            onChange({
                              ...body,
                              binary: { fileName: file.name, filePath, fileData: reader.result },
                            });
                          }
                        };
                        reader.readAsDataURL(file);
                      }
                    }
                  }}
                />
              </label>
            </>
          )}
        </div>
      )}

      {/* GraphQL */}
      {currentType === 'graphql' && (
        <div className="space-y-3">
          {/* GraphQL Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-2 bg-surface-container-low rounded-xl border border-outline-variant/60">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleFetchSchema}
                disabled={isFetchingSchema}
                className="px-2.5 py-1 bg-primary text-on-primary rounded-lg text-xs font-semibold flex items-center gap-1.5 hover:bg-primary/90 transition-colors cursor-pointer shadow-xs disabled:opacity-50"
              >
                <span className={`material-symbols-outlined text-[15px] ${isFetchingSchema ? 'animate-spin' : ''}`}>
                  {isFetchingSchema ? 'sync' : 'schema'}
                </span>
                <span>{isFetchingSchema ? 'Fetching...' : 'Fetch Schema'}</span>
              </button>

              {schemaData && (
                <button
                  type="button"
                  onClick={() => setSchemaExplorerOpen(!schemaExplorerOpen)}
                  className={`px-2.5 py-1 border rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                    schemaExplorerOpen
                      ? 'bg-primary/10 border-primary text-primary'
                      : 'bg-surface border-outline-variant text-on-surface hover:bg-surface-container-high'
                  }`}
                >
                  <span className="material-symbols-outlined text-[15px]">account_tree</span>
                  <span>Schema Explorer</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleBeautifyGraphQL}
                className="px-2.5 py-1 bg-surface border border-outline-variant rounded-lg text-xs font-medium text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer flex items-center gap-1"
              >
                <span className="material-symbols-outlined text-[15px]">auto_fix_high</span>
                <span>Beautify</span>
              </button>
            </div>

            {/* Operation Name */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-on-surface-variant font-medium">Operation Name:</span>
              <input
                type="text"
                value={body.graphql?.operationName || ''}
                onChange={(e) => {
                  const op = e.target.value;
                  onChange({
                    ...body,
                    graphql: {
                      query: body.graphqlQuery || body.graphql?.query || '',
                      variables: body.graphqlVariables || body.graphql?.variables || '',
                      operationName: op,
                    },
                  });
                }}
                placeholder="optional"
                className="px-2 py-0.5 bg-surface border border-outline-variant rounded-md text-xs text-on-surface outline-none focus:border-primary w-28 font-mono"
              />
            </div>
          </div>

          {schemaError && (
            <div className="p-2 bg-error/10 border border-error/20 rounded-lg text-xs text-error flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[15px]">error</span>
              <span>{schemaError}</span>
            </div>
          )}

          {/* Main Grid: Schema Explorer (if open) + Query + Variables */}
          <div className="flex gap-4">
            {/* Schema Explorer Panel */}
            {schemaExplorerOpen && schemaData && (
              <div className="w-64 border border-outline-variant rounded-xl bg-surface-container-lowest p-3 flex flex-col max-h-[360px] overflow-y-auto shrink-0 animate-fade-in text-xs">
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-outline-variant/60">
                  <span className="font-bold text-on-surface flex items-center gap-1">
                    <span className="material-symbols-outlined text-[16px] text-primary">account_tree</span>
                    <span>Schema Docs</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setSchemaExplorerOpen(false)}
                    className="text-on-surface-variant hover:text-on-surface cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">close</span>
                  </button>
                </div>

                {/* Queries List */}
                <div className="space-y-1 mb-3">
                  <span className="text-[10px] uppercase font-bold text-primary tracking-wider">Queries</span>
                  {schemaData.queries.map((q) => (
                    <div
                      key={q.name}
                      onClick={() => handleInsertField(q, false)}
                      className="p-1.5 rounded-lg hover:bg-surface-container cursor-pointer transition-colors group flex items-start justify-between"
                      title={q.description || `Click to insert query ${q.name}`}
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-on-surface group-hover:text-primary">{q.name}</span>
                        <div className="text-[10px] text-on-surface-variant/70 font-mono truncate">{q.returnType}</div>
                      </div>
                      <span className="material-symbols-outlined text-[13px] text-primary opacity-0 group-hover:opacity-100 transition-opacity">add</span>
                    </div>
                  ))}
                </div>

                {/* Mutations List */}
                {schemaData.mutations.length > 0 && (
                  <div className="space-y-1 mb-3">
                    <span className="text-[10px] uppercase font-bold text-amber-500 tracking-wider">Mutations</span>
                    {schemaData.mutations.map((m) => (
                      <div
                        key={m.name}
                        onClick={() => handleInsertField(m, true)}
                        className="p-1.5 rounded-lg hover:bg-surface-container cursor-pointer transition-colors group flex items-start justify-between"
                        title={m.description || `Click to insert mutation ${m.name}`}
                      >
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-on-surface group-hover:text-amber-500">{m.name}</span>
                          <div className="text-[10px] text-on-surface-variant/70 font-mono truncate">{m.returnType}</div>
                        </div>
                        <span className="material-symbols-outlined text-[13px] text-amber-500 opacity-0 group-hover:opacity-100 transition-opacity">add</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Types List */}
                {schemaData.types.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-[10px] uppercase font-bold text-on-surface-variant tracking-wider">Types</span>
                    {schemaData.types.slice(0, 20).map((t) => (
                      <div key={t.name} className="p-1 text-[11px] font-mono text-on-surface-variant">
                        <span>{t.name}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Query & Variables Editor Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 flex-1 min-w-0">
              <div>
                <span className="text-[11px] font-semibold text-on-surface-variant uppercase tracking-wider block mb-1.5">
                  GraphQL Query
                </span>
                <CodeEditor
                  language="text"
                  value={body.graphqlQuery || body.graphql?.query || ''}
                  onChange={(q) => {
                    onChange({
                      ...body,
                      graphqlQuery: q,
                      graphql: {
                        query: q,
                        variables: body.graphqlVariables || body.graphql?.variables || '',
                        operationName: body.graphql?.operationName,
                      },
                    });
                  }}
                  minHeight="240px"
                  className="w-full"
                />
              </div>
              <div>
                <span className="text-[11px] font-semibold text-on-surface-variant uppercase tracking-wider block mb-1.5">
                  GraphQL Variables (JSON)
                </span>
                <CodeEditor
                  language="json"
                  value={body.graphqlVariables || body.graphql?.variables || ''}
                  onChange={(v) => {
                    onChange({
                      ...body,
                      graphqlVariables: v,
                      graphql: {
                        query: body.graphqlQuery || body.graphql?.query || '',
                        variables: v,
                        operationName: body.graphql?.operationName,
                      },
                    });
                  }}
                  minHeight="240px"
                  className="w-full"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
