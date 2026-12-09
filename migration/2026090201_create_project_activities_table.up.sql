CREATE TABLE IF NOT EXISTS project_activities (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL DEFAULT '',
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    action TEXT NOT NULL,
    entity_name TEXT,
    details TEXT,
    actor_id TEXT,
    actor_name TEXT,
    occurred_at TEXT NOT NULL,
    synced_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_project_activities_project_occurred ON project_activities(project_id, occurred_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_project_activities_unsynced ON project_activities(synced_at) WHERE synced_at IS NULL;
