CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    timezone TEXT NOT NULL DEFAULT 'UTC',
    language TEXT NOT NULL DEFAULT 'en',
    theme TEXT NOT NULL DEFAULT 'system',
    public_key TEXT,
    encrypted_private_key TEXT,
    plan TEXT NOT NULL DEFAULT 'free',
    current_period_start TEXT,
    subscription_end_at TEXT,
    created_at TEXT,
    updated_at TEXT
);
