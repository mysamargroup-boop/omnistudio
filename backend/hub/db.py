"""Schema for users and the social hub. Lives in the same SQLite file as the studio data."""
from database import db_session, get_db_cursor

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    permissions TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    token_version INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    approved_at DATETIME
);
CREATE TABLE IF NOT EXISTS audit_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor TEXT, action TEXT NOT NULL, target TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS integration_apps (
    provider TEXT PRIMARY KEY,
    config TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS connections (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    platform TEXT NOT NULL,
    kind TEXT NOT NULL,
    external_id TEXT NOT NULL,
    name TEXT NOT NULL,
    secrets TEXT NOT NULL,
    expires_at REAL,
    status TEXT NOT NULL DEFAULT 'connected',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id, platform, external_id)
);
CREATE TABLE IF NOT EXISTS oauth_states (
    state TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    platform TEXT NOT NULL,
    expires_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS media_files (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    path TEXT NOT NULL,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS automations (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    name TEXT NOT NULL,
    source_id TEXT NOT NULL,
    folder TEXT NOT NULL DEFAULT '',
    targets TEXT NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    every_hours REAL NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    next_run_at REAL NOT NULL,
    last_result TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS automation_seen (
    automation_id TEXT NOT NULL,
    file_id TEXT NOT NULL,
    PRIMARY KEY (automation_id, file_id)
);
CREATE TABLE IF NOT EXISTS user_ai_keys (
    user_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    secret TEXT NOT NULL,
    model TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (user_id, provider)
);
CREATE TABLE IF NOT EXISTS queue_slots (
    user_id TEXT NOT NULL,
    weekday INTEGER NOT NULL,
    time TEXT NOT NULL,
    tz TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    PRIMARY KEY (user_id, weekday, time)
);
CREATE TABLE IF NOT EXISTS snippets (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    body TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS edit_jobs (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'running',
    result_media_id TEXT,
    error TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS usage_events (
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
"""

# Columns added to the pre-existing publish_posts table.
POST_COLUMNS = {"owner_id": "TEXT", "target_ids": "TEXT", "error": "TEXT", "options": "TEXT"}
USER_COLUMNS = {"google_sub": "TEXT", "activation_hash": "TEXT"}


def init_hub_db() -> None:
    with db_session() as conn:
        conn.executescript(SCHEMA)
        for table, columns in (("publish_posts", POST_COLUMNS), ("users", USER_COLUMNS)):
            existing = {r[1] for r in conn.execute(f"PRAGMA table_info({table})")}
            for column, kind in columns.items():
                if column not in existing:
                    try:
                        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {kind}")
                    except Exception as exc:  # another worker added it first
                        if "duplicate column" not in str(exc).lower():
                            raise
        conn.commit()


def rows(sql: str, params: tuple = ()) -> list[dict]:
    with get_db_cursor() as cur:
        cur.execute(sql, params)
        return [dict(r) for r in cur.fetchall()]


def row(sql: str, params: tuple = ()) -> dict | None:
    found = rows(sql, params)
    return found[0] if found else None


def run(sql: str, params: tuple = ()) -> int:
    with get_db_cursor() as cur:
        cur.execute(sql, params)
        return cur.rowcount


def audit(actor: str, action: str, target: str = "") -> None:
    run("INSERT INTO audit_events (actor, action, target) VALUES (?, ?, ?)", (actor, action, target))
