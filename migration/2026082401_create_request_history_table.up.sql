CREATE TABLE IF NOT EXISTS request_histories (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    request_id TEXT,
    name TEXT NOT NULL,
    method TEXT NOT NULL,
    url TEXT NOT NULL,
    status INTEGER NOT NULL,
    status_text TEXT,
    time_ms INTEGER NOT NULL DEFAULT 0,
    size_bytes INTEGER NOT NULL DEFAULT 0,
    request_data TEXT NOT NULL,
    response_data TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_request_histories_project_id ON request_histories(project_id);
CREATE INDEX IF NOT EXISTS idx_request_histories_workspace_id ON request_histories(workspace_id);
CREATE INDEX IF NOT EXISTS idx_request_histories_created_at ON request_histories(project_id, created_at DESC);
