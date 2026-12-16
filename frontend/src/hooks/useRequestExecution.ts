import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  ApiRequestItem,
  ApiResponseState,
  Environment,
  CookieItem,
  HistoryItem,
} from '../types/request';
import { DEFAULT_USER_AGENT } from '../constants/headers';
import { stripJsonComments } from '../utils/jsonComments';
import { generateUUID } from '../utils/uuid';
import { parseSetCookieHeader, formatMatchedCookiesHeader, getProjectCookiesStorageKey } from '../utils/cookies';
import { runTestScript, runPreRequestScript, TestExecutionOutput, ScriptRuntimeOptions } from '../utils/testRunner';
import { resolveTlsPayloadForUrl } from '../utils/tlsSettings';
import { buildBackendAuthPayload } from '../utils/authPayload';
import {
  ExecuteHttpRequest,
  SaveRequestHistory,
  SaveEnvironment,
} from '../../bindings/github.com/kodahq-cloud/api/app';

interface UseRequestExecutionOptions {
  currentRequest: ApiRequestItem | null;
  activeEnvironment: Environment | null;
  activeProjectId?: string;
  currentWorkspaceId?: string;
  projectCookies: CookieItem[];
  saveCookies: (cookies: CookieItem[]) => void;
  setEnvironments: React.Dispatch<React.SetStateAction<Environment[]>>;
  setHistoryList: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void;
}

function parseDataUrl(input: string): { mimeType: string; base64: string; decodedText: string } | null {
  const match = input.match(/^data:([^;]*);base64,(.*)$/s);
  if (!match) return null;
  const mimeType = match[1] || 'application/octet-stream';
  const base64 = match[2] || '';
  let decodedText = base64;
  try {
    decodedText = atob(base64);
  } catch {
    decodedText = base64;
  }
  return { mimeType, base64, decodedText };
}

export function useRequestExecution({
  currentRequest,
  activeEnvironment,
  activeProjectId,
  currentWorkspaceId,
  projectCookies,
  saveCookies,
  setEnvironments,
  setHistoryList,
  showToast,
}: UseRequestExecutionOptions) {
  const [response, setResponse] = useState<ApiResponseState | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [testExecution, setTestExecution] = useState<TestExecutionOutput | null>(null);

  const executionIdRef = useRef<number>(0);
  const inFlightPromiseRef = useRef<any>(null);

  const projectCookiesRef = useRef<CookieItem[]>(projectCookies);
  useEffect(() => {
    projectCookiesRef.current = projectCookies;
  }, [projectCookies]);

  // Variable replacement in strings
  const substituteVariables = useCallback(
    (text: string): string => {
      if (!text) return text;
      let result = text;
      // Built-in dynamic variables
      result = result
        .replace(/\{\{\$timestamp\}\}/g, () => String(Math.floor(Date.now() / 1000)))
        .replace(/\{\{\$isoTimestamp\}\}/g, () => new Date().toISOString())
        .replace(/\{\{\$randomInt\}\}/g, () => String(Math.floor(Math.random() * 1000)))
        .replace(/\{\{\$guid\}\}|\{\{\$uuid\}\}/g, () => generateUUID());

      if (!activeEnvironment?.variables) return result;
      for (const v of activeEnvironment.variables) {
        if (v.enabled && v.key) {
          const regex = new RegExp(`{{${v.key}}}`, 'g');
          result = result.replace(regex, v.value || '');
        }
      }
      return result;
    },
    [activeEnvironment]
  );

  // Cancel execution
  const handleCancel = useCallback(() => {
    executionIdRef.current += 1;
    setIsLoading(false);
    try {
      if (inFlightPromiseRef.current && typeof inFlightPromiseRef.current.cancel === 'function') {
        inFlightPromiseRef.current.cancel();
      }
    } catch { }
    inFlightPromiseRef.current = null;
    if (typeof ExecuteHttpRequest === 'function') {
      try {
        Promise.resolve(
          ExecuteHttpRequest({
            method: '__CANCEL__',
            url: '',
            headers: {},
            body: '',
          })
        ).catch(() => { });
      } catch { }
    }
    showToast('Request cancelled', 'info');
  }, [showToast]);

  // Send HTTP Request
  const handleSend = useCallback(async () => {
    if (!currentRequest || !currentRequest.url.trim()) {
      showToast('Please specify a valid URL', 'error');
      return;
    }

    const currentExecId = ++executionIdRef.current;
    setIsLoading(true);
    setResponse(null);

    const startTime = Date.now();

    // ka.sendRequest: runs through the native HTTP client with {{variables}} resolved
    const scriptOptions: ScriptRuntimeOptions = {
      sendRequest: async (req) => {
        const headers: Record<string, string> = {};
        Object.entries(req.headers || {}).forEach(([k, v]) => {
          headers[substituteVariables(k)] = substituteVariables(v);
        });
        const url = substituteVariables(req.url).trim();
        if (!/^https?:\/\//i.test(url)) {
          throw new Error('ka.sendRequest only supports http:// and https:// URLs');
        }
        const res = await ExecuteHttpRequest({
          method: req.method,
          url,
          headers,
          body: substituteVariables(req.body || ''),
          project_id: activeProjectId,
        } as any);
        if (!res) throw new Error('No response');
        return {
          status: res.status || 0,
          statusText: res.status_text || '',
          headers: (res.headers || {}) as Record<string, string>,
          body: res.body || '',
          timeMs: res.time_ms || 0,
          sizeBytes: res.size_bytes || 0,
        };
      },
    };
    try {
      // 0. Execute Pre-Request Script if present
      let preRequestMutatedHeaders: Record<string, string> = {};
      let preRequestMutatedBody: string | undefined = undefined;
      let preRequestMutatedUrl: string | undefined = undefined;

      if (currentRequest.preRequestScript?.trim()) {
        try {
          const preOut = await runPreRequestScript(
            currentRequest.preRequestScript,
            {
              url: currentRequest.url,
              method: currentRequest.method,
              headers: {},
              body: currentRequest.bodyContent || currentRequest.body?.raw || currentRequest.body?.json || '',
            },
            activeEnvironment,
            scriptOptions
          );

          if (preOut.updatedVariables && activeEnvironment) {
            const updatedEnv: Environment = { ...activeEnvironment, variables: preOut.updatedVariables };
            if (typeof SaveEnvironment === 'function' && activeProjectId) {
              SaveEnvironment(activeProjectId, updatedEnv as any).catch(console.error);
            }
            setEnvironments((prev) => prev.map((e) => (e.id === updatedEnv.id ? updatedEnv : e)));
          }

          if (preOut.mutatedHeaders) {
            preRequestMutatedHeaders = preOut.mutatedHeaders;
          }
          if (preOut.mutatedUrl && preOut.mutatedUrl !== currentRequest.url) {
            preRequestMutatedUrl = preOut.mutatedUrl;
          }
          if (preOut.mutatedBody !== undefined) {
            preRequestMutatedBody = preOut.mutatedBody;
          }
        } catch (preErr) {
          console.warn('Pre-request script error:', preErr);
        }
      }

      // 1. Substitute Path Variables in URL (:paramName -> value)
      let resolvedUrl = (preRequestMutatedUrl || currentRequest.url).trim();
      const pathParams = currentRequest.pathParams || [];
      for (const p of pathParams) {
        if (p.enabled && p.key) {
          const pathRegex = new RegExp(`:${p.key}(?=[/?#]|$)`, 'g');
          const substitutedVal = substituteVariables(p.value);
          resolvedUrl = resolvedUrl.replace(pathRegex, encodeURIComponent(substitutedVal));
        }
      }

      // 2. Substitute Environment Variables ({{varName}} -> value)
      resolvedUrl = substituteVariables(resolvedUrl);

      // 3. Prepare Query Params
      const queryParams = (currentRequest.params || [])
        .filter((p) => p.enabled && p.key)
        .map((p) => `${encodeURIComponent(substituteVariables(p.key))}=${encodeURIComponent(substituteVariables(p.value))}`)
        .join('&');

      let finalUrl = resolvedUrl;
      if (queryParams) {
        finalUrl += (finalUrl.includes('?') ? '&' : '?') + queryParams;
      }

      // Prepare Headers
      const reqHeaders: Record<string, string> = {};
      (currentRequest.headers || [])
        .filter((h) => h.enabled && h.key)
        .forEach((h) => {
          const k = substituteVariables(h.key);
          const v = substituteVariables(h.value);
          reqHeaders[k] = v;
        });

      // Helper to check if user supplied a header (case-insensitive)
      const hasCustomHeader = (name: string) =>
        Object.keys(reqHeaders).some((k) => k.toLowerCase() === name.toLowerCase());

      // Set Default User-Agent if not explicitly specified by user
      if (!hasCustomHeader('User-Agent')) {
        reqHeaders['User-Agent'] = DEFAULT_USER_AGENT;
      }

      // Set Default Accept if not explicitly specified by user
      if (!hasCustomHeader('Accept')) {
        reqHeaders['Accept'] = '*/*';
      }

      // Prepare Auth (supporting both flat UI fields in RequestAuthTab and nested/imported fields)
      const auth = currentRequest.auth;
      const authType = auth?.type || currentRequest.authType || 'none';
      const authData = currentRequest.authData;

      if (authType === 'bearer') {
        const bearerToken = auth?.token || auth?.bearer?.token || authData?.bearerToken || '';
        if (bearerToken && !hasCustomHeader('Authorization')) {
          reqHeaders['Authorization'] = `Bearer ${substituteVariables(bearerToken)}`;
        }
      } else if (authType === 'basic') {
        const rawUser = auth?.username ?? auth?.basic?.username ?? authData?.username ?? '';
        const rawPass = auth?.password ?? auth?.basic?.password ?? authData?.password ?? '';
        if ((rawUser || rawPass) && !hasCustomHeader('Authorization')) {
          const creds = btoa(`${substituteVariables(rawUser)}:${substituteVariables(rawPass)}`);
          reqHeaders['Authorization'] = `Basic ${creds}`;
        }
      } else if (authType === 'apikey') {
        const rawKey =
          typeof auth?.apiKey === 'string'
            ? auth.apiKey
            : auth?.apiKey?.key || authData?.apiKeyName || '';
        const rawVal =
          auth?.apiValue ??
          (typeof auth?.apiKey === 'object' ? auth?.apiKey?.value : undefined) ??
          authData?.apiKeyValue ??
          '';
        const addTo =
          auth?.addTo ||
          (typeof auth?.apiKey === 'object' ? auth?.apiKey?.addTo : undefined) ||
          authData?.apiKeyAddTo ||
          'header';

        if (rawKey && rawVal) {
          const apiKeyName = substituteVariables(rawKey);
          const apiKeyValue = substituteVariables(rawVal);
          if (addTo === 'query') {
            finalUrl += (finalUrl.includes('?') ? '&' : '?') + `${encodeURIComponent(apiKeyName)}=${encodeURIComponent(apiKeyValue)}`;
          } else if (!hasCustomHeader(apiKeyName)) {
            reqHeaders[apiKeyName] = apiKeyValue;
          }
        }
      } else if (authType === 'oauth2') {
        const token = auth?.oauth2?.accessToken || auth?.token || '';
        const prefix = auth?.oauth2?.headerPrefix || auth?.headerPrefix || 'Bearer';
        if (token && !hasCustomHeader('Authorization')) {
          reqHeaders['Authorization'] = `${prefix} ${substituteVariables(token)}`.trim();
        }
      }

      // Attach matched cookies from Cookie Jar if not already explicitly specified in user headers
      if (!hasCustomHeader('Cookie')) {
        const cookiesList = (projectCookiesRef.current && projectCookiesRef.current.length > 0)
          ? projectCookiesRef.current
          : (projectCookies && projectCookies.length > 0)
            ? projectCookies
            : (() => {
              try {
                const primaryKey = getProjectCookiesStorageKey(activeProjectId);
                const defaultKey = getProjectCookiesStorageKey('default');
                const raw = localStorage.getItem(primaryKey) || localStorage.getItem(defaultKey);
                return raw ? JSON.parse(raw) : [];
              } catch {
                return [];
              }
            })();

        const cookieHeaderVal = formatMatchedCookiesHeader(finalUrl, cookiesList);
        if (cookieHeaderVal) {
          reqHeaders['Cookie'] = cookieHeaderVal;
        }
      }

      // Prepare Body
      let reqBody = '';
      let isBase64Body = false;
      const isGraphqlProtocol = currentRequest.protocol === 'graphql' || (currentRequest as any).type === 'graphql';
      const bodyType = currentRequest.body?.type || currentRequest.bodyType || (isGraphqlProtocol ? 'graphql' : 'none');

      if (bodyType === 'json') {
        const rawJson = currentRequest.body?.json || currentRequest.body?.raw || currentRequest.bodyContent || '';
        reqBody = stripJsonComments(substituteVariables(rawJson));
        if (!hasCustomHeader('Content-Type')) {
          reqHeaders['Content-Type'] = 'application/json';
        }
      } else if (bodyType === 'form-data') {
        const formDataItems = currentRequest.body?.formData || [];
        const boundary = `----WebKitFormBoundary${generateUUID().replace(/-/g, '')}`;
        if (!hasCustomHeader('Content-Type')) {
          reqHeaders['Content-Type'] = `multipart/form-data; boundary=${boundary}`;
        }
        let formBody = '';
        for (const item of formDataItems) {
          if (item.enabled && item.key) {
            const fieldName = substituteVariables(item.key);
            if (item.type === 'file' || item.fileName || item.fileData) {
              const fileName = substituteVariables(item.fileName || item.value || 'file');
              const parsedDataUrl = item.fileData ? parseDataUrl(item.fileData) : null;
              const fileMime = parsedDataUrl?.mimeType || 'application/octet-stream';
              const filePayload = parsedDataUrl
                ? parsedDataUrl.decodedText
                : item.fileData || substituteVariables(item.value || '');

              formBody += `--${boundary}\r\n`;
              formBody += `Content-Disposition: form-data; name="${fieldName}"; filename="${fileName}"\r\n`;
              formBody += `Content-Type: ${fileMime}\r\n\r\n`;
              formBody += `${filePayload}\r\n`;
            } else {
              formBody += `--${boundary}\r\n`;
              formBody += `Content-Disposition: form-data; name="${fieldName}"\r\n\r\n`;
              formBody += `${substituteVariables(item.value || '')}\r\n`;
            }
          }
        }
        if (formBody) {
          formBody += `--${boundary}--\r\n`;
        }
        reqBody = formBody;
      } else if (bodyType === 'x-www-form-urlencoded') {
        const urlEncodedItems = currentRequest.body?.urlEncoded || currentRequest.body?.urlencoded || [];
        if (!hasCustomHeader('Content-Type')) {
          reqHeaders['Content-Type'] = 'application/x-www-form-urlencoded';
        }
        reqBody = urlEncodedItems
          .filter((u: any) => u.enabled && u.key)
          .map((u: any) => `${encodeURIComponent(substituteVariables(u.key))}=${encodeURIComponent(substituteVariables(u.value || ''))}`)
          .join('&');
      } else if (bodyType === 'raw') {
        const rawType = currentRequest.body?.rawType || 'json';
        const rawContent = substituteVariables(currentRequest.body?.raw || currentRequest.bodyContent || '');
        reqBody = rawType === 'json' ? stripJsonComments(rawContent) : rawContent;
        if (!hasCustomHeader('Content-Type')) {
          let ct = 'application/json';
          if (rawType === 'xml') ct = 'application/xml';
          else if (rawType === 'html') ct = 'text/html';
          else if (rawType === 'javascript') ct = 'application/javascript';
          else if (rawType === 'text') ct = 'text/plain';
          reqHeaders['Content-Type'] = ct;
        }
      } else if (bodyType === 'graphql') {
        const rawQuery =
          currentRequest.body?.graphql?.query ??
          currentRequest.body?.graphqlQuery ??
          currentRequest.bodyContent ??
          '';
        const rawVars =
          currentRequest.body?.graphql?.variables ??
          currentRequest.body?.graphqlVariables ??
          '';
        const query = substituteVariables(rawQuery);
        let variables: any = {};
        try {
          if (rawVars && rawVars.trim()) {
            variables = JSON.parse(stripJsonComments(substituteVariables(rawVars)));
          }
        } catch { }
        const opName = currentRequest.body?.graphql?.operationName;
        const gqlPayload: any = { query, variables };
        if (opName) gqlPayload.operationName = opName;
        reqBody = JSON.stringify(gqlPayload);
        if (!hasCustomHeader('Content-Type')) {
          reqHeaders['Content-Type'] = 'application/json';
        }
      } else if (bodyType === 'binary') {
        const rawBinary =
          currentRequest.body?.binary?.fileData ||
          currentRequest.bodyContent ||
          currentRequest.body?.binary?.fileName ||
          '';
        const parsedDataUrl = rawBinary ? parseDataUrl(rawBinary) : null;
        if (parsedDataUrl) {
          reqBody = parsedDataUrl.base64;
          isBase64Body = true;
          if (!hasCustomHeader('Content-Type')) {
            reqHeaders['Content-Type'] = parsedDataUrl.mimeType || 'application/octet-stream';
          }
        } else {
          reqBody = rawBinary;
          if (!hasCustomHeader('Content-Type')) {
            reqHeaders['Content-Type'] = 'application/octet-stream';
          }
        }
      }

      if (preRequestMutatedBody !== undefined) {
        reqBody = preRequestMutatedBody;
      }

      // Merge headers explicitly set or mutated from Pre-request script
      Object.entries(preRequestMutatedHeaders).forEach(([k, v]) => {
        reqHeaders[k] = substituteVariables(v);
      });

      const rawMethod = (currentRequest.method || 'GET').toUpperCase();
      const effectiveMethod = rawMethod === 'GRAPHQL' ? 'POST' : currentRequest.method;

      // Execute via Wails ExecuteHttpRequest
      const tlsFields = resolveTlsPayloadForUrl(finalUrl);
      const backendAuth = buildBackendAuthPayload(auth, substituteVariables);
      const callPayload: any = {
        method: effectiveMethod,
        url: finalUrl,
        headers: reqHeaders,
        body: reqBody,
        project_id: activeProjectId,
        ...tlsFields,
        ...(backendAuth ? { auth: backendAuth } : {}),
      };
      if (isBase64Body) {
        callPayload.is_base64_body = true;
      }

      const promise = ExecuteHttpRequest(callPayload);
      inFlightPromiseRef.current = promise;
      const res = await promise;

      // Ignore result if cancelled or superseded by a newer request
      if (executionIdRef.current !== currentExecId) {
        return;
      }

      const elapsed = Date.now() - startTime;

      if (res) {
        let isJson = false;
        if (res.body) {
          try {
            JSON.parse(res.body);
            isJson = true;
          } catch {
            isJson = false;
          }
        }

        const parsedResp: ApiResponseState = {
          status: res.status || 200,
          statusText: res.status_text || 'OK',
          timeMs: res.time_ms || elapsed,
          sizeBytes: res.size_bytes || (res.body ? new Blob([res.body]).size : 0),
          headers: (res.headers || {}) as Record<string, string>,
          cookies: (res.cookies || {}) as Record<string, string>,
          body: res.body || '',
          isJson,
        };
        setResponse(parsedResp);

        // Execute post-response test scripts if present
        if (currentRequest.testScript?.trim()) {
          try {
            const testOutput = await runTestScript(
              currentRequest.testScript,
              {
                status: parsedResp.status,
                statusText: parsedResp.statusText,
                body: parsedResp.body,
                headers: parsedResp.headers,
                timeMs: parsedResp.timeMs,
                sizeBytes: parsedResp.sizeBytes,
              },
              activeEnvironment,
              scriptOptions
            );
            setTestExecution(testOutput);

            // If test script updated environment variables via pm.environment.set(...)
            if (testOutput.updatedVariables && activeEnvironment) {
              const updatedEnv: Environment = { ...activeEnvironment, variables: testOutput.updatedVariables };
              if (typeof SaveEnvironment === 'function' && activeProjectId) {
                SaveEnvironment(activeProjectId, updatedEnv as any).catch(console.error);
              }
              setEnvironments((prev) => prev.map((e) => (e.id === updatedEnv.id ? updatedEnv : e)));
            }
          } catch (testErr) {
            console.warn('Test script execution failed:', testErr);
          }
        } else {
          setTestExecution(null);
        }

        // Save history entry with full request and response snapshot
        const requestSnapshot = {
          id: currentRequest.id,
          name: currentRequest.name || 'Request',
          protocol: currentRequest.protocol || (currentRequest as any).type || 'rest',
          method: effectiveMethod,
          url: currentRequest.url,
          resolvedUrl: finalUrl,
          params: currentRequest.params,
          pathParams: currentRequest.pathParams,
          headers: currentRequest.headers,
          auth: currentRequest.auth,
          authType: currentRequest.authType || currentRequest.auth?.type,
          authData: currentRequest.authData || currentRequest.auth,
          body: currentRequest.body,
          bodyType: currentRequest.bodyType || currentRequest.body?.type,
          bodyContent:
            currentRequest.bodyContent ||
            currentRequest.body?.json ||
            currentRequest.body?.raw ||
            currentRequest.body?.graphql?.query ||
            currentRequest.body?.graphqlQuery,
          testScript: currentRequest.testScript,
        };

        const responseSnapshot = {
          status: res.status || 200,
          status_text: res.status_text || 'OK',
          time_ms: res.time_ms || elapsed,
          size_bytes: res.size_bytes || (res.body ? new Blob([res.body]).size : 0),
          headers: (res.headers || {}) as Record<string, string>,
          cookies: (res.cookies || {}) as Record<string, string>,
          body: res.body || '',
        };

        const historyPayload = {
          id: generateUUID(),
          project_id: activeProjectId,
          workspace_id: currentWorkspaceId || '',
          request_id: currentRequest.id,
          name: currentRequest.name || 'Request',
          method: effectiveMethod,
          url: finalUrl,
          status: res.status || 200,
          status_text: res.status_text || 'OK',
          time_ms: res.time_ms || elapsed,
          size_bytes: res.size_bytes || (res.body ? new Blob([res.body]).size : 0),
          request_data: JSON.stringify(requestSnapshot),
          response_data: JSON.stringify(responseSnapshot),
        };

        if (typeof SaveRequestHistory === 'function' && activeProjectId) {
          SaveRequestHistory(activeProjectId, historyPayload as any).catch(console.error);
        }

        // Add to local history list
        setHistoryList((prev) => [
          {
            id: historyPayload.id,
            projectId: historyPayload.project_id,
            workspaceId: historyPayload.workspace_id,
            requestId: historyPayload.request_id,
            name: historyPayload.name,
            method: historyPayload.method as any,
            url: historyPayload.url,
            status: historyPayload.status,
            statusText: historyPayload.status_text,
            timeMs: historyPayload.time_ms,
            sizeBytes: historyPayload.size_bytes,
            requestData: historyPayload.request_data,
            responseData: historyPayload.response_data,
            timestamp: new Date().toLocaleTimeString(),
          },
          ...prev.slice(0, 49),
        ]);

        // Capture Set-Cookie headers and persist to Cookie Jar
        const setCookieHeaders: string[] = [];
        if (res.headers) {
          Object.entries(res.headers).forEach(([k, v]) => {
            if (k.toLowerCase() === 'set-cookie') {
              if (Array.isArray(v)) setCookieHeaders.push(...v);
              else if (typeof v === 'string') setCookieHeaders.push(v);
            }
          });
        }

        const parsedCookiesFromHeader: CookieItem[] = [];
        for (const rawCookie of setCookieHeaders) {
          const parsed = parseSetCookieHeader(rawCookie, finalUrl);
          if (Array.isArray(parsed) && parsed.length > 0) {
            parsedCookiesFromHeader.push(...parsed);
          }
        }

        const fallbackCookies: CookieItem[] = [];
        if (parsedCookiesFromHeader.length === 0 && res.cookies && Object.keys(res.cookies).length > 0) {
          let targetDomain = '';
          try {
            targetDomain = new URL(finalUrl).hostname;
          } catch { }
          Object.entries(res.cookies).forEach(([cookieName, cookieVal]) => {
            fallbackCookies.push({
              id: generateUUID(),
              name: cookieName,
              value: String(cookieVal),
              domain: targetDomain,
              path: '/',
              httpOnly: false,
              secure: finalUrl.startsWith('https://'),
            });
          });
        }

        const allNewCookies = [...parsedCookiesFromHeader, ...fallbackCookies];
        if (allNewCookies.length > 0) {
          const currentList = (projectCookiesRef.current && projectCookiesRef.current.length > 0)
            ? projectCookiesRef.current
            : projectCookies;
          const merged = [...currentList];
          for (const nc of allNewCookies) {
            const idx = merged.findIndex(
              (c) => c.name === nc.name && c.domain === nc.domain && c.path === nc.path
            );
            if (idx !== -1) merged[idx] = nc;
            else merged.push(nc);
          }
          saveCookies(merged);
        }
      }
    } catch (err: any) {
      if (executionIdRef.current !== currentExecId) {
        return;
      }
      console.error('Request failed:', err);
      const elapsed = Date.now() - startTime;
      const errMsg = err?.message || 'Could not send request. Please check the URL and your network connection.';
      setResponse({
        status: 0,
        statusText: 'Error',
        timeMs: elapsed,
        sizeBytes: 0,
        headers: {},
        cookies: {},
        body: errMsg,
        isJson: false,
      });

      const rawMethod = (currentRequest.method || 'GET').toUpperCase();
      const effectiveMethod = rawMethod === 'GRAPHQL' ? 'POST' : currentRequest.method;

      // Save failed request to history as well
      const failedReqSnapshot = {
        id: currentRequest.id,
        name: currentRequest.name || 'Request',
        protocol: currentRequest.protocol || (currentRequest as any).type || 'rest',
        method: effectiveMethod,
        url: currentRequest.url,
        params: currentRequest.params,
        pathParams: currentRequest.pathParams,
        headers: currentRequest.headers,
        auth: currentRequest.auth,
        authType: currentRequest.authType || currentRequest.auth?.type,
        authData: currentRequest.authData || currentRequest.auth,
        body: currentRequest.body,
        bodyType: currentRequest.bodyType || currentRequest.body?.type,
        bodyContent:
          currentRequest.bodyContent ||
          currentRequest.body?.json ||
          currentRequest.body?.raw ||
          currentRequest.body?.graphql?.query ||
          currentRequest.body?.graphqlQuery,
        testScript: currentRequest.testScript,
      };

      const failedResponseSnapshot = {
        status: 0,
        status_text: 'Error',
        time_ms: elapsed,
        size_bytes: 0,
        headers: {},
        cookies: {},
        body: errMsg,
      };

      const failedHistoryPayload = {
        id: generateUUID(),
        project_id: activeProjectId,
        workspace_id: currentWorkspaceId || '',
        request_id: currentRequest.id,
        name: currentRequest.name || 'Request',
        method: effectiveMethod,
        url: currentRequest.url,
        status: 0,
        status_text: 'Error',
        time_ms: elapsed,
        size_bytes: 0,
        request_data: JSON.stringify(failedReqSnapshot),
        response_data: JSON.stringify(failedResponseSnapshot),
      };

      if (typeof SaveRequestHistory === 'function' && activeProjectId) {
        SaveRequestHistory(activeProjectId, failedHistoryPayload as any).catch(console.error);
      }

      setHistoryList((prev) => [
        {
          id: failedHistoryPayload.id,
          projectId: failedHistoryPayload.project_id,
          workspaceId: failedHistoryPayload.workspace_id,
          requestId: failedHistoryPayload.request_id,
          name: failedHistoryPayload.name,
          method: failedHistoryPayload.method as any,
          url: failedHistoryPayload.url,
          status: failedHistoryPayload.status,
          statusText: failedHistoryPayload.status_text,
          timeMs: failedHistoryPayload.time_ms,
          sizeBytes: failedHistoryPayload.size_bytes,
          requestData: failedHistoryPayload.request_data,
          responseData: failedHistoryPayload.response_data,
          timestamp: new Date().toLocaleTimeString(),
        },
        ...prev.slice(0, 49),
      ]);
    } finally {
      if (executionIdRef.current === currentExecId) {
        inFlightPromiseRef.current = null;
        setIsLoading(false);
      }
    }
  }, [
    currentRequest,
    activeEnvironment,
    activeProjectId,
    currentWorkspaceId,
    projectCookies,
    saveCookies,
    setEnvironments,
    setHistoryList,
    showToast,
    substituteVariables,
  ]);

  return {
    response,
    setResponse,
    isLoading,
    setIsLoading,
    testExecution,
    setTestExecution,
    substituteVariables,
    handleSend,
    handleCancel,
    projectCookiesRef,
  };
}
