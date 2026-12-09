import React, { useState } from 'react';
import {
  ApiRequestItem,
  Environment,
  HttpMethod,
  KeyValuePair,
  AuthConfig,
  BodyConfig,
  CookieItem,
  VariableHoverState,
} from '../../types/request';
import { RequestUrlBar } from './RequestUrlBar';
import { RequestParamsTab } from './RequestParamsTab';
import { RequestHeadersTab } from './RequestHeadersTab';
import { RequestAuthTab } from './RequestAuthTab';
import { RequestBodyTab } from './RequestBodyTab';
import { RequestPreRequestTab } from './RequestPreRequestTab';
import { RequestTestsTab } from './RequestTestsTab';
import { CodeSnippetModal } from './CodeSnippetModal';
import { syncPathParamsWithUrl } from '../../utils/pathVariables';
import { syncQueryParamsWithUrl, syncUrlWithQueryParams } from '../../utils/queryParams';
import { parseCurlCommand } from '../../utils/postman';

interface RequestBuilderPaneProps {
  currentRequest: ApiRequestItem;
  activeEnvironment: Environment | null;
  projectCookies: CookieItem[];
  isLoading: boolean;
  onUpdateRequest: (updates: Partial<ApiRequestItem>) => void;
  onSend: () => void;
  onCancel: () => void;
  onSave: () => void;
  onOpenHistory?: () => void;
  onOpenScriptHelp?: () => void;
  onHoverVar: (hover: VariableHoverState | null) => void;
  substituteVariables: (str: string) => string;
  activeSubtab?: RequestSubtabType;
  onSubtabChange?: (tab: RequestSubtabType) => void;
}

export type RequestSubtabType = 'params' | 'authorization' | 'headers' | 'body' | 'prerequest' | 'tests';

export const RequestBuilderPane: React.FC<RequestBuilderPaneProps> = ({
  currentRequest,
  activeEnvironment,
  projectCookies,
  isLoading,
  onUpdateRequest,
  onSend,
  onCancel,
  onSave,
  onOpenHistory,
  onOpenScriptHelp,
  onHoverVar,
  substituteVariables,
  activeSubtab,
  onSubtabChange,
}) => {
  const [internalTab, setInternalTab] = useState<RequestSubtabType>('params');
  const activeRequestTab = activeSubtab ?? internalTab;
  const setActiveRequestTab = (tab: RequestSubtabType) => {
    setInternalTab(tab);
    onSubtabChange?.(tab);
  };
  const [isSnippetModalOpen, setIsSnippetModalOpen] = useState(false);

  const handleUrlPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData?.getData('text/plain') ?? '';
    if (!/^curl(?:\s|$)/i.test(pasted.trim())) return;

    try {
      const parsed = parseCurlCommand(pasted, currentRequest.project_id || '');
      e.preventDefault();
      onUpdateRequest({
        method: parsed.method,
        url: parsed.url,
        params: parsed.params,
        pathParams: parsed.pathParams,
        headers: parsed.headers,
        authType: parsed.authType,
        authData: parsed.authData,
        auth: parsed.auth,
        bodyType: parsed.bodyType,
        bodyContent: parsed.bodyContent,
        body: parsed.body,
      });
    } catch {
      // Fall back to default paste if cURL parsing fails (e.g. missing URL)
    }
  };

  const hasParams =
    (currentRequest.params || []).some((p) => p.enabled !== false && (p.key?.trim() || p.value?.trim())) ||
    (currentRequest.pathParams || []).some((p) => p.enabled !== false && (p.key?.trim() || p.value?.trim()));

  const authType = currentRequest.auth?.type || currentRequest.authType;
  const hasAuth = Boolean(authType && authType !== 'none');

  const hasHeaders = (currentRequest.headers || []).some(
    (h) => h.enabled !== false && h.key && h.key.trim() !== ''
  );

  const bodyType = currentRequest.body?.type || currentRequest.bodyType || 'none';
  const hasBody =
    bodyType !== 'none' &&
    (bodyType === 'json'
      ? Boolean(currentRequest.body?.json?.trim() || currentRequest.body?.raw?.trim() || currentRequest.bodyContent?.trim())
      : bodyType === 'raw'
        ? Boolean(currentRequest.body?.raw?.trim() || currentRequest.bodyContent?.trim())
        : bodyType === 'form-data'
          ? Boolean((currentRequest.body?.formData || []).some((f) => f.enabled !== false && (f.key?.trim() || f.value?.trim())))
          : bodyType === 'x-www-form-urlencoded'
            ? Boolean((currentRequest.body?.urlEncoded || currentRequest.body?.urlencoded || []).some((u) => u.enabled !== false && (u.key?.trim() || u.value?.trim())))
            : bodyType === 'graphql'
              ? Boolean(currentRequest.body?.graphql?.query?.trim() || currentRequest.bodyContent?.trim())
              : bodyType === 'binary'
                ? Boolean(currentRequest.body?.binary || currentRequest.bodyContent)
                : false);

  const hasPreRequest = Boolean(currentRequest.preRequestScript && currentRequest.preRequestScript.trim().length > 0);
  const hasTests = Boolean(currentRequest.testScript && currentRequest.testScript.trim().length > 0);

  const subtabs: { id: RequestSubtabType; label: string; hasContent: boolean; description?: string }[] = [
    { id: 'params', label: 'Params', hasContent: hasParams },
    { id: 'authorization', label: 'Authorization', hasContent: hasAuth },
    { id: 'headers', label: 'Headers', hasContent: hasHeaders },
    { id: 'body', label: 'Body', hasContent: hasBody },
    {
      id: 'prerequest',
      label: 'Pre-Test',
      hasContent: hasPreRequest,
      description: 'Pre-test: JavaScript that runs BEFORE the request is sent. Use it to set headers, change the URL/body, or generate variables (timestamps, UUIDs, signatures).',
    },
    {
      id: 'tests',
      label: 'Tests',
      hasContent: hasTests,
      description: 'Tests: JavaScript that runs AFTER the response arrives. Use it to assert status/body/headers and save values from the response into environment variables.',
    },
  ];

  return (
    <div className="flex flex-col h-full overflow-hidden bg-surface">
      {/* URL Bar */}
      <RequestUrlBar
        name={currentRequest.name || ''}
        method={(currentRequest.method || 'GET') as HttpMethod}
        url={currentRequest.url || ''}
        isLoading={isLoading}
        activeEnvironment={activeEnvironment}
        pathParams={currentRequest.pathParams || []}
        onNameChange={(name) => onUpdateRequest({ name })}
        onMethodChange={(method) => onUpdateRequest({ method })}
        onUrlChange={(url) => {
          const syncedPathParams = syncPathParamsWithUrl(url, currentRequest.pathParams || []);
          const syncedQueryParams = syncQueryParamsWithUrl(url, currentRequest.params || []);
          onUpdateRequest({ url, pathParams: syncedPathParams, params: syncedQueryParams });
        }}
        onUrlPaste={handleUrlPaste}
        onSend={onSend}
        onCancel={onCancel}
        onSave={onSave}
        onOpenHistory={onOpenHistory}
        onOpenCodeSnippet={() => setIsSnippetModalOpen(true)}
        onHoverVar={onHoverVar}
      />

      {/* Subtabs Selector */}
      <div className="flex items-center px-3 border-b border-outline-variant/60 bg-surface-container-lowest gap-1 shrink-0">
        {subtabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveRequestTab(tab.id)}
            title={tab.description}
            className={`py-1.5 px-2.5 text-[11px] font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeRequestTab === tab.id
                ? 'border-primary text-primary'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {tab.hasContent && (
              <span
                data-testid={`subtab-dot-${tab.id}`}
                className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0 shadow-xs"
                title="Configured"
              />
            )}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* Request Subtab Content Pane */}
      <div className="flex-1 overflow-y-auto">
        {activeRequestTab === 'params' && (
          <RequestParamsTab
            params={currentRequest.params || []}
            pathParams={currentRequest.pathParams || []}
            activeEnvironment={activeEnvironment}
            onChange={(params: KeyValuePair[]) => {
              const syncedUrl = syncUrlWithQueryParams(currentRequest.url || '', params);
              const syncedPathParams = syncPathParamsWithUrl(syncedUrl, currentRequest.pathParams || []);
              onUpdateRequest({ params, url: syncedUrl, pathParams: syncedPathParams });
            }}
            onPathParamsChange={(pathParams: KeyValuePair[]) => onUpdateRequest({ pathParams })}
            onHoverVar={onHoverVar}
          />
        )}
        {activeRequestTab === 'authorization' && (
          <RequestAuthTab
            auth={currentRequest.auth || { type: 'none' }}
            activeEnvironment={activeEnvironment}
            onChange={(auth: AuthConfig) => onUpdateRequest({ auth })}
            onHoverVar={onHoverVar}
          />
        )}
        {activeRequestTab === 'headers' && (
          <RequestHeadersTab
            headers={currentRequest.headers || []}
            activeEnvironment={activeEnvironment}
            onChange={(headers: KeyValuePair[]) => onUpdateRequest({ headers })}
            onHoverVar={onHoverVar}
            currentRequest={currentRequest}
            projectCookies={projectCookies}
            substituteVariables={substituteVariables}
          />
        )}
        {activeRequestTab === 'body' && (
          <RequestBodyTab
            body={(() => {
              const b = currentRequest.body;
              if (!b) {
                return {
                  type: currentRequest.bodyType || 'none',
                  raw: currentRequest.bodyContent || '',
                  json: currentRequest.bodyType === 'json' ? (currentRequest.bodyContent || '') : undefined,
                };
              }
              if (b.type === 'none' && currentRequest.bodyType && currentRequest.bodyType !== 'none') {
                return {
                  ...b,
                  type: currentRequest.bodyType,
                  raw: b.raw || currentRequest.bodyContent || '',
                  json: currentRequest.bodyType === 'json' ? (b.json || b.raw || currentRequest.bodyContent || '') : b.json,
                };
              }
              return b;
            })()}
            protocol={currentRequest.protocol || (currentRequest as any).type || 'rest'}
            url={currentRequest.url}
            headers={currentRequest.headers}
            activeEnvironment={activeEnvironment}
            onChange={(body: BodyConfig) =>
              onUpdateRequest({
                body,
                bodyType: body.type,
                bodyContent: body.raw || body.json || '',
              })
            }
            onHoverVar={onHoverVar}
          />
        )}
        {activeRequestTab === 'prerequest' && (
          <RequestPreRequestTab
            preRequestScript={currentRequest.preRequestScript || ''}
            activeEnvironment={activeEnvironment}
            onChange={(preRequestScript) => onUpdateRequest({ preRequestScript })}
            onOpenHelp={onOpenScriptHelp}
          />
        )}
        {activeRequestTab === 'tests' && (
          <RequestTestsTab
            testScript={currentRequest.testScript || ''}
            activeEnvironment={activeEnvironment}
            onChange={(testScript) => onUpdateRequest({ testScript })}
            onOpenHelp={onOpenScriptHelp}
          />
        )}
      </div>

      {/* Code Snippet Modal */}
      {isSnippetModalOpen && (
        <CodeSnippetModal
          isOpen={isSnippetModalOpen}
          onClose={() => setIsSnippetModalOpen(false)}
          request={currentRequest as any}
          activeEnvironment={activeEnvironment}
        />
      )}
    </div>
  );
};
