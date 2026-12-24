"""Connected accounts: encrypted tokens, one row per account per user."""
import json
import time
import uuid

from hub.db import row, rows, run
from services.encryption_service import decrypt_secret, encrypt_secret

SOCIAL_PLATFORMS = {"youtube", "facebook", "instagram", "linkedin"}
CLOUD_PLATFORMS = {"gdrive", "onedrive", "s3"}
MESSAGING_PLATFORMS = {"whatsapp"}  # never offered as a place to publish posts


def save(owner_id: str, platform: str, external_id: str, name: str, secrets: dict, expires_at: float | None = None) -> str:
    blob = encrypt_secret(json.dumps(secrets))
    kind = "cloud" if platform in CLOUD_PLATFORMS else "messaging" if platform in MESSAGING_PLATFORMS else "social"
    existing = row("SELECT id FROM connections WHERE owner_id = ? AND platform = ? AND external_id = ?",
                   (owner_id, platform, external_id))
    if existing:
        run("UPDATE connections SET name = ?, secrets = ?, expires_at = ?, status = 'connected' WHERE id = ?",
            (name, blob, expires_at, existing["id"]))
        return existing["id"]
    conn_id = f"con_{uuid.uuid4().hex[:12]}"
    run("INSERT INTO connections (id, owner_id, platform, kind, external_id, name, secrets, expires_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (conn_id, owner_id, platform, kind, external_id, name, blob, expires_at))
    return conn_id


def listing(owner_id: str) -> list[dict]:
    """Never includes tokens."""
    found = rows("SELECT id, platform, kind, name, status, expires_at, created_at FROM connections "
                 "WHERE owner_id = ? ORDER BY created_at", (owner_id,))
    for item in found:
        # Google and Microsoft refresh themselves; Meta and LinkedIn need a reconnect.
        if item["expires_at"] and item["expires_at"] < time.time() and item["platform"] in ("facebook", "instagram", "linkedin", "whatsapp"):
            item["status"] = "expired"
    return found


def get(conn_id: str, owner_id: str) -> dict | None:
    record = row("SELECT * FROM connections WHERE id = ? AND owner_id = ?", (conn_id, owner_id))
    if record:
        record["secrets"] = json.loads(decrypt_secret(record["secrets"]))
    return record


def update_secrets(conn_id: str, secrets: dict, expires_at: float | None) -> None:
    run("UPDATE connections SET secrets = ?, expires_at = ? WHERE id = ?",
        (encrypt_secret(json.dumps(secrets)), expires_at, conn_id))


def delete(conn_id: str, owner_id: str) -> bool:
    return run("DELETE FROM connections WHERE id = ? AND owner_id = ?", (conn_id, owner_id)) > 0
