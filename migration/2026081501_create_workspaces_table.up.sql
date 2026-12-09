CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT DEFAULT 'free',
    seats INTEGER DEFAULT 2,
    current_period_start DATETIME,
    subscription_end_at DATETIME,
    status TEXT NOT NULL,
    role TEXT,
    dek_encrypted TEXT,
    invite_key TEXT,
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME,
    updated_at DATETIME
);
