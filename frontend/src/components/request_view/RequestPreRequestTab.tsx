import React from 'react';
import { Environment } from '../../types/request';

interface RequestPreRequestTabProps {
  preRequestScript: string;
  activeEnvironment: Environment | null;
  onChange: (preRequestScript: string) => void;
  onOpenHelp?: () => void;
}

export const RequestPreRequestTab: React.FC<RequestPreRequestTabProps> = ({
  preRequestScript,
  activeEnvironment,
  onChange,
  onOpenHelp,
}) => {
  const insertSnippet = (snippet: string) => {
    onChange(preRequestScript ? `${preRequestScript.trim()}\n\n${snippet}` : snippet);
  };

  return (
    <div className="p-4 text-xs text-on-surface-variant flex flex-col h-full space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <p className="font-semibold text-on-surface">Pre-test Script (runs before the request is sent)</p>
          <p className="text-[10px] text-on-surface-variant mt-0.5">
            Executes JavaScript before sending the request. Mutate headers with <code className="font-mono text-primary font-bold">ka.request.setHeader(&quot;key&quot;, value)</code>, manipulate environment with <code className="font-mono text-primary font-bold">ka.environment.set(&quot;key&quot;, value)</code>, or generate cryptographic signatures with <code className="font-mono text-primary">CryptoJS</code> or <code className="font-mono text-primary">ka.crypto</code>.
          </p>
        </div>

        {/* Quick Snippet Buttons */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {onOpenHelp && (
            <button
              type="button"
              data-testid="script-help-btn"
              onClick={onOpenHelp}
              className="px-2 py-0.5 rounded text-[10px] font-medium text-on-surface-variant hover:text-on-surface bg-surface-container hover:bg-surface-container-high border border-outline-variant transition-colors cursor-pointer flex items-center gap-1"
              title="Open scripting help (Pre-test & Tests)"
            >
              <span className="material-symbols-outlined text-[14px]">help</span>
              <span>Help</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              insertSnippet(
                `// Set custom request header\nka.request.setHeader("X-Timestamp", String(Date.now()));\n`
              );
            }}
            className="px-2 py-0.5 rounded text-[10px] font-medium text-primary bg-primary/10 hover:bg-primary/20 border border-primary/25 cursor-pointer transition-colors"
            title="Set custom request header"
          >
            + Set Header
          </button>
          <button
            type="button"
            onClick={() => {
              insertSnippet(
                `// Compute HMAC-SHA256 signature\nvar timestamp = Date.now().toString();\nvar secretKey = ka.environment.get("api_secret") || "default_secret";\nvar signature = CryptoJS.HmacSHA256(timestamp, secretKey).toString();\nka.request.setHeader("X-Signature", signature);\nka.request.setHeader("X-Timestamp", timestamp);\n`
              );
            }}
            className="px-2 py-0.5 rounded text-[10px] font-medium text-primary bg-primary/10 hover:bg-primary/20 border border-primary/25 cursor-pointer transition-colors"
            title="HMAC-SHA256 signature snippet"
          >
            + HMAC-SHA256
          </button>
          <button
            type="button"
            onClick={() => {
              insertSnippet(
                `// Generate dynamic variable\nka.environment.set("current_uuid", ka.crypto.uuid());\n`
              );
            }}
            className="px-2 py-0.5 rounded text-[10px] font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container border border-outline-variant/60 cursor-pointer transition-colors"
            title="Generate dynamic UUID"
          >
            + Dynamic UUID
          </button>
          <button
            type="button"
            onClick={() => {
              insertSnippet(
                `// Read and set environment variable\nvar baseUrl = ka.environment.get("base_url");\nka.environment.set("last_checked", new Date().toISOString());\n`
              );
            }}
            className="px-2 py-0.5 rounded text-[10px] font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container border border-outline-variant/60 cursor-pointer transition-colors"
            title="Environment variable snippet"
          >
            + Env Var
          </button>
          <button
            type="button"
            onClick={() => {
              insertSnippet(
                `// Call another endpoint before this request\nconst res = await ka.sendRequest({\n  url: "{{base_url}}/auth/token",\n  method: "POST",\n  header: { "Content-Type": "application/json" },\n  body: { mode: "raw", raw: JSON.stringify({ client_id: ka.environment.get("client_id") }) },\n});\nka.environment.set("token", res.json().access_token);\n`
              );
            }}
            className="px-2 py-0.5 rounded text-[10px] font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container border border-outline-variant/60 cursor-pointer transition-colors"
            title="Send another request and save a value from its response"
          >
            + Send Request
          </button>
        </div>
      </div>

      {/* Active Environment Variables Quick Access Bar */}
      {activeEnvironment && activeEnvironment.variables && activeEnvironment.variables.filter((v) => v.enabled && v.key).length > 0 && (
        <div className="p-2 bg-surface-container-low border border-outline-variant/60 rounded-lg flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1 text-[10px] font-semibold text-on-surface">
            <span className="material-symbols-outlined text-[13px] text-emerald-400">deployed_code</span>
            <span>{activeEnvironment.name || 'Environment'}:</span>
          </div>
          <div className="flex items-center gap-1 flex-wrap">
            {activeEnvironment.variables
              .filter((v) => v.enabled && v.key)
              .map((v) => (
                <button
                  key={v.id || v.key}
                  type="button"
                  onClick={() => {
                    const codeSnippet = `ka.environment.get("${v.key}")`;
                    onChange(
                      preRequestScript
                        ? `${preRequestScript.trim()}\n// Value: ${v.value || ''}\nvar ${v.key.replace(/[^a-zA-Z0-9_]/g, '_')} = ${codeSnippet};\n`
                        : `var ${v.key.replace(/[^a-zA-Z0-9_]/g, '_')} = ${codeSnippet};\n`
                    );
                  }}
                  className="px-1.5 py-0.2 rounded bg-surface-container-high hover:bg-surface-container-highest border border-outline-variant text-[10px] font-mono text-on-surface cursor-pointer transition-colors"
                  title={`Click to insert ka.environment.get("${v.key}") (Value: ${v.value})`}
                >
                  {v.key}
                </button>
              ))}
          </div>
        </div>
      )}

      <textarea
        rows={10}
        value={preRequestScript || ''}
        onChange={(e) => onChange(e.target.value)}
        placeholder={`// Write pre-request scripts to run before sending\n// Example: Generate auth signature\nvar timestamp = Date.now().toString();\nka.request.setHeader("X-Timestamp", timestamp);\n\n// Example: Dynamic variable\nka.environment.set("request_id", ka.crypto.uuid());`}
        className="w-full flex-1 p-3 bg-surface-container-lowest border border-outline-variant rounded-xl font-mono text-xs text-on-surface focus:outline-none focus:border-primary resize-none"
      />
    </div>
  );
};

