"""Social Hub: connections, cloud files, media, posts and automations. Everything is per user."""
import httpx
import json
import time
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from auth import get_current_user_or_token
from hub import cloud, comments, connections, engine, media, oauth, publishers, whatsapp
from hub.db import audit, row, rows, run

router = APIRouter(prefix="/api/social", tags=["Social Hub"])


def current_user(identity: dict = Depends(get_current_user_or_token)) -> dict:
    if not identity.get("user_id"):
        raise HTTPException(status_code=400, detail="Sign in with a user account.")
    return identity


def _need(user: dict, permission: str) -> None:
    if "*" not in user["permissions"] and permission not in user["permissions"]:
        raise HTTPException(status_code=403, detail="The admin has not allowed this for your account.")


def _cloud_conn(conn_id: str, user: dict) -> dict:
    conn = connections.get(conn_id, user["user_id"])
    if not conn or conn["kind"] != "cloud":
        raise HTTPException(status_code=404, detail="Cloud account not found")
    return conn


def _friendly(action):
    """Turn provider / storage errors into a readable 400."""
    try:
        return action()
    except (oauth.ConnectError, media.MediaError, publishers.PublishError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Could not reach the provider: {str(exc)[:200]}")


class S3Request(BaseModel):
    name: str = Field(default="", max_length=80)
    access_key: str = Field(min_length=3, max_length=200)
    secret_key: str = Field(min_length=3, max_length=200)
    bucket: str = Field(min_length=3, max_length=100)
    region: str = Field(default="", max_length=50)
    endpoint: str = Field(default="", max_length=300)


class ImportRequest(BaseModel):
    file_id: str = Field(min_length=1, max_length=1024)


class PostRequest(BaseModel):
    title: str = Field(default="", max_length=200)
    text: str = Field(default="", max_length=5000)
    media_id: str | None = None
    targets: list[str] = Field(default_factory=list, max_length=20)
    scheduled_at: datetime | None = None
    youtube_privacy: str = Field(default="public", pattern="^(public|unlisted|private)$")
    options: dict[str, dict[str, str | bool]] = Field(default_factory=dict)
    mode: str = Field(default="publish", pattern="^(publish|draft|queue)$")


class BulkRequest(BaseModel):
    media_ids: list[str] = Field(min_length=1, max_length=50)
    targets: list[str] = Field(min_length=1, max_length=20)
    caption: str = Field(default="{filename}", max_length=5000)


class Slot(BaseModel):
    weekday: int = Field(ge=0, le=6)
    time: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")


class SlotsRequest(BaseModel):
    slots: list[Slot] = Field(max_length=70)
    tz: str = Field(default="Asia/Kolkata", max_length=60)


class SnippetRequest(BaseModel):
    kind: str = Field(pattern="^(caption|hashtags)$")
    name: str = Field(min_length=1, max_length=60)
    body: str = Field(min_length=1, max_length=3000)


class AutomationRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    source_id: str
    folder: str = Field(default="", max_length=1024)
    targets: list[str] = Field(min_length=1, max_length=20)
    caption: str = Field(default="{filename}", max_length=2000)
    every_hours: float = Field(ge=1, le=720)


class ToggleRequest(BaseModel):
    enabled: bool


# ---------------------------------------------------------------- connections
@router.get("/connections")
def list_connections(user: dict = Depends(current_user)):
    return {"connections": connections.listing(user["user_id"]), "available": oauth.availability()}


@router.get("/connections/{conn_id}/metrics")
def channel_metrics(conn_id: str, user: dict = Depends(current_user)):
    _need(user, "social.analytics")
    conn = connections.get(conn_id, user["user_id"])
    if not conn or conn["kind"] != "social":
        raise HTTPException(status_code=404, detail="Channel not found.")
    platform = conn["platform"]
    if platform == "linkedin":
        return {"metrics": {}}
    try:
        token = oauth.access_token(conn)
        with httpx.Client(timeout=15) as client:
            headers = {"Authorization": f"Bearer {token}"}
            if platform == "youtube":
                result = client.get("https://www.googleapis.com/youtube/v3/channels",
                                    params={"part":"statistics","id":conn["external_id"]}, headers=headers)
                stats = result.raise_for_status().json()["items"][0]["statistics"]
                labels = {"subscriberCount":"Subscribers","viewCount":"Views","videoCount":"Videos"}
                if stats.get("hiddenSubscriberCount"):
                    labels.pop("subscriberCount")
            else:
                ig = platform == "instagram"
                graph = oauth.instagram_graph(conn) if ig else oauth.GRAPH
                labels = {"followers_count":"Followers","follows_count":"Following","media_count":"Posts"} if ig else {
                    "followers_count":"Followers","fan_count":"Page likes"}
                result = client.get(f"{graph}/{conn['external_id']}", params={"fields":",".join(labels)}, headers=headers)
                stats = result.raise_for_status().json()
        return {"metrics": {label:int(stats[k]) for k,label in labels.items() if stats.get(k) is not None}}
    except (httpx.HTTPError, oauth.ConnectError, ValueError, KeyError, IndexError, TypeError):
        raise HTTPException(status_code=502, detail="Live metrics unavailable. Check channel access or reconnect.") from None


@router.post("/connect/{target}")
def connect(target: str, request: Request, response: Response, user: dict = Depends(current_user)):
    if target == "login" or target not in oauth.TARGETS:
        raise HTTPException(status_code=404, detail="Unknown platform")
    _need(user, "cloud.connect" if target in connections.CLOUD_PLATFORMS else "social.connect")
    url, state = _friendly(lambda: oauth.start(user["user_id"], target))
    # Binds the callback to this browser, so a link cannot be passed to someone else.
    secure = request.headers.get("x-forwarded-proto", request.url.scheme) == "https"
    response.set_cookie(f"oauth_{state[:16]}", state, max_age=600, httponly=True, secure=secure,
                        samesite="lax", path="/api/oauth")
    return {"url": url}


@router.post("/connect-s3")
def connect_s3(payload: S3Request, user: dict = Depends(current_user)):
    _need(user, "cloud.connect")
    secrets = payload.model_dump(exclude={"name"})
    _friendly(lambda: cloud.s3_client(secrets).list_objects_v2(Bucket=payload.bucket, MaxKeys=1))
    conn_id = connections.save(user["user_id"], "s3", f"{payload.endpoint}|{payload.bucket}",
                               payload.name or payload.bucket, secrets)
    audit(user["email"], "connection.s3", conn_id)
    return {"id": conn_id}


@router.delete("/connections/{conn_id}")
def disconnect(conn_id: str, user: dict = Depends(current_user)):
    conn = connections.get(conn_id, user["user_id"])
    if not conn:
        raise HTTPException(status_code=404, detail="Connection not found")
    if conn["platform"] == "whatsapp":
        whatsapp.remove(conn)
    else:
        oauth.revoke_google(conn)
        connections.delete(conn_id, user["user_id"])
        comments.forget(conn_id)
    run("UPDATE automations SET enabled = 0, last_result = 'Cloud account disconnected' "
        "WHERE source_id = ? AND owner_id = ?", (conn_id, user["user_id"]))
    audit(user["email"], "connection.removed", conn_id)
    return {"success": True}


# ---------------------------------------------------------------- cloud + media
@router.get("/cloud/{conn_id}/files")
def cloud_files(conn_id: str, folder: str = "", user: dict = Depends(current_user)):
    conn = _cloud_conn(conn_id, user)
    return {"items": _friendly(lambda: cloud.list_folder(conn, folder))}


@router.get("/cloud/{conn_id}/picker")
def cloud_picker(conn_id: str, user: dict = Depends(current_user)):
    """A short-lived token for the owner's own Drive, so their browser can open Google Picker."""
    conn = _cloud_conn(conn_id, user)
    if conn["platform"] != "gdrive":
        raise HTTPException(status_code=400, detail="Only Google Drive uses the picker.")
    return _friendly(lambda: cloud.picker_session(conn))


@router.post("/cloud/{conn_id}/import")
def cloud_import(conn_id: str, payload: ImportRequest, user: dict = Depends(current_user)):
    conn = _cloud_conn(conn_id, user)
    return _friendly(lambda: cloud.download(conn, payload.file_id, user["user_id"]))


@router.get("/media")
def list_media(user: dict = Depends(current_user)):
    return {"media": media.listing(user["user_id"]), "used": media.used_bytes(user["user_id"]),
            "limit": media.MAX_USER_BYTES}


@router.post("/media")
def upload_media(file: UploadFile = File(...), user: dict = Depends(current_user)):
    chunks = iter(lambda: file.file.read(1024 * 1024), b"")
    return _friendly(lambda: media.store(user["user_id"], file.filename or "upload", chunks))


@router.get("/media/{media_id}/file")
def media_file(media_id: str, user: dict = Depends(current_user)):
    record = media.get(media_id, user["user_id"])
    if not record or not Path(record["path"]).is_file():
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(record["path"], media_type=record["mime"], headers={"Referrer-Policy": "no-referrer"})


@router.delete("/media/{media_id}")
def delete_media(media_id: str, user: dict = Depends(current_user)):
    pending = rows("SELECT media_urls FROM publish_posts WHERE owner_id = ? "
                   "AND status NOT IN ('published','cancelled')", (user["user_id"],))
    if any(media_id in json.loads(p["media_urls"] or "[]") for p in pending):
        raise HTTPException(status_code=409, detail="A saved post still uses this file. Remove it from that post first.")
    if not media.delete(media_id, user["user_id"]):
        raise HTTPException(status_code=404, detail="File not found")
    return {"success": True}


# ---------------------------------------------------------------- posts
def _post_view(post: dict) -> dict:
    return {
        "id": post["id"], "title": post["title"], "text": post["content"], "status": post["status"],
        "scheduled_at": post["scheduled_at"], "published_at": post["published_at"], "error": post["error"],
        "platforms": json.loads(post["platforms"] or "[]"), "targets": json.loads(post["target_ids"] or "[]"),
        "media_id": (json.loads(post["media_urls"] or "[]") or [None])[0],
        "options": json.loads(post["options"] or "{}"),
    }


def _own_post(post_id: str, user: dict) -> dict:
    post = row("SELECT * FROM publish_posts WHERE id = ? AND owner_id = ?", (post_id, user["user_id"]))
    if not post:
        raise HTTPException(status_code=404, detail="Post not found")
    return post


def _next_free_slot(user_id: str) -> str:
    """The first queue time in the next 60 days that has no post yet."""
    slots = rows("SELECT weekday, time, tz FROM queue_slots WHERE user_id = ?", (user_id,))
    if not slots:
        raise HTTPException(status_code=400, detail="Set your posting times first (Queue tab).")
    zone = ZoneInfo(slots[0]["tz"])
    taken = set()
    for post in rows("SELECT scheduled_at FROM publish_posts WHERE owner_id = ? AND status = 'scheduled'", (user_id,)):
        try:
            taken.add(datetime.fromisoformat(str(post["scheduled_at"])).astimezone(zone).strftime("%Y-%m-%d %H:%M"))
        except ValueError:
            pass
    now = datetime.now(zone)
    for offset in range(60):
        day = now + timedelta(days=offset)
        for slot in sorted(s["time"] for s in slots if s["weekday"] == day.weekday()):
            hour, minute = map(int, slot.split(":"))
            when = day.replace(hour=hour, minute=minute, second=0, microsecond=0)
            if when > now and when.strftime("%Y-%m-%d %H:%M") not in taken:
                return when.isoformat()
    raise HTTPException(status_code=400, detail="Your queue is full for the next 60 days.")


def _server_time(value: datetime | None) -> str | None:
    return value.astimezone().isoformat() if value else None


def _check_options(payload: PostRequest) -> dict:
    options = {k: v for k, v in payload.options.items() if k in ("youtube", "instagram", "facebook", "linkedin")}
    if len(json.dumps(options)) > 20000:
        raise HTTPException(status_code=400, detail="Post options are too large.")
    return {**options, "youtube_privacy": payload.youtube_privacy}


@router.get("/posts")
def list_posts(user: dict = Depends(current_user)):
    found = rows("SELECT * FROM publish_posts WHERE owner_id = ? ORDER BY scheduled_at DESC LIMIT 500", (user["user_id"],))
    return {"posts": [_post_view(p) for p in found]}


@router.get("/report")
def publishing_report(user: dict = Depends(current_user)):
    _need(user, "social.report")
    totals = rows(
        "SELECT status, COUNT(*) AS total FROM publish_posts WHERE owner_id = ? GROUP BY status",
        (user["user_id"],),
    )
    return {"counts": {item["status"]: item["total"] for item in totals}}


@router.post("/posts")
def create_post(payload: PostRequest, background: BackgroundTasks, user: dict = Depends(current_user)):
    draft = payload.mode == "draft"
    if not draft and not payload.text.strip() and not payload.media_id:
        raise HTTPException(status_code=400, detail="Write a caption or choose a file.")
    options = _check_options(payload)
    when = _next_free_slot(user["user_id"]) if payload.mode == "queue" else _server_time(payload.scheduled_at)
    post_id = _friendly(lambda: engine.create_post(
        user["user_id"], payload.title, payload.text, payload.media_id, payload.targets, when, options,
        "draft" if draft else "scheduled"))
    if not when and not draft:
        background.add_task(engine.publish_post, post_id)
    return {"post": _post_view(_own_post(post_id, user))}


@router.put("/posts/{post_id}")
def edit_post(post_id: str, payload: PostRequest, background: BackgroundTasks, user: dict = Depends(current_user)):
    old = _own_post(post_id, user)
    if old["status"] not in ("draft", "scheduled", "failed"):
        raise HTTPException(status_code=400, detail="This post can no longer be edited.")
    result = create_post(payload, background, user)
    run("DELETE FROM publish_posts WHERE id = ? AND status IN ('draft', 'scheduled', 'failed')", (post_id,))
    return result


@router.post("/posts/bulk")
def bulk_schedule(payload: BulkRequest, user: dict = Depends(current_user)):
    """One post per file, each in the next free queue time."""
    records = [media.get(m, user["user_id"]) for m in payload.media_ids]
    if not all(records):
        raise HTTPException(status_code=404, detail="One of the files no longer exists.")
    created = 0
    for record in records:
        title = Path(record["name"]).stem.replace("_", " ").replace("-", " ")
        when = _next_free_slot(user["user_id"])
        _friendly(lambda: engine.create_post(user["user_id"], title, payload.caption.replace("{filename}", title),
                                             record["id"], payload.targets, when))
        created += 1
    return {"created": created}


# ---------------------------------------------------------------- queue + saved captions
@router.get("/queue")
def get_queue(user: dict = Depends(current_user)):
    slots = rows("SELECT weekday, time, tz FROM queue_slots WHERE user_id = ? ORDER BY weekday, time", (user["user_id"],))
    return {"slots": [{"weekday": s["weekday"], "time": s["time"]} for s in slots],
            "tz": slots[0]["tz"] if slots else ""}


@router.put("/queue")
def put_queue(payload: SlotsRequest, user: dict = Depends(current_user)):
    try:
        ZoneInfo(payload.tz)
    except Exception:
        raise HTTPException(status_code=400, detail="Unknown time zone")
    run("DELETE FROM queue_slots WHERE user_id = ?", (user["user_id"],))
    for slot in payload.slots:
        run("INSERT OR IGNORE INTO queue_slots (user_id, weekday, time, tz) VALUES (?, ?, ?, ?)",
            (user["user_id"], slot.weekday, slot.time, payload.tz))
    return {"success": True}


@router.get("/snippets")
def list_snippets(user: dict = Depends(current_user)):
    return {"snippets": rows("SELECT id, kind, name, body FROM snippets WHERE owner_id = ? ORDER BY name", (user["user_id"],))}


@router.post("/snippets")
def add_snippet(payload: SnippetRequest, user: dict = Depends(current_user)):
    snippet_id = f"snp_{uuid.uuid4().hex[:10]}"
    run("INSERT INTO snippets (id, owner_id, kind, name, body) VALUES (?, ?, ?, ?, ?)",
        (snippet_id, user["user_id"], payload.kind, payload.name, payload.body))
    return {"id": snippet_id}


@router.delete("/snippets/{snippet_id}")
def delete_snippet(snippet_id: str, user: dict = Depends(current_user)):
    run("DELETE FROM snippets WHERE id = ? AND owner_id = ?", (snippet_id, user["user_id"]))
    return {"success": True}


@router.post("/posts/{post_id}/retry")
def retry_post(post_id: str, background: BackgroundTasks, user: dict = Depends(current_user)):
    if _own_post(post_id, user)["status"] not in ("failed", "partial"):
        raise HTTPException(status_code=400, detail="Only failed posts can be retried.")
    background.add_task(engine.publish_post, post_id)
    return {"success": True}


@router.delete("/posts/{post_id}")
def delete_post(post_id: str, user: dict = Depends(current_user)):
    if _own_post(post_id, user)["status"] == "publishing":
        raise HTTPException(status_code=400, detail="This post is publishing right now.")
    run("DELETE FROM publish_posts WHERE id = ?", (post_id,))
    return {"success": True, "note": "Removed from this list only; live posts stay on the platform."}


# ---------------------------------------------------------------- automations
def _own_rule(rule_id: str, user: dict) -> dict:
    rule = row("SELECT * FROM automations WHERE id = ? AND owner_id = ?", (rule_id, user["user_id"]))
    if not rule:
        raise HTTPException(status_code=404, detail="Automation not found")
    return rule


@router.get("/automations")
def list_automations(user: dict = Depends(current_user)):
    found = rows("SELECT * FROM automations WHERE owner_id = ? ORDER BY created_at DESC", (user["user_id"],))
    for rule in found:
        rule["targets"] = json.loads(rule["targets"])
    return {"automations": found}


@router.post("/automations")
def create_automation(payload: AutomationRequest, user: dict = Depends(current_user)):
    _cloud_conn(payload.source_id, user)
    for target in payload.targets:
        conn = connections.get(target, user["user_id"])
        if not conn or conn["kind"] != "social":
            raise HTTPException(status_code=400, detail="One of the selected accounts is not connected.")
    rule_id = f"aut_{uuid.uuid4().hex[:12]}"
    run("INSERT INTO automations (id, owner_id, name, source_id, folder, targets, caption, every_hours, next_run_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (rule_id, user["user_id"], payload.name, payload.source_id, payload.folder, json.dumps(payload.targets),
         payload.caption, payload.every_hours, time.time()))
    audit(user["email"], "automation.created", rule_id)
    return {"id": rule_id}


@router.patch("/automations/{rule_id}")
def toggle_automation(rule_id: str, payload: ToggleRequest, user: dict = Depends(current_user)):
    _own_rule(rule_id, user)
    run("UPDATE automations SET enabled = ?, next_run_at = ? WHERE id = ?", (int(payload.enabled), time.time(), rule_id))
    return {"success": True}


@router.delete("/automations/{rule_id}")
def delete_automation(rule_id: str, user: dict = Depends(current_user)):
    _own_rule(rule_id, user)
    run("DELETE FROM automation_seen WHERE automation_id = ?", (rule_id,))
    run("DELETE FROM automations WHERE id = ?", (rule_id,))
    return {"success": True}
