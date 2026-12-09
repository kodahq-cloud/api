ALTER TABLE users ADD COLUMN plan TEXT NOT NULL DEFAULT 'free';
ALTER TABLE users ADD COLUMN current_period_start TEXT;
ALTER TABLE users ADD COLUMN subscription_end_at TEXT;

ALTER TABLE workspaces ADD COLUMN is_default INTEGER NOT NULL DEFAULT 0;
