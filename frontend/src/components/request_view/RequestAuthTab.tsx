import React, { useState } from 'react';
import { AuthConfig, AuthType, Environment, OAuth2Config, OAuth2GrantType, VariableHoverState } from '../../types/request';
import { VariableHighlightInput } from './VariableHighlightInput';
import { useI18n } from '../../utils/i18n';
import { ExecuteHttpRequest, RunOAuth2Flow, CancelOAuth2Flow } from '../../../bindings/github.com/kodahq-cloud/api/app';
import { resolveTlsPayloadForUrl } from '../../utils/tlsSettings';
import { safeWindowOpen } from '../../utils/safeOpenUrl';

interface RequestAuthTabProps {
  auth: AuthConfig;
  activeEnvironment: Environment | null;
  onChange: (auth: AuthConfig) => void;
  onHoverVar: (hover: VariableHoverState | null) => void;
}

const AUTH_TYPES: { type: AuthType; label: string; description: string }[] = [
  { type: 'none', label: 'No Auth', description: 'This request does not use any authorization.' },
  { type: 'bearer', label: 'Bearer Token', description: 'Send a Bearer token with the Authorization header.' },
  { type: 'basic', label: 'Basic Auth', description: 'Send base64-encoded username and password in the Authorization header.' },
  { type: 'apikey', label: 'API Key', description: 'Send a custom key/value in the request Headers or Query Params.' },
  { type: 'oauth2', label: 'OAuth 2.0', description: 'Authenticate using OAuth 2.0 Token flows.' },
  { type: 'awsv4', label: 'AWS Signature', description: 'Sign requests with AWS Signature Version 4 (HMAC-SHA256).' },
  { type: 'digest', label: 'Digest Auth', description: 'HTTP Digest challenge-response authentication (MD5 / SHA-256).' },
  { type: 'ntlm', label: 'NTLM', description: 'Windows NTLMv2 challenge-response authentication.' },
  { type: 'hawk', label: 'Hawk Auth', description: 'Hawk HTTP MAC authentication scheme.' },
  { type: 'oauth1', label: 'OAuth 1.0', description: 'Sign requests using OAuth 1.0a consumer & token secrets.' },
];

const GRANT_TYPES: { type: OAuth2GrantType; label: string; desc: string }[] = [
  { type: 'client_credentials', label: 'Client Credentials', desc: 'Server-to-server token exchange' },
  { type: 'password', label: 'Password Credentials', desc: 'Direct username & password token exchange' },
  { type: 'authorization_code', label: 'Authorization Code (PKCE)', desc: 'User authorization code with PKCE protection' },
  { type: 'implicit', label: 'Implicit', desc: 'Direct token response via redirection' },
];

// Helper to substitute env variables
function resolveEnv(str?: string, env?: Environment | null): string {
  if (!str || !env || !env.variables) return str || '';
  let res = str;
  for (const v of env.variables) {
    if (v.enabled && v.key) {
      res = res.replace(new RegExp(`{{${v.key}}}`, 'g'), v.value || '');
    }
  }
  return res;
}

export const RequestAuthTab: React.FC<RequestAuthTabProps> = ({
  auth,
  activeEnvironment,
  onChange,
  onHoverVar,
}) => {
  const { t } = useI18n();
  const currentType = auth.type || 'none';

  // OAuth2 local state
  const oauth2: OAuth2Config = auth.oauth2 || {
    grantType: 'client_credentials',
    headerPrefix: 'Bearer',
    accessToken: auth.token || '',
  };

  const [isFetchingToken, setIsFetchingToken] = useState(false);
  const [tokenStatus, setTokenStatus] = useState<{ type: 'success' | 'error'; message: string; details?: string } | null>(null);

  const handleTypeChange = (type: AuthType) => {
    onChange({ ...auth, type });
  };

  const handleFieldChange = (field: string, val: any) => {
    const nextAuth: AuthConfig = {
      ...auth,
      [field]: val,
    };

    if (field === 'token') {
      nextAuth.bearer = { ...(auth.bearer || { token: '' }), token: val };
    } else if (field === 'username' || field === 'password') {
      const currentUsername = field === 'username' ? val : (auth.username ?? auth.basic?.username ?? '');
      const currentPassword = field === 'password' ? val : (auth.password ?? auth.basic?.password ?? '');
      nextAuth.username = currentUsername;
      nextAuth.password = currentPassword;
      nextAuth.basic = { username: currentUsername, password: currentPassword };
    } else if (field === 'apiKey' || field === 'apiValue' || field === 'addTo') {
      const existingKey = typeof auth.apiKey === 'string' ? auth.apiKey : (auth.apiKey?.key || '');
      const existingVal = auth.apiValue ?? (typeof auth.apiKey === 'object' ? auth.apiKey?.value : '') ?? '';
      const existingAddTo = auth.addTo ?? (typeof auth.apiKey === 'object' ? auth.apiKey?.addTo : undefined) ?? 'header';

      nextAuth.apiKey = field === 'apiKey' ? val : existingKey;
      nextAuth.apiValue = field === 'apiValue' ? val : existingVal;
      nextAuth.addTo = field === 'addTo' ? val : existingAddTo;
    }

    onChange(nextAuth);
  };

  const handleOAuth2Change = (field: keyof OAuth2Config, val: any) => {
    const updatedOAuth2 = {
      ...oauth2,
      [field]: val,
    };
    onChange({
      ...auth,
      token: field === 'accessToken' ? val : auth.token,
      oauth2: updatedOAuth2,
    });
  };

  // Generate PKCE code verifier & challenge
  const generatePKCE = async () => {
    const array = new Uint8Array(32);
    crypto.getRandomValues(array);
    const verifier = Array.from(array, (dec) => ('0' + dec.toString(16)).substr(-2)).join('');
    
    // S256 Challenge
    const encoder = new TextEncoder();
    const data = encoder.encode(verifier);
    const hash = await crypto.subtle.digest('SHA-256', data);
    const challenge = btoa(String.fromCharCode(...new Uint8Array(hash)))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    return { verifier, challenge };
  };

  // Fetch OAuth 2.0 Access Token
  const handleFetchOAuthToken = async () => {
    setTokenStatus(null);
    const tokenUrl = resolveEnv(oauth2.tokenUrl, activeEnvironment).trim();
    const clientId = resolveEnv(oauth2.clientId, activeEnvironment).trim();
    const clientSecret = resolveEnv(oauth2.clientSecret, activeEnvironment).trim();
    const scope = resolveEnv(oauth2.scope, activeEnvironment).trim();
    const username = resolveEnv(oauth2.username, activeEnvironment).trim();
    const password = resolveEnv(oauth2.password, activeEnvironment).trim();

    if (!tokenUrl && oauth2.grantType !== 'implicit') {
      setTokenStatus({
        type: 'error',
        message: 'Token URL is required to fetch an access token.',
      });
      return;
    }

    if (oauth2.grantType === 'authorization_code' || oauth2.grantType === 'implicit') {
      const authUrl = resolveEnv(oauth2.authUrl, activeEnvironment).trim();
      if (!authUrl) {
        setTokenStatus({
          type: 'error',
          message: 'Auth URL is required for browser authorization.',
        });
        return;
      }

      if (typeof RunOAuth2Flow === 'function') {
        setIsFetchingToken(true);
        setTokenStatus({
          type: 'success',
          message: 'Waiting for browser authorization callback on localhost...',
        });
        try {
          const res = await RunOAuth2Flow({
            grant_type: oauth2.grantType,
            auth_url: authUrl,
            token_url: tokenUrl,
            client_id: clientId,
            client_secret: clientSecret,
            scope,
          });
          if (res?.access_token) {
            const tokenType = res.token_type || 'Bearer';
            onChange({
              ...auth,
              token: res.access_token,
              oauth2: {
                ...oauth2,
                accessToken: res.access_token,
                headerPrefix: tokenType,
              },
            });
            setTokenStatus({
              type: 'success',
              message: `Access token captured automatically (${tokenType}).`,
            });
          }
        } catch (err: any) {
          setTokenStatus({
            type: 'error',
            message: err?.message || 'OAuth 2.0 browser flow failed',
          });
        } finally {
          setIsFetchingToken(false);
        }
        return;
      }

      try {
        const pkce = await generatePKCE();
        const fullAuthUrl = `${authUrl}?response_type=${oauth2.grantType === 'implicit' ? 'token' : 'code'}&client_id=${encodeURIComponent(clientId)}&scope=${encodeURIComponent(scope)}&code_challenge=${encodeURIComponent(pkce.challenge)}&code_challenge_method=S256`;
        if (!safeWindowOpen(fullAuthUrl)) {
          throw new Error('Authorization URL must use http:// or https://');
        }
        setTokenStatus({
          type: 'success',
          message: 'Opened Authorization URL in browser. Copy the authorization code or token and paste it into the Access Token field.',
        });
      } catch (err: any) {
        setTokenStatus({
          type: 'error',
          message: err?.message || 'Failed to initiate authorization flow',
        });
      }
      return;
    }

    setIsFetchingToken(true);

    try {
      const bodyParams = new URLSearchParams();
      bodyParams.append('grant_type', oauth2.grantType);

      if (clientId) bodyParams.append('client_id', clientId);
      if (clientSecret) bodyParams.append('client_secret', clientSecret);
      if (scope) bodyParams.append('scope', scope);

      if (oauth2.grantType === 'password') {
        if (username) bodyParams.append('username', username);
        if (password) bodyParams.append('password', password);
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Accept': 'application/json',
      };

      // If client_id and secret present without body support, also attach basic auth header
      if (clientId && clientSecret) {
        headers['Authorization'] = `Basic ${btoa(`${clientId}:${clientSecret}`)}`;
      }

      let resBody = '';
      let status = 0;

      if (typeof ExecuteHttpRequest === 'function') {
        const backendRes = await ExecuteHttpRequest({
          method: 'POST',
          url: tokenUrl,
          headers,
          body: bodyParams.toString(),
          ...resolveTlsPayloadForUrl(tokenUrl),
        });
        status = backendRes?.status || 0;
        resBody = backendRes?.body || '';
      } else {
        const fetchRes = await fetch(tokenUrl, {
          method: 'POST',
          headers,
          body: bodyParams.toString(),
        });
        status = fetchRes.status;
        resBody = await fetchRes.text();
      }

      if (status >= 200 && status < 300) {
        let parsed: any = {};
        try {
          parsed = JSON.parse(resBody);
        } catch {
          parsed = { access_token: resBody };
        }

        const token = parsed.access_token || parsed.token || parsed.id_token || '';
        const tokenType = parsed.token_type || 'Bearer';
        const expiresIn = parsed.expires_in ? `${parsed.expires_in} seconds` : '';

        if (!token) {
          throw new Error('Response received but no access_token found in payload');
        }

        handleOAuth2Change('accessToken', token);
        handleOAuth2Change('headerPrefix', tokenType);
        handleFieldChange('token', token);

        setTokenStatus({
          type: 'success',
          message: 'Access Token acquired successfully!',
          details: `Type: ${tokenType} ${expiresIn ? `| Expires: ${expiresIn}` : ''}`,
        });
      } else {
        let errDesc = resBody;
        try {
          const parsed = JSON.parse(resBody);
          errDesc = parsed.error_description || parsed.error || resBody;
        } catch {}
        setTokenStatus({
          type: 'error',
          message: `Token exchange failed (HTTP ${status})`,
          details: errDesc,
        });
      }
    } catch (err: any) {
      setTokenStatus({
        type: 'error',
        message: err?.message || 'Failed to exchange OAuth 2.0 token',
      });
    } finally {
      setIsFetchingToken(false);
    }
  };

  return (
    <div className="p-2.5 grid grid-cols-1 md:grid-cols-4 gap-3">
      {/* Left Column: Auth Type Selector */}
      <div className="md:col-span-1 space-y-1 border-r border-outline-variant/60 pr-2.5">
        <label className="block font-label-xs text-[10px] font-semibold text-on-surface-variant uppercase tracking-wider mb-1.5">
          {t('request.authType', 'Auth Type:')}
        </label>
        {AUTH_TYPES.map((at) => (
          <button
            key={at.type}
            type="button"
            onClick={() => handleTypeChange(at.type)}
            className={`w-full text-left px-2 py-1 rounded-lg text-[11px] font-medium transition-colors flex items-center justify-between cursor-pointer ${
              currentType === at.type
                ? 'bg-primary/10 text-primary border border-primary/25 font-semibold'
                : 'text-on-surface hover:bg-surface-container-high border border-transparent'
            }`}
          >
            <span>{at.label}</span>
            {currentType === at.type && (
              <span className="material-symbols-outlined text-[13px]">check</span>
            )}
          </button>
        ))}
      </div>

      {/* Right Column: Auth Config Fields */}
      <div className="md:col-span-3 space-y-2.5">
        {currentType === 'none' && (
          <div className="p-4 text-center text-on-surface-variant/70 border border-dashed border-outline-variant rounded-lg bg-surface-container-low">
            <span className="material-symbols-outlined text-[20px] mb-0.5">lock_open</span>
            <p className="text-[11px] font-medium text-on-surface">{t('request.noAuth', 'No Authorization')}</p>
            <p className="text-[10px] text-on-surface-variant mt-0.5">
              This request does not include any authorization headers or credentials.
            </p>
          </div>
        )}

        {currentType === 'bearer' && (
          <div className="space-y-2 bg-surface-container-low p-2.5 rounded-lg border border-outline-variant/60">
            <div>
              <label className="block font-label-xs text-[10px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                {t('request.token', 'Token')}
              </label>
              <VariableHighlightInput
                value={auth.token ?? auth.bearer?.token ?? ''}
                onChange={(v) => handleFieldChange('token', v)}
                activeEnvironment={activeEnvironment}
                onHoverVar={onHoverVar}
                placeholder="Bearer token or {{access_token}}"
                className="py-1 px-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[11px]"
              />
            </div>
            <p className="text-[10px] text-on-surface-variant">
              The token will be automatically prefixed with &quot;Bearer &quot; and sent in the <code className="font-mono text-primary text-[10px]">Authorization</code> header.
            </p>
          </div>
        )}

        {currentType === 'basic' && (
          <div className="space-y-2 bg-surface-container-low p-2.5 rounded-lg border border-outline-variant/60">
            <div>
              <label className="block font-label-xs text-[10px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                {t('request.username', 'Username')}
              </label>
              <VariableHighlightInput
                value={auth.username ?? auth.basic?.username ?? ''}
                onChange={(v) => handleFieldChange('username', v)}
                activeEnvironment={activeEnvironment}
                onHoverVar={onHoverVar}
                placeholder="Username or {{username}}"
                className="py-1 px-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[11px]"
              />
            </div>
            <div>
              <label className="block font-label-xs text-[10px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                {t('request.password', 'Password')}
              </label>
              <VariableHighlightInput
                value={auth.password ?? auth.basic?.password ?? ''}
                onChange={(v) => handleFieldChange('password', v)}
                activeEnvironment={activeEnvironment}
                onHoverVar={onHoverVar}
                placeholder="Password or {{password}}"
                className="py-1 px-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[11px]"
              />
            </div>
            <p className="text-[10px] text-on-surface-variant">
              Username and password will be base64-encoded and sent as <code className="font-mono text-primary text-[10px]">Basic &lt;credentials&gt;</code>.
            </p>
          </div>
        )}

        {currentType === 'apikey' && (
          <div className="space-y-2 bg-surface-container-low p-2.5 rounded-lg border border-outline-variant/60">
            <div>
              <label className="block font-label-xs text-[10px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                {t('request.key', 'Key Name')}
              </label>
              <VariableHighlightInput
                value={typeof auth.apiKey === 'string' ? auth.apiKey : (auth.apiKey?.key || '')}
                onChange={(v) => handleFieldChange('apiKey', v)}
                activeEnvironment={activeEnvironment}
                onHoverVar={onHoverVar}
                placeholder="X-API-Key or api_key"
                className="py-1 px-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[11px]"
              />
            </div>
            <div>
              <label className="block font-label-xs text-[10px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                {t('request.value', 'Key Value')}
              </label>
              <VariableHighlightInput
                value={auth.apiValue ?? (typeof auth.apiKey === 'object' ? auth.apiKey?.value : '') ?? ''}
                onChange={(v) => handleFieldChange('apiValue', v)}
                activeEnvironment={activeEnvironment}
                onHoverVar={onHoverVar}
                placeholder="Secret key or {{api_key}}"
                className="py-1 px-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[11px]"
              />
            </div>
            <div>
              <label className="block font-label-xs text-[10px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                {t('request.addTo', 'Add To')}
              </label>
              <div className="relative">
                <select
                  value={auth.addTo ?? (typeof auth.apiKey === 'object' ? auth.apiKey?.addTo : undefined) ?? 'header'}
                  onChange={(e) => handleFieldChange('addTo', e.target.value)}
                  className="w-full pl-2 pr-6 py-1 bg-surface-container-lowest border border-outline-variant rounded-md text-[11px] text-on-surface focus:outline-none focus:border-primary appearance-none cursor-pointer"
                >
                  <option value="header" className="bg-surface-container-lowest text-on-surface">{t('request.header', 'Header')}</option>
                  <option value="query" className="bg-surface-container-lowest text-on-surface">{t('request.queryParam', 'Query Params')}</option>
                </select>
                <span className="material-symbols-outlined text-[14px] text-on-surface-variant pointer-events-none absolute right-1 top-1/2 -translate-y-1/2">
                  expand_more
                </span>
              </div>
            </div>
          </div>
        )}

        {currentType === 'oauth2' && (
          <div className="space-y-2.5 bg-surface-container-low p-2.5 rounded-lg border border-outline-variant/60 text-[11px]">
            {/* Grant Type Selector */}
            <div>
              <label className="block font-label-xs text-[10px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                Grant Type
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {GRANT_TYPES.map((gt) => (
                  <button
                    key={gt.type}
                    type="button"
                    onClick={() => handleOAuth2Change('grantType', gt.type)}
                    className={`p-1.5 rounded-lg border text-left flex flex-col gap-0.5 transition-all cursor-pointer ${
                      oauth2.grantType === gt.type
                        ? 'border-primary bg-primary/10 text-primary font-bold shadow-xs'
                        : 'border-outline-variant bg-surface-container-lowest text-on-surface hover:border-outline'
                    }`}
                  >
                    <span className="text-[11px]">{gt.label}</span>
                    <span className="text-[9px] text-on-surface-variant font-normal">{gt.desc}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Grant-specific Inputs */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {(oauth2.grantType === 'authorization_code' || oauth2.grantType === 'implicit') && (
                <div className="md:col-span-2">
                  <label className="block font-semibold text-on-surface mb-0.5 text-[10px]">Auth URL</label>
                  <VariableHighlightInput
                    value={oauth2.authUrl || ''}
                    onChange={(v) => handleOAuth2Change('authUrl', v)}
                    activeEnvironment={activeEnvironment}
                    onHoverVar={onHoverVar}
                    placeholder="https://oauth.example.com/authorize"
                    className="py-1 px-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[11px]"
                  />
                </div>
              )}

              {oauth2.grantType !== 'implicit' && (
                <div className="md:col-span-2">
                  <label className="block font-semibold text-on-surface mb-0.5 text-[10px]">Token URL</label>
                  <VariableHighlightInput
                    value={oauth2.tokenUrl || ''}
                    onChange={(v) => handleOAuth2Change('tokenUrl', v)}
                    activeEnvironment={activeEnvironment}
                    onHoverVar={onHoverVar}
                    placeholder="https://oauth.example.com/token or {{token_url}}"
                    className="py-1 px-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[11px]"
                  />
                </div>
              )}

              <div>
                <label className="block font-semibold text-on-surface mb-0.5 text-[10px]">Client ID</label>
                <VariableHighlightInput
                  value={oauth2.clientId || ''}
                  onChange={(v) => handleOAuth2Change('clientId', v)}
                  activeEnvironment={activeEnvironment}
                  onHoverVar={onHoverVar}
                  placeholder="Client ID or {{client_id}}"
                  className="py-1 px-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[11px]"
                />
              </div>

              <div>
                <label className="block font-semibold text-on-surface mb-0.5 text-[10px]">Client Secret</label>
                <VariableHighlightInput
                  value={oauth2.clientSecret || ''}
                  onChange={(v) => handleOAuth2Change('clientSecret', v)}
                  activeEnvironment={activeEnvironment}
                  onHoverVar={onHoverVar}
                  placeholder="Client Secret or {{client_secret}}"
                  className="py-1 px-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[11px]"
                />
              </div>

              {oauth2.grantType === 'password' && (
                <>
                  <div>
                    <label className="block font-semibold text-on-surface mb-0.5 text-[10px]">Username</label>
                    <VariableHighlightInput
                      value={oauth2.username || ''}
                      onChange={(v) => handleOAuth2Change('username', v)}
                      activeEnvironment={activeEnvironment}
                      onHoverVar={onHoverVar}
                      placeholder="Username or {{username}}"
                      className="py-1 px-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[11px]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-on-surface mb-0.5 text-[10px]">Password</label>
                    <VariableHighlightInput
                      value={oauth2.password || ''}
                      onChange={(v) => handleOAuth2Change('password', v)}
                      activeEnvironment={activeEnvironment}
                      onHoverVar={onHoverVar}
                      placeholder="Password or {{password}}"
                      className="py-1 px-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[11px]"
                    />
                  </div>
                </>
              )}

              <div className="md:col-span-2">
                <label className="block font-semibold text-on-surface mb-0.5 text-[10px]">Scope</label>
                <VariableHighlightInput
                  value={oauth2.scope || ''}
                  onChange={(v) => handleOAuth2Change('scope', v)}
                  activeEnvironment={activeEnvironment}
                  onHoverVar={onHoverVar}
                  placeholder="read write email or {{scope}}"
                  className="py-1 px-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[11px]"
                />
              </div>
            </div>

            {/* Token Fetch Button */}
            <div className="pt-1 flex items-center gap-2">
              <button
                type="button"
                data-testid="get-oauth-token-btn"
                disabled={isFetchingToken}
                onClick={handleFetchOAuthToken}
                className={`flex-1 py-1.5 px-3 rounded-lg font-semibold text-[11px] flex items-center justify-center gap-1.5 transition-all ${
                  isFetchingToken
                    ? 'bg-surface-container-highest text-on-surface-variant/50 cursor-not-allowed'
                    : 'bg-primary hover:bg-primary/90 text-on-primary shadow-xs cursor-pointer'
                }`}
              >
                {isFetchingToken ? (
                  <>
                    <span className="material-symbols-outlined text-[14px] animate-spin">progress_activity</span>
                    <span>Requesting Token...</span>
                  </>
                ) : (
                  <>
                    <span className="material-symbols-outlined text-[14px]">key</span>
                    <span>Get New Access Token</span>
                  </>
                )}
              </button>
              {isFetchingToken && typeof CancelOAuth2Flow === 'function' && (
                <button
                  type="button"
                  onClick={() => {
                    CancelOAuth2Flow().catch(() => {});
                    setIsFetchingToken(false);
                  }}
                  className="py-1.5 px-3 rounded-lg font-semibold text-[11px] bg-error/15 text-error border border-error/30 hover:bg-error/25 cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>

            {/* Token Status Feedback */}
            {tokenStatus && (
              <div
                className={`p-2 rounded-lg border text-[10px] flex flex-col gap-0.5 animate-fade-in ${
                  tokenStatus.type === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                    : 'bg-error/10 border-error/30 text-error'
                }`}
              >
                <div className="flex items-center gap-1 font-bold">
                  <span className="material-symbols-outlined text-[14px]">
                    {tokenStatus.type === 'success' ? 'check_circle' : 'error'}
                  </span>
                  <span>{tokenStatus.message}</span>
                </div>
                {tokenStatus.details && (
                  <p className="text-[9px] opacity-90 pl-4">{tokenStatus.details}</p>
                )}
              </div>
            )}

            {/* Access Token Result Field */}
            <div className="pt-1.5 border-t border-outline-variant/60 space-y-2">
              <div>
                <label className="block font-label-xs text-[10px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                  Current Access Token
                </label>
                <VariableHighlightInput
                  value={oauth2.accessToken || auth.token || ''}
                  onChange={(v) => {
                    handleOAuth2Change('accessToken', v);
                    handleFieldChange('token', v);
                  }}
                  activeEnvironment={activeEnvironment}
                  onHoverVar={onHoverVar}
                  placeholder="Generated or pasted Access Token"
                  className="py-1 px-2 bg-surface-container-lowest border border-outline-variant rounded-md font-mono text-[11px]"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="font-semibold text-on-surface text-[10px]">Header Prefix:</label>
                <input
                  type="text"
                  value={oauth2.headerPrefix || 'Bearer'}
                  onChange={(e) => handleOAuth2Change('headerPrefix', e.target.value)}
                  placeholder="Bearer"
                  className="px-2 py-0.5 bg-surface-container-lowest border border-outline-variant rounded text-[11px] text-on-surface font-mono"
                />
              </div>
            </div>
          </div>
        )}

        {/* AWS Signature v4 */}
        {currentType === 'awsv4' && (
          <div className="space-y-3 max-w-md">
            <div>
              <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                Access Key ID
              </label>
              <VariableHighlightInput
                value={auth.awsv4?.accessKeyId || ''}
                onChange={(v) =>
                  onChange({ ...auth, awsv4: { accessKeyId: v, secretAccessKey: auth.awsv4?.secretAccessKey || '', region: auth.awsv4?.region || 'us-east-1', service: auth.awsv4?.service || 'execute-api', sessionToken: auth.awsv4?.sessionToken || '' } })
                }
                activeEnvironment={activeEnvironment}
                onHoverVar={onHoverVar}
                placeholder="AKIA..."
                className="py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md font-mono text-xs"
              />
            </div>
            <div>
              <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                Secret Access Key
              </label>
              <VariableHighlightInput
                value={auth.awsv4?.secretAccessKey || ''}
                onChange={(v) =>
                  onChange({ ...auth, awsv4: { accessKeyId: auth.awsv4?.accessKeyId || '', secretAccessKey: v, region: auth.awsv4?.region || 'us-east-1', service: auth.awsv4?.service || 'execute-api', sessionToken: auth.awsv4?.sessionToken || '' } })
                }
                activeEnvironment={activeEnvironment}
                onHoverVar={onHoverVar}
                placeholder="{{AWS_SECRET_ACCESS_KEY}}"
                className="py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md font-mono text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                  AWS Region
                </label>
                <VariableHighlightInput
                  value={auth.awsv4?.region ?? 'us-east-1'}
                  onChange={(v) =>
                    onChange({ ...auth, awsv4: { accessKeyId: auth.awsv4?.accessKeyId || '', secretAccessKey: auth.awsv4?.secretAccessKey || '', region: v, service: auth.awsv4?.service || 'execute-api', sessionToken: auth.awsv4?.sessionToken || '' } })
                  }
                  activeEnvironment={activeEnvironment}
                  onHoverVar={onHoverVar}
                  placeholder="us-east-1"
                  className="py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md font-mono text-xs"
                />
              </div>
              <div>
                <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                  Service Name
                </label>
                <VariableHighlightInput
                  value={auth.awsv4?.service ?? 'execute-api'}
                  onChange={(v) =>
                    onChange({ ...auth, awsv4: { accessKeyId: auth.awsv4?.accessKeyId || '', secretAccessKey: auth.awsv4?.secretAccessKey || '', region: auth.awsv4?.region || 'us-east-1', service: v, sessionToken: auth.awsv4?.sessionToken || '' } })
                  }
                  activeEnvironment={activeEnvironment}
                  onHoverVar={onHoverVar}
                  placeholder="execute-api / s3"
                  className="py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md font-mono text-xs"
                />
              </div>
            </div>
            <div>
              <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                Session Token (optional)
              </label>
              <VariableHighlightInput
                value={auth.awsv4?.sessionToken || ''}
                onChange={(v) =>
                  onChange({ ...auth, awsv4: { accessKeyId: auth.awsv4?.accessKeyId || '', secretAccessKey: auth.awsv4?.secretAccessKey || '', region: auth.awsv4?.region || 'us-east-1', service: auth.awsv4?.service || 'execute-api', sessionToken: v } })
                }
                activeEnvironment={activeEnvironment}
                onHoverVar={onHoverVar}
                placeholder="Optional STS session token"
                className="py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md font-mono text-xs"
              />
            </div>
          </div>
        )}

        {/* Digest Auth */}
        {currentType === 'digest' && (
          <div className="space-y-3 max-w-md">
            <div>
              <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                Username
              </label>
              <VariableHighlightInput
                value={auth.digest?.username ?? auth.username ?? ''}
                onChange={(v) =>
                  onChange({ ...auth, digest: { username: v, password: auth.digest?.password ?? auth.password ?? '' } })
                }
                activeEnvironment={activeEnvironment}
                onHoverVar={onHoverVar}
                placeholder="Digest username"
                className="py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md font-mono text-xs"
              />
            </div>
            <div>
              <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                Password
              </label>
              <VariableHighlightInput
                value={auth.digest?.password ?? auth.password ?? ''}
                onChange={(v) =>
                  onChange({ ...auth, digest: { username: auth.digest?.username ?? auth.username ?? '', password: v } })
                }
                activeEnvironment={activeEnvironment}
                onHoverVar={onHoverVar}
                placeholder="Digest password"
                className="py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md font-mono text-xs"
              />
            </div>
          </div>
        )}

        {/* NTLM Auth */}
        {currentType === 'ntlm' && (
          <div className="space-y-3 max-w-md">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                  Username
                </label>
                <VariableHighlightInput
                  value={auth.ntlm?.username ?? ''}
                  onChange={(v) =>
                    onChange({ ...auth, ntlm: { username: v, password: auth.ntlm?.password || '', domain: auth.ntlm?.domain || '', workstation: auth.ntlm?.workstation || '' } })
                  }
                  activeEnvironment={activeEnvironment}
                  onHoverVar={onHoverVar}
                  placeholder="alice"
                  className="py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md font-mono text-xs"
                />
              </div>
              <div>
                <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                  Password
                </label>
                <VariableHighlightInput
                  value={auth.ntlm?.password ?? ''}
                  onChange={(v) =>
                    onChange({ ...auth, ntlm: { username: auth.ntlm?.username || '', password: v, domain: auth.ntlm?.domain || '', workstation: auth.ntlm?.workstation || '' } })
                  }
                  activeEnvironment={activeEnvironment}
                  onHoverVar={onHoverVar}
                  placeholder="Password"
                  className="py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md font-mono text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                  Domain (optional)
                </label>
                <VariableHighlightInput
                  value={auth.ntlm?.domain ?? ''}
                  onChange={(v) =>
                    onChange({ ...auth, ntlm: { username: auth.ntlm?.username || '', password: auth.ntlm?.password || '', domain: v, workstation: auth.ntlm?.workstation || '' } })
                  }
                  activeEnvironment={activeEnvironment}
                  onHoverVar={onHoverVar}
                  placeholder="CORP"
                  className="py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md font-mono text-xs"
                />
              </div>
              <div>
                <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                  Workstation (optional)
                </label>
                <VariableHighlightInput
                  value={auth.ntlm?.workstation ?? ''}
                  onChange={(v) =>
                    onChange({ ...auth, ntlm: { username: auth.ntlm?.username || '', password: auth.ntlm?.password || '', domain: auth.ntlm?.domain || '', workstation: v } })
                  }
                  activeEnvironment={activeEnvironment}
                  onHoverVar={onHoverVar}
                  placeholder="WORKSTATION-01"
                  className="py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md font-mono text-xs"
                />
              </div>
            </div>
          </div>
        )}

        {/* Hawk Auth */}
        {currentType === 'hawk' && (
          <div className="space-y-3 max-w-md">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                  Hawk Auth ID
                </label>
                <VariableHighlightInput
                  value={auth.hawk?.authId ?? ''}
                  onChange={(v) =>
                    onChange({ ...auth, hawk: { authId: v, authKey: auth.hawk?.authKey || '', algorithm: auth.hawk?.algorithm || 'sha256', ext: auth.hawk?.ext || '', app: auth.hawk?.app || '', dlg: auth.hawk?.dlg || '' } })
                  }
                  activeEnvironment={activeEnvironment}
                  onHoverVar={onHoverVar}
                  placeholder="dh37fgj492je"
                  className="py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md font-mono text-xs"
                />
              </div>
              <div>
                <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                  Hawk Auth Key
                </label>
                <VariableHighlightInput
                  value={auth.hawk?.authKey ?? ''}
                  onChange={(v) =>
                    onChange({ ...auth, hawk: { authId: auth.hawk?.authId || '', authKey: v, algorithm: auth.hawk?.algorithm || 'sha256', ext: auth.hawk?.ext || '', app: auth.hawk?.app || '', dlg: auth.hawk?.dlg || '' } })
                  }
                  activeEnvironment={activeEnvironment}
                  onHoverVar={onHoverVar}
                  placeholder="Secret key"
                  className="py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md font-mono text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                  Algorithm
                </label>
                <select
                  value={auth.hawk?.algorithm || 'sha256'}
                  onChange={(e) =>
                    onChange({ ...auth, hawk: { authId: auth.hawk?.authId || '', authKey: auth.hawk?.authKey || '', algorithm: e.target.value as 'sha256' | 'sha1', ext: auth.hawk?.ext || '', app: auth.hawk?.app || '', dlg: auth.hawk?.dlg || '' } })
                  }
                  className="w-full py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md text-xs text-on-surface"
                >
                  <option value="sha256">sha256</option>
                  <option value="sha1">sha1</option>
                </select>
              </div>
              <div>
                <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                  ext (optional)
                </label>
                <VariableHighlightInput
                  value={auth.hawk?.ext ?? ''}
                  onChange={(v) =>
                    onChange({ ...auth, hawk: { authId: auth.hawk?.authId || '', authKey: auth.hawk?.authKey || '', algorithm: auth.hawk?.algorithm || 'sha256', ext: v, app: auth.hawk?.app || '', dlg: auth.hawk?.dlg || '' } })
                  }
                  activeEnvironment={activeEnvironment}
                  onHoverVar={onHoverVar}
                  placeholder="extra app data"
                  className="py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md font-mono text-xs"
                />
              </div>
            </div>
          </div>
        )}

        {/* OAuth 1.0 */}
        {currentType === 'oauth1' && (
          <div className="space-y-3 max-w-md">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                  Consumer Key
                </label>
                <VariableHighlightInput
                  value={auth.oauth1?.consumerKey ?? ''}
                  onChange={(v) =>
                    onChange({ ...auth, oauth1: { consumerKey: v, consumerSecret: auth.oauth1?.consumerSecret || '', token: auth.oauth1?.token || '', tokenSecret: auth.oauth1?.tokenSecret || '', signatureMethod: auth.oauth1?.signatureMethod || 'HMAC-SHA1', realm: auth.oauth1?.realm || '' } })
                  }
                  activeEnvironment={activeEnvironment}
                  onHoverVar={onHoverVar}
                  placeholder="Consumer key"
                  className="py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md font-mono text-xs"
                />
              </div>
              <div>
                <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                  Consumer Secret
                </label>
                <VariableHighlightInput
                  value={auth.oauth1?.consumerSecret ?? ''}
                  onChange={(v) =>
                    onChange({ ...auth, oauth1: { consumerKey: auth.oauth1?.consumerKey || '', consumerSecret: v, token: auth.oauth1?.token || '', tokenSecret: auth.oauth1?.tokenSecret || '', signatureMethod: auth.oauth1?.signatureMethod || 'HMAC-SHA1', realm: auth.oauth1?.realm || '' } })
                  }
                  activeEnvironment={activeEnvironment}
                  onHoverVar={onHoverVar}
                  placeholder="Consumer secret"
                  className="py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md font-mono text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                  Access Token (optional)
                </label>
                <VariableHighlightInput
                  value={auth.oauth1?.token ?? ''}
                  onChange={(v) =>
                    onChange({ ...auth, oauth1: { consumerKey: auth.oauth1?.consumerKey || '', consumerSecret: auth.oauth1?.consumerSecret || '', token: v, tokenSecret: auth.oauth1?.tokenSecret || '', signatureMethod: auth.oauth1?.signatureMethod || 'HMAC-SHA1', realm: auth.oauth1?.realm || '' } })
                  }
                  activeEnvironment={activeEnvironment}
                  onHoverVar={onHoverVar}
                  placeholder="OAuth token"
                  className="py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md font-mono text-xs"
                />
              </div>
              <div>
                <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                  Token Secret (optional)
                </label>
                <VariableHighlightInput
                  value={auth.oauth1?.tokenSecret ?? ''}
                  onChange={(v) =>
                    onChange({ ...auth, oauth1: { consumerKey: auth.oauth1?.consumerKey || '', consumerSecret: auth.oauth1?.consumerSecret || '', token: auth.oauth1?.token || '', tokenSecret: v, signatureMethod: auth.oauth1?.signatureMethod || 'HMAC-SHA1', realm: auth.oauth1?.realm || '' } })
                  }
                  activeEnvironment={activeEnvironment}
                  onHoverVar={onHoverVar}
                  placeholder="Token secret"
                  className="py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md font-mono text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                  Signature Method
                </label>
                <select
                  value={auth.oauth1?.signatureMethod || 'HMAC-SHA1'}
                  onChange={(e) =>
                    onChange({ ...auth, oauth1: { consumerKey: auth.oauth1?.consumerKey || '', consumerSecret: auth.oauth1?.consumerSecret || '', token: auth.oauth1?.token || '', tokenSecret: auth.oauth1?.tokenSecret || '', signatureMethod: e.target.value as 'HMAC-SHA1' | 'HMAC-SHA256' | 'PLAINTEXT', realm: auth.oauth1?.realm || '' } })
                  }
                  className="w-full py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md text-xs text-on-surface"
                >
                  <option value="HMAC-SHA1">HMAC-SHA1</option>
                  <option value="HMAC-SHA256">HMAC-SHA256</option>
                  <option value="PLAINTEXT">PLAINTEXT</option>
                </select>
              </div>
              <div>
                <label className="block font-label-xs text-[11px] font-semibold text-on-surface uppercase tracking-wider mb-1">
                  Realm (optional)
                </label>
                <VariableHighlightInput
                  value={auth.oauth1?.realm ?? ''}
                  onChange={(v) =>
                    onChange({ ...auth, oauth1: { consumerKey: auth.oauth1?.consumerKey || '', consumerSecret: auth.oauth1?.consumerSecret || '', token: auth.oauth1?.token || '', tokenSecret: auth.oauth1?.tokenSecret || '', signatureMethod: auth.oauth1?.signatureMethod || 'HMAC-SHA1', realm: v } })
                  }
                  activeEnvironment={activeEnvironment}
                  onHoverVar={onHoverVar}
                  placeholder="Realm"
                  className="py-1.5 px-2.5 bg-surface-container-lowest border border-outline-variant rounded-md font-mono text-xs"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
