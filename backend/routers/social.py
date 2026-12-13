"""Social Hub: connections, cloud files, media, posts and automations. Everything is per user."""
import json
import time
import uuid
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from auth import get_current_user_or_token
from hub import cloud, connections, engine, media, oauth, publishers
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
    targets: list[str] = Field(min_length=1, max_length=20)
    scheduled_at: datetime | None = None
    youtube_privacy: str = Field(default="public", pattern="^(public|unlisted|private)$")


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


@router.post("/connect/{target}")
def connect(target: str, request: Request, response: Response, user: dict = Depends(current_user)):
    if target not in oauth.TARGETS:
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
    if not connections.delete(conn_id, user["user_id"]):
        raise HTTPException(status_code=404, detail="Connection not found")
    run("UPDATE automations SET enabled = 0, last_result = 'Cloud account disconnected' "
        "WHERE source_id = ? AND owner_id = ?", (conn_id, user["user_id"]))
    audit(user["email"], "connection.removed", conn_id)
    return {"success": True}


# ---------------------------------------------------------------- cloud + media
@router.get("/cloud/{conn_id}/files")
def cloud_files(conn_id: str, folder: str = "", user: dict = Depends(current_user)):
    conn = _cloud_conn(conn_id, user)
    return {"items": _friendly(lambda: cloud.list_folder(conn, folder))}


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
    if not media.delete(media_id, user["user_id"]):
        raise HTTPException(status_code=404, detail="File not found")
    return {"success": True}


# ---------------------------------------------------------------- posts
def _post_view(post: dict) -> dict:
    return {
        "id": post["id"], "title": post["title"], "text": post["content"], "status": post["status"],
        "scheduled_at": post["scheduled_at"], "published_at": post["published_at"], "error": post["error"],
        "platforms": json.loads(post["platforms"] or "[]"),
    }


def _own_post(post_id: str, user: dict) -> dict:
    post = row("SELECT * FROM publish_posts WHERE id = ? AND owner_id = ?", (post_id, user["user_id"]))
    if not post:
        raise HTTPException(status_code=404, detail="Post not found")
    return post


@router.get("/posts")
def list_posts(user: dict = Depends(current_user)):
    found = rows("SELECT * FROM publish_posts WHERE owner_id = ? ORDER BY created_at DESC LIMIT 100", (user["user_id"],))
    return {"posts": [_post_view(p) for p in found]}


@router.post("/posts")
def create_post(payload: PostRequest, background: BackgroundTasks, user: dict = Depends(current_user)):
    if not payload.text.strip() and not payload.media_id:
        raise HTTPException(status_code=400, detail="Write a caption or choose a file.")
    when = payload.scheduled_at.astimezone().isoformat() if payload.scheduled_at else None
    post_id = _friendly(lambda: engine.create_post(
        user["user_id"], payload.title, payload.text, payload.media_id, payload.targets, when,
        {"youtube_privacy": payload.youtube_privacy}))
    if not when:
        background.add_task(engine.publish_post, post_id)
    return {"post": _post_view(_own_post(post_id, user))}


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
