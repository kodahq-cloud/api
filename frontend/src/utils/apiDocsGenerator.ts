import { ApiFolder, ApiRequestItem } from '../types/request';

/**
 * Generate comprehensive GitHub Flavored Markdown API documentation from project items
 */
export function generateMarkdownDocs(
  projectName: string,
  folders: ApiFolder[],
  requests: ApiRequestItem[],
  projectDescription?: string
): string {
  const lines: string[] = [];

  lines.push(`# ${projectName} API Documentation`);
  if (projectDescription) {
    lines.push(`\n${projectDescription}\n`);
  }
  lines.push(`\n*Generated with Koda API on ${new Date().toLocaleDateString()}*\n`);

  lines.push('## Table of Contents');

  // Root requests
  const rootRequests = requests.filter((r) => !r.folderId && !r.folder_id);
  if (rootRequests.length > 0) {
    lines.push('- [Overview / Root Endpoints](#overview--root-endpoints)');
    rootRequests.forEach((r) => {
      const anchor = (r.name || 'endpoint').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      lines.push(`  - [${r.method} ${r.name}](#${anchor})`);
    });
  }

  // Folders
  folders.forEach((f) => {
    const folderAnchor = f.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    lines.push(`- [${f.name}](#${folderAnchor})`);
    const fReqs = requests.filter((r) => (r.folderId === f.id || r.folder_id === f.id));
    fReqs.forEach((r) => {
      const anchor = (r.name || 'endpoint').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      lines.push(`  - [${r.method} ${r.name}](#${anchor})`);
    });
  });

  lines.push('\n---\n');

  // Render Root Requests
  if (rootRequests.length > 0) {
    lines.push('## Overview / Root Endpoints\n');
    rootRequests.forEach((req) => renderRequestDoc(req, lines));
  }

  // Render Folders
  folders.forEach((folder) => {
    lines.push(`## ${folder.name}\n`);
    const fReqs = requests.filter((r) => (r.folderId === folder.id || r.folder_id === folder.id));
    if (fReqs.length === 0) {
      lines.push('*No endpoints in this folder.*\n');
    } else {
      fReqs.forEach((req) => renderRequestDoc(req, lines));
    }
  });

  return lines.join('\n');
}

function renderRequestDoc(req: ApiRequestItem, lines: string[]) {
  lines.push(`### ${req.name || 'Untitled Endpoint'}\n`);
  lines.push(`\`${req.method} ${req.url || '/'}\`\n`);

  if (req.description) {
    lines.push(`${req.description}\n`);
  }

  // Headers
  const activeHeaders = (req.headers || []).filter((h) => h.enabled !== false && h.key);
  if (activeHeaders.length > 0) {
    lines.push('#### Headers\n');
    lines.push('| Key | Value | Description |');
    lines.push('| :--- | :--- | :--- |');
    activeHeaders.forEach((h) => {
      lines.push(`| \`${h.key}\` | \`${h.value || ''}\` | ${h.description || '-'} |`);
    });
    lines.push('');
  }

  // Query Parameters
  const activeParams = (req.params || []).filter((p) => p.enabled !== false && p.key);
  if (activeParams.length > 0) {
    lines.push('#### Query Parameters\n');
    lines.push('| Parameter | Value | Description |');
    lines.push('| :--- | :--- | :--- |');
    activeParams.forEach((p) => {
      lines.push(`| \`${p.key}\` | \`${p.value || ''}\` | ${p.description || '-'} |`);
    });
    lines.push('');
  }

  // Path Variables
  const activePaths = (req.pathParams || []).filter((p) => p.enabled !== false && p.key);
  if (activePaths.length > 0) {
    lines.push('#### Path Variables\n');
    lines.push('| Variable | Value | Description |');
    lines.push('| :--- | :--- | :--- |');
    activePaths.forEach((p) => {
      lines.push(`| \`:${p.key}\` | \`${p.value || ''}\` | ${p.description || '-'} |`);
    });
    lines.push('');
  }

  // Request Body
  const bType = req.body?.type || req.bodyType;
  if (bType && bType !== 'none') {
    lines.push('#### Request Body\n');
    lines.push(`**Type**: \`${bType}\`\n`);

    if (bType === 'json') {
      const raw = req.body?.json || req.body?.raw || req.bodyContent || '{}';
      lines.push('```json');
      lines.push(raw);
      lines.push('```\n');
    } else if (bType === 'graphql') {
      const q = req.body?.graphql?.query || req.bodyContent || '';
      lines.push('```graphql');
      lines.push(q);
      lines.push('```\n');
    } else if (bType === 'form-data') {
      const kvs = req.body?.formData || [];
      if (kvs.length > 0) {
        lines.push('| Key | Value / File | Description |');
        lines.push('| :--- | :--- | :--- |');
        kvs.forEach((k) => {
          lines.push(`| \`${k.key}\` | \`${k.value || k.fileName || ''}\` | ${k.description || '-'} |`);
        });
        lines.push('');
      }
    }
  }

  lines.push('---\n');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Generate a standalone, styled, offline-capable HTML documentation page
 */
export function generateHtmlDocs(
  projectName: string,
  folders: ApiFolder[],
  requests: ApiRequestItem[],
  projectDescription?: string
): string {
  const mdContent = generateMarkdownDocs(projectName, folders, requests, projectDescription);
  const safeTitle = escapeHtml(projectName || '');
  const safeProjectDescription = projectDescription
    ? escapeHtml(projectDescription)
    : 'Interactive API Reference &amp; Documentation';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitle} - API Documentation</title>
  <style>
    :root {
      --bg: #0A0F1D;
      --card-bg: #111827;
      --text: #F9FAFB;
      --text-muted: #9CA3AF;
      --border: #242E42;
      --primary: #3B82F6;
      --primary-light: #60A5FA;
      --code-bg: #1A2234;
      --badge-get: #10b981;
      --badge-post: #3b82f6;
      --badge-put: #f59e0b;
      --badge-delete: #ef4444;
      --badge-patch: #8b5cf6;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background-color: var(--bg);
      color: var(--text);
      line-height: 1.6;
      margin: 0;
      padding: 0;
    }
    .container {
      max-width: 1000px;
      margin: 0 auto;
      padding: 40px 24px;
    }
    h1, h2, h3, h4 { color: #fff; font-weight: 700; }
    h1 { font-size: 2rem; border-bottom: 1px solid var(--border); padding-bottom: 16px; margin-bottom: 24px; }
    h2 { font-size: 1.4rem; margin-top: 40px; color: var(--primary-light); border-bottom: 1px solid var(--border); padding-bottom: 8px; }
    h3 { font-size: 1.15rem; margin-top: 24px; }
    h4 { font-size: 0.95rem; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.05em; margin-top: 16px; }
    a { color: var(--primary-light); text-decoration: none; }
    a:hover { text-decoration: underline; }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 0.88em;
      background: var(--code-bg);
      padding: 2px 6px;
      border-radius: 4px;
      color: #38bdf8;
    }
    pre code {
      display: block;
      padding: 16px;
      overflow-x: auto;
      color: #e2e8f0;
      border: 1px solid var(--border);
      border-radius: 8px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 16px 0;
      font-size: 0.9rem;
    }
    th, td {
      border: 1px solid var(--border);
      padding: 10px 14px;
      text-align: left;
    }
    th {
      background-color: var(--card-bg);
      color: var(--text);
      font-weight: 600;
    }
    td { background-color: rgba(17, 24, 39, 0.4); }
    hr { border: none; border-top: 1px solid var(--border); margin: 32px 0; }
    .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 6px;
      font-size: 0.75rem;
      font-weight: 700;
      font-family: ui-monospace, monospace;
      margin-right: 8px;
    }
    .badge-GET { background: rgba(16, 185, 129, 0.2); color: #34d399; }
    .badge-POST { background: rgba(59, 130, 246, 0.2); color: #60a5fa; }
    .badge-PUT { background: rgba(245, 158, 11, 0.2); color: #fbbf24; }
    .badge-DELETE { background: rgba(239, 68, 68, 0.2); color: #f87171; }
    .badge-PATCH { background: rgba(139, 92, 246, 0.2); color: #a78bfa; }
    .endpoint-card {
      background: var(--card-bg);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 24px;
      margin-bottom: 24px;
    }
    .method-url {
      display: flex;
      align-items: center;
      background: #000;
      padding: 8px 12px;
      border-radius: 8px;
      font-family: monospace;
      margin: 12px 0;
    }
  </style>
</head>
<body>
  <div className="container">
    <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #27272a; padding-bottom:16px;">
      <div>
        <h1 style="border:none; margin:0; padding:0;">${safeTitle}</h1>
        <p style="color:#a1a1aa; margin:4px 0 0 0;">${safeProjectDescription}</p>
      </div>
      <button onclick="window.print()" style="padding:8px 16px; background:#2563EB; color:#fff; border:none; border-radius:8px; cursor:pointer; font-weight:600;">Print / Save PDF</button>
    </div>

    <div style="margin-top: 32px;">
      ${folders.map((folder) => {
        const folderReqs = requests.filter((r) => r.folderId === folder.id || r.folder_id === folder.id);
        return `
          <h2>${escapeHtml(folder.name || '')}</h2>
          ${folderReqs.map((req) => {
            const safeMethod = escapeHtml(req.method || '');
            const safeMethodClass = (req.method || '').replace(/[^a-zA-Z0-9_-]/g, '');
            return `
            <div class="endpoint-card">
              <h3 style="margin-top:0;">${escapeHtml(req.name || 'Untitled Endpoint')}</h3>
              <div class="method-url">
                <span class="badge badge-${safeMethodClass}">${safeMethod}</span>
                <span style="color:#e2e8f0;">${escapeHtml(req.url || '/')}</span>
              </div>
              ${req.description ? `<p style="color:#a1a1aa; font-size:0.9rem;">${escapeHtml(req.description)}</p>` : ''}

              ${(req.headers || []).filter((h) => h.enabled !== false && h.key).length > 0 ? `
                <h4>Headers</h4>
                <table>
                  <tr><th>Key</th><th>Value</th><th>Description</th></tr>
                  ${req.headers.filter((h) => h.enabled !== false && h.key).map((h) => `
                    <tr><td><code>${escapeHtml(h.key || '')}</code></td><td><code>${escapeHtml(h.value || '')}</code></td><td>${escapeHtml(h.description || '-')}</td></tr>
                  `).join('')}
                </table>
              ` : ''}

              ${(req.params || []).filter((p) => p.enabled !== false && p.key).length > 0 ? `
                <h4>Query Parameters</h4>
                <table>
                  <tr><th>Key</th><th>Value</th><th>Description</th></tr>
                  ${req.params.filter((p) => p.enabled !== false && p.key).map((p) => `
                    <tr><td><code>${escapeHtml(p.key || '')}</code></td><td><code>${escapeHtml(p.value || '')}</code></td><td>${escapeHtml(p.description || '-')}</td></tr>
                  `).join('')}
                </table>
              ` : ''}

              ${req.body?.type === 'json' && (req.body.json || req.body.raw) ? `
                <h4>Request Body (JSON)</h4>
                <pre><code>${escapeHtml(req.body.json || req.body.raw || '')}</code></pre>
              ` : ''}
            </div>
          `;
          }).join('')}
        `;
      }).join('')}
    </div>
  </div>
</body>
</html>`;
}

