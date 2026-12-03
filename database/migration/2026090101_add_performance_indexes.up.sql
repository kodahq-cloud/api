-- Index for unsent sync mutations in sync_pendings table
CREATE INDEX IF NOT EXISTS idx_sync_pendings_sent_created ON sync_pendings(sent_at, created_at);
CREATE INDEX IF NOT EXISTS idx_sync_pendings_type_sent ON sync_pendings(type, sent_at);

-- Composite index for folder ordering and sorting
CREATE INDEX IF NOT EXISTS idx_folders_project_sort_created ON folders(project_id, sort, created_at);

-- Composite index for request ordering and sorting
CREATE INDEX IF NOT EXISTS idx_requests_project_sort_created ON requests(project_id, sort, created_at);
