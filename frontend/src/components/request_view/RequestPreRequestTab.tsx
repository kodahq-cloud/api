import React from 'react';
import { Environment } from '../../types/request';

interface RequestPreRequestTabProps {
  preRequestScript: string;
  activeEnvironment: Environment | null;
  onChange: (preRequestScript: string) => void;
}

export const RequestPreRequestTab: React.FC<RequestPreRequestTabProps> = ({
  preRequestScript,
  activeEnvironment,
  onChange,
}) => {
  const insertSnippet = (snippet: string) => {
    onChange(preRequestScript ? `${preRequestScript.trim()}\n\n${snippet}` : snippet);
  };

  return (
    <div className="p-4 text-xs text-on-surface-variant flex flex-col h-full space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <p className="font-semibold text-on-surface">Pre-request Script Sandbox</p>
          <p className="text-[10px] text-on-surface-variant mt-0.5">
            Executes JavaScript before sending the request. Mutate headers with <code className="font-mono text-primary font-bold">pi.request.setHeader(&quot;key&quot;, value)</code>, manipulate environment with <code className="font-mono text-primary font-bold">pi.environment.set(&quot;key&quot;, value)</code>, or generate cryptographic signatures with <code className="font-mono text-primary">CryptoJS</code> or <code className="font-mono text-primary">pi.crypto</code>.
          </p>
        </div>

        {/* Quick Snippet Buttons */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => {
              insertSnippet(
                `// Set custom request header\npi.request.setHeader("X-Timestamp", String(Date.now()));\n`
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
                `// Compute HMAC-SHA256 signature\nvar timestamp = Date.now().toString();\nvar secretKey = pi.environment.get("api_secret") || "default_secret";\nvar signature = CryptoJS.HmacSHA256(timestamp, secretKey).toString();\npi.request.setHeader("X-Signature", signature);\npi.request.setHeader("X-Timestamp", timestamp);\n`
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
                `// Generate dynamic variable\npi.environment.set("current_uuid", pi.crypto.uuid());\n`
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
                `// Read and set environment variable\nvar baseUrl = pi.environment.get("base_url");\npi.environment.set("last_checked", new Date().toISOString());\n`
              );
            }}
            className="px-2 py-0.5 rounded text-[10px] font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container border border-outline-variant/60 cursor-pointer transition-colors"
            title="Environment variable snippet"
          >
            + Env Var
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
                    const codeSnippet = `pi.environment.get("${v.key}")`;
                    onChange(
                      preRequestScript
                        ? `${preRequestScript.trim()}\n// Value: ${v.value || ''}\nvar ${v.key.replace(/[^a-zA-Z0-9_]/g, '_')} = ${codeSnippet};\n`
                        : `var ${v.key.replace(/[^a-zA-Z0-9_]/g, '_')} = ${codeSnippet};\n`
                    );
                  }}
                  className="px-1.5 py-0.2 rounded bg-surface-container-high hover:bg-surface-container-highest border border-outline-variant text-[10px] font-mono text-on-surface cursor-pointer transition-colors"
                  title={`Click to insert pi.environment.get("${v.key}") (Value: ${v.value})`}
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
        placeholder={`// Write pre-request scripts to run before sending\n// Example: Generate auth signature\nvar timestamp = Date.now().toString();\npi.request.setHeader("X-Timestamp", timestamp);\n\n// Example: Dynamic variable\npi.environment.set("request_id", pi.crypto.uuid());`}
        className="w-full flex-1 p-3 bg-surface-container-lowest border border-outline-variant rounded-xl font-mono text-xs text-on-surface focus:outline-none focus:border-primary resize-none"
      />
    </div>
  );
};

