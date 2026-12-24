"""AI helper (own key), Instagram analysis and the video editor."""
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from hub import ai, connections, editor, insights, media
from hub.db import audit, row, rows, run
from routers.social import current_user

ai_router = APIRouter(prefix="/api/ai", tags=["AI helper"])
insights_router = APIRouter(prefix="/api/insights", tags=["Instagram analysis"])
editor_router = APIRouter(prefix="/api/editor", tags=["Video editor"])

PUBLIC_LOOKUPS_PER_DAY = 10


def _media_path(media_id: str | None, user: dict) -> Path | None:
    if not media_id:
        return None
    record = media.get(media_id, user["user_id"])
    if not record or not Path(record["path"]).is_file():
        raise HTTPException(status_code=404, detail="File not found")
    return Path(record["path"])


def _ai(action):
    try:
        return action()
    except ai.AIError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# ---------------------------------------------------------------- AI
class KeyRequest(BaseModel):
    key: str = Field(min_length=10, max_length=300)
    model: str = Field(default="", max_length=120, pattern=r"^[A-Za-z0-9._:/-]*$")


class WriteRequest(BaseModel):
    platforms: list[str] = Field(min_length=1, max_length=6)
    brief: str = Field(default="", max_length=2000)
    tone: str = Field(default="friendly", max_length=40)
    language: str = Field(default="English", max_length=40)
    media_id: str | None = None


class AnalyseRequest(BaseModel):
    platforms: list[str] = Field(default_factory=list, max_length=6)
    title: str = Field(default="", max_length=200)
    text: str = Field(default="", max_length=5000)
    media_id: str | None = None


@ai_router.get("/keys")
def ai_keys(user: dict = Depends(current_user)):
    saved, default = ai.saved_keys(user["user_id"]), ai.default_provider(user["user_id"])
    return {"providers": [{"id": key, "label": label, "default_model": model, "get_key": link,
                           "saved": key in saved, "model": saved.get(key, ""), "default": key == default}
                          for key, (label, model, link) in ai.PROVIDERS.items()]}


@ai_router.put("/keys/{provider}")
def put_ai_key(provider: str, payload: KeyRequest, user: dict = Depends(current_user)):
    if provider not in ai.PROVIDERS:
        raise HTTPException(status_code=404, detail="Unknown provider")
    # prove the key works before keeping it
    _ai(lambda: ai.generate(provider, payload.key.strip(), payload.model or ai.PROVIDERS[provider][1], "Reply with OK"))
    ai.save_key(user["user_id"], provider, payload.key, payload.model)
    return {"success": True}


class ModelRequest(BaseModel):
    model: str = Field(default="", max_length=200, pattern=r"^[A-Za-z0-9._:/-]*$")


@ai_router.get("/models/{provider}")
def ai_models(provider: str, user: dict = Depends(current_user)):
    if provider not in ai.PROVIDERS:
        raise HTTPException(status_code=404, detail="Unknown provider")
    return {"models": _ai(lambda: ai.models_for(user, provider))}


@ai_router.put("/model/{provider}")
def choose_model(provider: str, payload: ModelRequest, user: dict = Depends(current_user)):
    ai.set_model(user["user_id"], provider, payload.model)
    return {"success": True}


@ai_router.put("/default/{provider}")
def choose_default(provider: str, user: dict = Depends(current_user)):
    if provider not in ai.saved_keys(user["user_id"]):
        raise HTTPException(status_code=404, detail="Save a key for this AI first.")
    ai.set_default(user["user_id"], provider)
    return {"success": True}


@ai_router.delete("/keys/{provider}")
def remove_ai_key(provider: str, user: dict = Depends(current_user)):
    ai.delete_key(user["user_id"], provider)
    return {"success": True}


@ai_router.post("/write")
def ai_write(payload: WriteRequest, user: dict = Depends(current_user)):
    file = _media_path(payload.media_id, user)
    return {"result": _ai(lambda: ai.write_captions(user, payload.platforms, payload.brief, payload.tone,
                                                    payload.language, file))}


@ai_router.post("/analyse")
def ai_analyse(payload: AnalyseRequest, user: dict = Depends(current_user)):
    file = _media_path(payload.media_id, user)
    return {"result": _ai(lambda: ai.analyse_content(user, payload.platforms, payload.title, payload.text, file))}


# ---------------------------------------------------------------- Instagram analysis
class AnalysisRequest(BaseModel):
    connection_id: str = ""
    username: str = Field(default="", max_length=80)
    tz: str = Field(default="Asia/Kolkata", max_length=60)


class ReportRequest(BaseModel):
    report: dict
    language: str = Field(default="English", max_length=40)


@insights_router.get("/accounts")
def insight_accounts(user: dict = Depends(current_user)):
    accounts = [c for c in connections.listing(user["user_id"]) if c["platform"] in ("instagram", "youtube")]
    return {"accounts": accounts, "public_lookup": bool(insights.apify_token())}


@insights_router.post("/instagram")
def instagram_analysis(payload: AnalysisRequest, user: dict = Depends(current_user)):
    try:
        if payload.connection_id:
            conn = connections.get(payload.connection_id, user["user_id"])
            if not conn or conn["platform"] not in ("instagram", "youtube"):
                raise HTTPException(status_code=404, detail="Account not found")
            data = insights.fetch(conn)
        else:
            username = payload.username.strip().lstrip("@").rstrip("/").split("/")[-1]
            if not insights.USERNAME_RE.match(username):
                raise HTTPException(status_code=400, detail="Enter a valid Instagram username.")
            if "*" not in user["permissions"]:  # every lookup spends the admin's Apify credit
                used = row("SELECT COUNT(*) AS n FROM usage_events WHERE user_id = ? AND kind = 'ig_public' "
                           "AND created_at > datetime('now', '-1 day')", (user["user_id"],))["n"]
                if used >= PUBLIC_LOOKUPS_PER_DAY:
                    raise HTTPException(status_code=429, detail="Daily limit of public lookups reached.")
            run("INSERT INTO usage_events (user_id, kind) VALUES (?, 'ig_public')", (user["user_id"],))
            data = insights.fetch_public(username)
    except insights.InsightError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    audit(user["email"], "insights.instagram", data[0].get("username") or "")
    return insights.analyse(*data, tz=payload.tz)


@insights_router.get("/thumb")
def post_picture(url: str, user: dict = Depends(current_user)):
    try:
        data, mime = insights.thumbnail(url)
    except insights.InsightError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    return Response(data, media_type=mime, headers={"Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"})


@insights_router.post("/report")
def instagram_report(payload: ReportRequest, user: dict = Depends(current_user)):
    slim = {k: payload.report.get(k) for k in ("summary", "by_type", "by_day", "by_hour", "caption_length", "hashtags")}
    slim["profile"] = {k: (payload.report.get("profile") or {}).get(k) for k in ("username", "bio", "followers")}
    slim["top_captions"] = [str(p.get("caption", ""))[:200] for p in (payload.report.get("top_posts") or [])[:5]]
    channel = "YouTube" if payload.report.get("platform") == "youtube" else "Instagram"
    prompt = (f"You are a {channel} growth consultant. Write in {payload.language}. Using only this data, give: "
              "1) what is working, 2) what is not, 3) content pillars, 4) a 7 day posting plan with days, times, "
              "formats and hook lines, 5) a better bio. Data:\n" + str(slim)[:8000])
    return {"report": _ai(lambda: ai.ask(user, prompt))}


# ---------------------------------------------------------------- video editor
class EditRequest(BaseModel):
    media_ids: list[str] = Field(min_length=1, max_length=10)
    music_id: str | None = None
    name: str = Field(default="edited", max_length=60)
    trim_start: float = Field(default=0, ge=0, le=900)
    trim_end: float = Field(default=0, ge=0, le=900)
    aspect: str = Field(default="original", pattern="^(original|9:16|1:1|4:5|16:9)$")
    fit: str = Field(default="blur", pattern="^(blur|crop|black)$")
    speed: float = Field(default=1, ge=0.5, le=2)
    mute: bool = False
    volume: float = Field(default=1, ge=0, le=2)
    music_volume: float = Field(default=0.4, ge=0, le=2)
    text: str = Field(default="", max_length=200)
    text_position: str = Field(default="bottom", pattern="^(top|center|bottom)$")
    fade: bool = False


@editor_router.post("/jobs")
def create_edit(payload: EditRequest, background: BackgroundTasks, user: dict = Depends(current_user)):
    files = [_media_path(m, user) for m in payload.media_ids]
    if any(f.suffix.lower() in editor.AUDIO_SUFFIXES for f in files):
        raise HTTPException(status_code=400, detail="Choose videos or photos as clips; audio goes in Music.")
    music = _media_path(payload.music_id, user)
    if music and music.suffix.lower() not in editor.AUDIO_SUFFIXES | {".mp4", ".mov"}:
        raise HTTPException(status_code=400, detail="Music must be an audio or video file.")
    if row("SELECT 1 AS x FROM edit_jobs WHERE owner_id = ? AND status = 'running' "
           "AND created_at > datetime('now', '-1 hour')", (user["user_id"],)):
        raise HTTPException(status_code=429, detail="An edit is already running. Wait for it to finish.")
    job_id = editor.start_job(user["user_id"])
    name = "".join(c for c in payload.name if c.isalnum() or c in " -_").strip() or "edited"
    background.add_task(editor.run_job, job_id, user["user_id"], files, music, payload.model_dump(), f"{name}.mp4")
    return {"id": job_id}


@editor_router.get("/jobs")
def list_edits(user: dict = Depends(current_user)):
    return {"jobs": rows("SELECT id, status, result_media_id, error, created_at FROM edit_jobs "
                         "WHERE owner_id = ? ORDER BY created_at DESC LIMIT 10", (user["user_id"],))}
