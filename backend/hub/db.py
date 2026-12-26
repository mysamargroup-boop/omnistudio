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
-- one WhatsApp number answers for one account only
CREATE UNIQUE INDEX IF NOT EXISTS one_whatsapp_owner ON connections (external_id) WHERE platform = 'whatsapp';
CREATE TABLE IF NOT EXISTS wa_agents (
    conn_id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 0,
    business TEXT NOT NULL DEFAULT '',
    knowledge TEXT NOT NULL DEFAULT '',
    tone TEXT NOT NULL DEFAULT 'friendly',
    language TEXT NOT NULL DEFAULT 'same language as the customer',
    provider TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '',
    secret TEXT NOT NULL DEFAULT '',
    account_ids TEXT NOT NULL DEFAULT '[]',
    daily_limit INTEGER NOT NULL DEFAULT 300,
    resume_hours INTEGER NOT NULL DEFAULT 12,
    link_code TEXT NOT NULL DEFAULT '',
    link_expires REAL NOT NULL DEFAULT 0,
    last_error TEXT NOT NULL DEFAULT '',
    instructions TEXT NOT NULL DEFAULT '',
    skills TEXT,
    manager_skills TEXT
);
CREATE TABLE IF NOT EXISTS wa_managers (
    conn_id TEXT NOT NULL,
    contact TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    linked_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (conn_id, contact)
);
CREATE TABLE IF NOT EXISTS wa_chats (
    id TEXT PRIMARY KEY,
    conn_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    contact TEXT NOT NULL,
    wa_user_id TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL DEFAULT '',
    mode TEXT NOT NULL DEFAULT 'ai',
    human_at REAL NOT NULL DEFAULT 0,
    needs_human TEXT NOT NULL DEFAULT '',
    stopped INTEGER NOT NULL DEFAULT 0,
    unread INTEGER NOT NULL DEFAULT 0,
    lead_name TEXT NOT NULL DEFAULT '',
    lead_need TEXT NOT NULL DEFAULT '',
    lead_contact TEXT NOT NULL DEFAULT '',
    lead_at REAL NOT NULL DEFAULT 0,
    last_in_at REAL NOT NULL DEFAULT 0,
    last_at REAL NOT NULL DEFAULT 0,
    busy_until REAL NOT NULL DEFAULT 0,
    answered_id INTEGER NOT NULL DEFAULT 0,
    UNIQUE (conn_id, contact)
);
CREATE TABLE IF NOT EXISTS wa_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id TEXT NOT NULL,
    wamid TEXT UNIQUE,
    direction TEXT NOT NULL,
    author TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'text',
    body TEXT NOT NULL DEFAULT '',
    media_id TEXT,
    button TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT '',
    created_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS wa_messages_chat ON wa_messages (chat_id, id);
CREATE TABLE IF NOT EXISTS wa_pending (
    chat_id TEXT PRIMARY KEY,
    nonce TEXT NOT NULL,
    action TEXT NOT NULL,
    expires_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS webhook_events (
    id TEXT PRIMARY KEY,
    payload TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new',
    tries INTEGER NOT NULL DEFAULT 0,
    claimed_at REAL NOT NULL DEFAULT 0,
    created_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS comment_rules (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    conn_id TEXT NOT NULL,
    name TEXT NOT NULL,
    media_id TEXT NOT NULL DEFAULT '',
    keywords TEXT NOT NULL DEFAULT '[]',
    public_replies TEXT NOT NULL DEFAULT '[]',
    ai_reply INTEGER NOT NULL DEFAULT 0,
    dm_text TEXT NOT NULL DEFAULT '',
    link TEXT NOT NULL DEFAULT '',
    follow_gate INTEGER NOT NULL DEFAULT 0,
    gate_text TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS wa_links (
    user_id TEXT PRIMARY KEY,
    contact TEXT NOT NULL UNIQUE,
    linked_at REAL NOT NULL,
    ideas_days INTEGER NOT NULL DEFAULT 7,
    last_ideas_at REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS wa_user_codes (
    code TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS drive_watches (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    source_id TEXT NOT NULL,
    folder_id TEXT NOT NULL,
    folder_name TEXT NOT NULL DEFAULT '',
    targets TEXT NOT NULL DEFAULT '[]',
    enabled INTEGER NOT NULL DEFAULT 1,
    next_scan_at REAL NOT NULL DEFAULT 0,
    last_result TEXT NOT NULL DEFAULT '',
    created_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS video_jobs (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    watch_id TEXT NOT NULL,
    folder_id TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    video_file_id TEXT NOT NULL DEFAULT '',
    video_name TEXT NOT NULL DEFAULT '',
    video_size INTEGER NOT NULL DEFAULT 0,
    stable_since REAL NOT NULL DEFAULT 0,
    script_file_id TEXT NOT NULL DEFAULT '',
    thumb_file_id TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'arriving',
    media_id TEXT NOT NULL DEFAULT '',
    thumb_media_id TEXT NOT NULL DEFAULT '',
    script TEXT NOT NULL DEFAULT '',
    script_source TEXT NOT NULL DEFAULT '',
    suggestion TEXT NOT NULL DEFAULT '{}',
    post_id TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    notified_at REAL NOT NULL DEFAULT 0,
    created_at REAL NOT NULL,
    updated_at REAL NOT NULL,
    UNIQUE (watch_id, folder_id)
);
CREATE TABLE IF NOT EXISTS comment_events (
    id TEXT PRIMARY KEY,
    rule_id TEXT NOT NULL,
    conn_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    comment_id TEXT NOT NULL,
    user_id TEXT NOT NULL DEFAULT '',
    username TEXT NOT NULL DEFAULT '',
    igsid TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'new',
    checks INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    created_at REAL NOT NULL,
    UNIQUE (conn_id, comment_id)
);
"""

# Columns added to the pre-existing publish_posts table.
POST_COLUMNS = {"owner_id": "TEXT", "target_ids": "TEXT", "error": "TEXT", "options": "TEXT"}
USER_COLUMNS = {"google_sub": "TEXT", "activation_hash": "TEXT"}
AI_KEY_COLUMNS = {"is_default": "INTEGER NOT NULL DEFAULT 0"}
# skills stays NULL until the owner saves, so a number starts with the default skills.
AGENT_COLUMNS = {"instructions": "TEXT NOT NULL DEFAULT ''", "skills": "TEXT", "manager_skills": "TEXT",
                 # 1 = the shared OmniStudio number every user chats with about their own videos
                 "platform": "INTEGER NOT NULL DEFAULT 0"}


def init_hub_db() -> None:
    with db_session() as conn:
        conn.executescript(SCHEMA)
        for table, columns in (("publish_posts", POST_COLUMNS), ("users", USER_COLUMNS), ("user_ai_keys", AI_KEY_COLUMNS),
                               ("wa_agents", AGENT_COLUMNS)):
            existing = {r[1] for r in conn.execute(f"PRAGMA table_info({table})")}
            for column, kind in columns.items():
                if column not in existing:
                    try:
                        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {kind}")
                    except Exception as exc:  # another worker added it first
                        if not any(w in str(exc).lower() for w in ("duplicate column", "already exists")):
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
