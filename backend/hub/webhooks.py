"""Meta webhook deliveries: check the signature, store once, work later, retry if a worker died."""
import hashlib
import hmac
import json
import logging
import time

from hub import comments, whatsapp
from hub.db import row, rows, run
from hub.integrations import get_config

logger = logging.getLogger("omnistudio.webhooks")

MAX_TRIES = 3
STUCK_AFTER = 20 * 60


def signed_by_us(body: bytes, header: str) -> bool:
    given = header.removeprefix("sha256=")
    secrets = {get_config(app).get("client_secret") for app in ("whatsapp", "instagram", "meta")} - {None, ""}
    return any(hmac.compare_digest(hmac.new(s.encode(), body, hashlib.sha256).hexdigest(), given) for s in secrets)


def keep(body: bytes) -> str | None:
    """Store a delivery. None when Meta sent the same one before."""
    event_id = hashlib.sha256(body).hexdigest()
    added = run("INSERT OR IGNORE INTO webhook_events (id, payload, created_at) VALUES (?, ?, ?)",
                (event_id, body.decode("utf-8", "replace"), time.time()))
    return event_id if added else None


def process(event_id: str) -> None:
    now = time.time()
    if not run("UPDATE webhook_events SET status = 'working', claimed_at = ?, tries = tries + 1 WHERE id = ? AND tries < ? "
               "AND (status = 'new' OR (status = 'working' AND claimed_at < ?))", (now, event_id, MAX_TRIES, now - STUCK_AFTER)):
        return
    try:
        payload = json.loads(row("SELECT payload FROM webhook_events WHERE id = ?", (event_id,))["payload"])
        if payload.get("object") == "whatsapp_business_account":
            whatsapp.handle(payload)
        elif payload.get("object") == "instagram":
            comments.handle(payload)
        # the text of chats is not kept twice
        run("UPDATE webhook_events SET status = 'done', payload = '' WHERE id = ?", (event_id,))
    except Exception:
        logger.exception("Webhook event failed")
        run("UPDATE webhook_events SET status = CASE WHEN tries >= ? THEN 'failed' ELSE 'new' END WHERE id = ?", (MAX_TRIES, event_id))


def tick() -> int:
    """Scheduler pass: pick up what a restart left behind."""
    now = time.time()
    waiting = rows("SELECT id FROM webhook_events WHERE tries < ? AND ((status = 'new' AND created_at < ?) OR "
                   "(status = 'working' AND claimed_at < ?)) ORDER BY created_at LIMIT 20", (MAX_TRIES, now - 60, now - STUCK_AFTER))
    for event in waiting:
        process(event["id"])
    run("DELETE FROM webhook_events WHERE created_at < ?", (now - 7 * 86400,))
    return len(waiting)
