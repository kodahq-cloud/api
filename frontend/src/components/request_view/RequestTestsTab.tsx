import React from 'react';
import { Environment } from '../../types/request';

interface RequestTestsTabProps {
  testScript: string;
  activeEnvironment: Environment | null;
  onChange: (testScript: string) => void;
}

export const RequestTestsTab: React.FC<RequestTestsTabProps> = ({
  testScript,
  activeEnvironment,
  onChange,
}) => {
  const insertSnippet = (snippet: string) => {
    onChange(testScript ? `${testScript.trim()}\n\n${snippet}` : snippet);
  };

  return (
    <div className="p-4 text-xs text-on-surface-variant flex flex-col h-full space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <p className="font-semibold text-on-surface">Post-response Test Scripts & Environment</p>
          <p className="text-[10px] text-on-surface-variant mt-0.5">
            Execute assertions, access <code className="font-mono text-primary font-bold">ph.environment.get(&quot;key&quot;)</code>, and dynamically persist variables with <code className="font-mono text-primary font-bold">ph.environment.set(&quot;key&quot;, value)</code> <span className="opacity-70">(supports both <code className="font-mono text-primary">ph.</code> and <code className="font-mono text-primary">pm.</code>)</span>.
          </p>
        </div>

        {/* Quick Snippet Buttons */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => {
              insertSnippet(
                `// Set environment variable from response\nvar jsonData = ph.response.json();\nph.environment.set("token", jsonData.token || jsonData.access_token || "");\n`
              );
            }}
            className="px-2 py-0.5 rounded text-[10px] font-medium text-primary bg-primary/10 hover:bg-primary/20 border border-primary/25 cursor-pointer transition-colors"
            title="Set environment variable from JSON response"
          >
            + Set Env Var
          </button>
          <button
            type="button"
            onClick={() => {
              insertSnippet(`// Get environment variable\nvar token = ph.environment.get("token");\n`);
            }}
            className="px-2 py-0.5 rounded text-[10px] font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container border border-outline-variant/60 cursor-pointer transition-colors"
            title="Get environment variable"
          >
            + Get Env Var
          </button>
          <button
            type="button"
            onClick={() => {
              insertSnippet(
                `ph.test("Status code is 200", function () {\n    ph.response.to.have.status(200);\n});\n`
              );
            }}
            className="px-2 py-0.5 rounded text-[10px] font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container border border-outline-variant/60 cursor-pointer transition-colors"
            title="Assert status code is 200"
          >
            + Status 200
          </button>
          <button
            type="button"
            onClick={() => {
              insertSnippet(
                `ph.test("Check JSON property", function () {\n    var jsonData = ph.response.json();\n    ph.expect(jsonData).to.have.property("data");\n});\n`
              );
            }}
            className="px-2 py-0.5 rounded text-[10px] font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container border border-outline-variant/60 cursor-pointer transition-colors"
            title="Check JSON property"
          >
            + JSON Check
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
                    const codeSnippet = `ph.environment.get("${v.key}")`;
                    onChange(
                      testScript
                        ? `${testScript.trim()}\n// Value: ${v.value || ''}\nvar ${v.key.replace(/[^a-zA-Z0-9_]/g, '_')} = ${codeSnippet};\n`
                        : `var ${v.key.replace(/[^a-zA-Z0-9_]/g, '_')} = ${codeSnippet};\n`
                    );
                  }}
                  className="px-1.5 py-0.2 rounded bg-surface-container-high hover:bg-surface-container-highest border border-outline-variant text-[10px] font-mono text-on-surface cursor-pointer transition-colors"
                  title={`Click to insert ph.environment.get("${v.key}") (Value: ${v.value})`}
                >
                  {v.key}
                </button>
              ))}
          </div>
        </div>
      )}

      <textarea
        rows={10}
        value={testScript || ''}
        onChange={(e) => onChange(e.target.value)}
        placeholder={`// Write post-response assertions and environment manipulations\nph.test("Status is 200", function () {\n    ph.response.to.have.status(200);\n});\n\n// Save auth token to environment for subsequent requests\nvar data = ph.response.json();\nph.environment.set("auth_token", data.token);`}
        className="w-full flex-1 p-3 bg-surface-container-lowest border border-outline-variant rounded-xl font-mono text-xs text-on-surface focus:outline-none focus:border-primary resize-none"
      />
    </div>
  );
};
