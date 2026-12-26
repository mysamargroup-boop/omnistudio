"""Drive videos finished on WhatsApp: the watched folder, its jobs, and linking a user's own WhatsApp."""
import time

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from hub import drive_jobs
from hub import whatsapp as wa
from hub.db import audit, row, run
from routers.social import _need, current_user

router = APIRouter(prefix="/api/social/videos", tags=["Drive videos"])


class WatchRequest(BaseModel):
    source_id: str = Field(max_length=60)
    folder_id: str = Field(default="", max_length=300)
    folder_name: str = Field(default="", max_length=300)
    targets: list[str] = Field(default_factory=list, max_length=30)


class IdeasRequest(BaseModel):
    ideas_days: int = Field(ge=0, le=60)


@router.get("")
def overview(user: dict = Depends(current_user)):
    _need(user, "social.publish")
    return drive_jobs.view(user["user_id"])


@router.put("/watch")
def set_watch(payload: WatchRequest, user: dict = Depends(current_user)):
    _need(user, "social.publish")
    try:
        drive_jobs.save_watch(user["user_id"], payload.source_id, payload.folder_id, payload.folder_name, payload.targets)
    except drive_jobs.JobError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    audit(user["email"], "videos.watch", payload.source_id)
    return drive_jobs.view(user["user_id"])


@router.delete("/watch")
def stop_watch(user: dict = Depends(current_user)):
    run("UPDATE drive_watches SET enabled = 0 WHERE owner_id = ?", (user["user_id"],))
    return drive_jobs.view(user["user_id"])


@router.post("/jobs/{job_id}/{action}")
def job_action(job_id: str, action: str, user: dict = Depends(current_user)):
    _need(user, "social.publish")
    job = row("SELECT * FROM video_jobs WHERE id = ? AND owner_id = ?", (job_id, user["user_id"]))
    if not job:
        raise HTTPException(status_code=404, detail="Video not found")
    if action == "retry" and job["status"] == "failed":
        # a failed post keeps its prepared text; a failed preparation starts again
        status = "waiting" if job["media_id"] and job["suggestion"] != "{}" else "ready"
        run("UPDATE video_jobs SET status = ?, note = '', notified_at = 0, updated_at = ? WHERE id = ?",
            (status, time.time(), job_id))
    elif action == "skip" and job["status"] not in ("published", "skipped"):
        run("UPDATE video_jobs SET status = 'skipped', updated_at = ? WHERE id = ?", (time.time(), job_id))
    else:
        raise HTTPException(status_code=400, detail="That cannot be done for this video now.")
    return drive_jobs.view(user["user_id"])


@router.post("/whatsapp-link")
def link_code(user: dict = Depends(current_user)):
    try:
        return wa.new_user_code(user["user_id"])
    except wa.WhatsAppError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.put("/whatsapp-link")
def set_ideas(payload: IdeasRequest, user: dict = Depends(current_user)):
    if not run("UPDATE wa_links SET ideas_days = ? WHERE user_id = ?", (payload.ideas_days, user["user_id"])):
        raise HTTPException(status_code=404, detail="Link your WhatsApp first.")
    return drive_jobs.view(user["user_id"])


@router.delete("/whatsapp-link")
def unlink(user: dict = Depends(current_user)):
    run("DELETE FROM wa_links WHERE user_id = ?", (user["user_id"],))
    audit(user["email"], "videos.whatsapp_unlinked", user["user_id"])
    return drive_jobs.view(user["user_id"])
