"""Turns publish_posts rows and automation rules into real platform posts."""
import json
import logging
import time
import uuid
from datetime import datetime
from pathlib import Path

from hub import cloud, connections, media, oauth, publishers, webhooks
from hub.db import row, rows, run
from hub.permissions import allows, effective_permissions
from hub.users import get_user
from path_utils import safe_resolve_output_path

logger = logging.getLogger("omnistudio.engine")

# ids used by the older Publish Studio -> connection platform
LEGACY_PLATFORMS = {"facebook_pages": "facebook", "linkedin_personal": "linkedin",
                    "youtube_shorts": "youtube", "youtube_videos": "youtube"}
VIDEO_SUFFIXES = {".mp4", ".mov", ".webm"}


def resolve_media(reference: str, owner_id: str) -> Path:
    """A Social Hub media id, or (old Publish Studio) an /outputs/<type>/<file> URL."""
    if reference.startswith("med_"):
        record = media.get(reference, owner_id)
        if not record:
            raise publishers.PublishError("The media file no longer exists.")
        return Path(record["path"])
    for kind in ("images", "videos", "final", "publish"):
        if f"/outputs/{kind}/" in reference:
            return safe_resolve_output_path(reference.split(f"/outputs/{kind}/", 1)[1], kind, must_exist=True)
    raise publishers.PublishError("Unsupported media reference.")


def create_post(owner_id: str, title: str, text: str, media_id: str | None, target_ids: list[str],
                scheduled_at: str | None, options: dict | None = None, status: str = "scheduled") -> str:
    if not target_ids and status != "draft":
        raise publishers.PublishError("Select at least one account.")
    platforms = []
    for target in target_ids:
        conn = connections.get(target, owner_id)
        if not conn or conn["kind"] != "social":
            raise publishers.PublishError("One of the selected accounts is not connected.")
        platforms.append(conn["platform"])
    record = media.get(media_id, owner_id) if media_id else None
    if media_id and not record:
        raise publishers.PublishError("The media file no longer exists.")
    post_id = f"post_{uuid.uuid4().hex[:10]}"
    kind = "video" if record and record["mime"].startswith("video") else "image" if record else "text"
    run("INSERT INTO publish_posts (id, title, content, media_urls, media_type, platforms, status, scheduled_at, "
        "status_by_platform, platform_post_ids, approval_status, workspace_id, owner_id, target_ids, options) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, '{}', '{}', 'approved', 'hub', ?, ?, ?)",
        (post_id, title or text[:60] or "Post", text, json.dumps([media_id] if media_id else []), kind,
         json.dumps(platforms), status, scheduled_at or datetime.now().astimezone().isoformat(), owner_id,
         json.dumps(target_ids), json.dumps(options or {})))
    return post_id


def _targets(post: dict) -> list[dict]:
    owner = post["owner_id"]
    if post["target_ids"]:
        ids = json.loads(post["target_ids"])
    else:  # old Publish Studio posts name platforms, not accounts
        ids = []
        for platform in json.loads(post["platforms"] or "[]"):
            match = row("SELECT id FROM connections WHERE owner_id = ? AND platform = ? ORDER BY created_at LIMIT 1",
                        (owner, LEGACY_PLATFORMS.get(platform, platform)))
            ids.append(match["id"] if match else f"missing:{platform}")
    return [{"id": i, "conn": None if i.startswith("missing:") else connections.get(i, owner)} for i in ids]


def publish_post(post_id: str) -> None:
    """Claim then publish. The claim makes it safe with several workers and schedulers."""
    if not run("UPDATE publish_posts SET status = 'publishing', updated_at = CURRENT_TIMESTAMP "
               "WHERE id = ? AND status IN ('scheduled', 'draft', 'failed', 'partial', 'pending_review')", (post_id,)):
        return
    post = row("SELECT * FROM publish_posts WHERE id = ?", (post_id,))
    if not post["owner_id"]:  # created by the old (admin-only) Publish Studio
        admin = row("SELECT id FROM users WHERE role = 'admin' AND status = 'active' ORDER BY created_at LIMIT 1")
        post["owner_id"] = admin["id"] if admin else ""
        run("UPDATE publish_posts SET owner_id = ? WHERE id = ?", (post["owner_id"] or None, post_id))
    results: dict = json.loads(post["status_by_platform"] or "{}")
    ids: dict = json.loads(post["platform_post_ids"] or "{}")
    errors: list[str] = []
    warnings: list[str] = []
    try:
        references = json.loads(post["media_urls"] or "[]")
        file = resolve_media(references[0], post["owner_id"]) if references else None
        targets = _targets(post)
        if not targets:
            errors.append("No accounts were selected.")
        for target in targets:
            conn = target["conn"]
            key = target["id"]
            if ids.get(key):
                continue  # already posted: a retry must never duplicate it
            if not conn:
                errors.append(f"{key.removeprefix('missing:')}: no connected account")
                results[key] = "failed"
                continue
            try:
                options = json.loads(post["options"] or "{}")
                ids[key] = publishers.publish(
                    conn, post["title"], post["content"] or "", file,
                    bool(file) and file.suffix.lower() in VIDEO_SUFFIXES, options)
                results[key] = "published"
                warnings += options.get("_warnings", [])
            except Exception as exc:
                logger.warning("Publish failed post=%s platform=%s: %s", post_id, conn["platform"], exc)
                results[key] = "failed"
                errors.append(f"{conn['name']} ({conn['platform']}): {str(exc)[:300]}")
    except Exception as exc:
        errors.append(str(getattr(exc, "detail", exc))[:300])
    status = "published" if not errors else "partial" if ids else "failed"
    run("UPDATE publish_posts SET status = ?, status_by_platform = ?, platform_post_ids = ?, error = ?, "
        "published_at = CASE WHEN ? IN ('published', 'partial') THEN ? ELSE published_at END, "
        "updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (status, json.dumps(results), json.dumps(ids), "\n".join(errors + warnings) or None, status,
         datetime.now().isoformat(), post_id))
    if "_report_to" in (post["options"] or ""):  # made on WhatsApp: tell the manager how it went
        try:
            from hub import wa_agent  # wa_agent imports this module
            wa_agent.report_published(post, status, errors)
        except Exception as exc:
            logger.warning("Publish report for post=%s failed: %s", post_id, exc)


def due_post_ids() -> list[str]:
    now = datetime.now().astimezone()
    due = []
    for post in rows("SELECT id, scheduled_at FROM publish_posts WHERE status = 'scheduled'"):
        try:
            when = datetime.fromisoformat(str(post["scheduled_at"] or now.isoformat()).replace("Z", "+00:00"))
        except ValueError:
            continue
        if (when if when.tzinfo else when.astimezone()) <= now:
            due.append(post["id"])
    return due


def fail_stuck_posts() -> None:
    """A restart mid-upload leaves 'publishing'. Do not auto-retry: it may already be live."""
    run("UPDATE publish_posts SET status = 'failed', error = 'Interrupted while publishing. Check the platform before retrying.' "
        "WHERE status = 'publishing' AND updated_at < datetime('now', '-45 minutes')")


def run_automation(rule: dict) -> str:
    """Post the oldest not-yet-posted file from the watched cloud folder."""
    source = connections.get(rule["source_id"], rule["owner_id"])
    if not source:
        return "The cloud account was disconnected."
    seen = {r["file_id"] for r in rows("SELECT file_id FROM automation_seen WHERE automation_id = ?", (rule["id"],))}
    pending = [f for f in cloud.list_folder(source, rule["folder"]) if not f["folder"] and f["id"] not in seen]
    if not pending:
        return "No new files in the folder."
    item = pending[0]
    # mark first: a bad file is skipped rather than retried forever
    run("INSERT OR IGNORE INTO automation_seen (automation_id, file_id) VALUES (?, ?)", (rule["id"], item["id"]))
    stored = cloud.download(source, item["id"], rule["owner_id"])
    title = Path(item["name"]).stem.replace("_", " ").replace("-", " ")
    text = (rule["caption"] or "{filename}").replace("{filename}", title)
    post_id = create_post(rule["owner_id"], title, text, stored["id"], json.loads(rule["targets"]), None)
    publish_post(post_id)
    post = row("SELECT status, error FROM publish_posts WHERE id = ?", (post_id,))
    return f"{item['name']}: {post['status']}" + (f" - {post['error']}" if post["error"] else "")


def due_automations() -> list[dict]:
    claimed = []
    for rule in rows("SELECT a.* FROM automations a JOIN users u ON u.id = a.owner_id "
                     "WHERE a.enabled = 1 AND u.status = 'active' AND a.next_run_at <= ?", (time.time(),)):
        if run("UPDATE automations SET next_run_at = ? WHERE id = ? AND next_run_at = ?",
               (time.time() + rule["every_hours"] * 3600, rule["id"], rule["next_run_at"])):
            claimed.append(rule)
    return claimed


def _may_publish(owner_id: str) -> bool:
    owner = get_user(owner_id)
    return bool(owner) and owner["status"] == "active" and allows(effective_permissions(owner), "social.publish")


def tick() -> int:
    """One scheduler pass (blocking; call from a thread)."""
    fail_stuck_posts()
    done = webhooks.tick()
    try:
        from hub import drive_jobs  # imports the WhatsApp side, which imports this module
        done += drive_jobs.tick()
    except Exception as exc:
        logger.warning("Drive videos pass failed: %s", exc)
    oauth.keep_instagram_alive()
    for post_id in due_post_ids():
        owner_id = row("SELECT owner_id FROM publish_posts WHERE id = ?", (post_id,))["owner_id"]
        if owner_id and not _may_publish(owner_id):
            run("UPDATE publish_posts SET status = 'failed', error = 'Owner account is not allowed to publish.' "
                "WHERE id = ?", (post_id,))
            continue
        publish_post(post_id)
        done += 1
    for rule in due_automations():
        if not _may_publish(rule["owner_id"]):
            continue
        try:
            result = run_automation(rule)
        except Exception as exc:
            logger.warning("Automation %s failed: %s", rule["id"], exc)
            result = f"Error: {str(exc)[:300]}"
        run("UPDATE automations SET last_result = ? WHERE id = ?", (result, rule["id"]))
        done += 1
    return done
