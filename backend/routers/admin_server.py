"""Admin only: server usage, Hostinger VPS, backups and the server-wide AI keys."""
import asyncio
import logging
import os
import shutil
import time
from pathlib import Path

import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from auth import require_admin_token
from config import settings
from hub import runtime
from hub.db import audit, row, rows
from hub.integrations import get_config
from services import backup_service

router = APIRouter(prefix="/api/admin", tags=["Administration"], dependencies=[Depends(require_admin_token)])
logger = logging.getLogger("omnistudio.admin")


# ---------------------------------------------------------------- server usage
def _folder_size(path: Path) -> int:
    total = 0
    for root, _, files in os.walk(path):
        for name in files:
            try:
                total += os.path.getsize(os.path.join(root, name))
            except OSError:
                pass
    return total


def _memory() -> dict:
    try:
        values = dict(line.split(":", 1) for line in Path("/proc/meminfo").read_text().splitlines())
        total = int(values["MemTotal"].split()[0]) * 1024
        free = int(values["MemAvailable"].split()[0]) * 1024
        return {"total": total, "used": total - free}
    except (OSError, KeyError, ValueError):
        return {"total": 0, "used": 0}


@router.get("/server")
def server_usage():
    outputs = settings.OUTPUTS_PATH
    disk = shutil.disk_usage(outputs)
    try:
        uptime = float(Path("/proc/uptime").read_text().split()[0])
    except OSError:
        uptime = 0
    folders = sorted(({"name": p.name, "size": _folder_size(p)} for p in outputs.iterdir() if p.is_dir()),
                     key=lambda f: -f["size"])
    database = outputs / "omnistudio.db"
    return {
        "cpu": {"cores": os.cpu_count(), "load": round(os.getloadavg()[0], 2) if hasattr(os, "getloadavg") else 0},
        "memory": _memory(),
        "disk": {"total": disk.total, "used": disk.used, "free": disk.free},
        "uptime": uptime,
        "database_size": database.stat().st_size if database.exists() else 0,
        "folders": folders,
        "users": rows("SELECT u.email, u.name, "
                      "(SELECT COALESCE(SUM(size), 0) FROM media_files m WHERE m.owner_id = u.id) AS storage, "
                      "(SELECT COUNT(*) FROM connections c WHERE c.owner_id = u.id) AS accounts, "
                      "(SELECT COUNT(*) FROM publish_posts p WHERE p.owner_id = u.id AND p.status = 'published') AS published, "
                      "(SELECT COUNT(*) FROM publish_posts p WHERE p.owner_id = u.id AND p.status = 'scheduled') AS scheduled "
                      "FROM users u ORDER BY storage DESC"),
        "posts": rows("SELECT status, COUNT(*) AS n FROM publish_posts GROUP BY status"),
    }


@router.get("/server/hostinger")
def hostinger_usage(period: str = "daily"):
    token = get_config("hostinger").get("api_token")
    if not token:
        return {"configured": False}
    if period not in ("daily", "weekly", "monthly"):
        raise HTTPException(status_code=400, detail="Unknown period")
    base = "https://developers.hostinger.com/api/vps"
    try:
        with httpx.Client(timeout=30, headers={"Authorization": f"Bearer {token}"}) as client:
            listing = client.get(f"{base}/v1/virtual-machines")
            listing.raise_for_status()
            machines = []
            for vm in listing.json():
                metrics = client.get(f"{base}/v2/virtual-machines/{vm['id']}/metrics", params={"period": period})
                points = metrics.json().get("points", []) if metrics.status_code == 200 else []
                cpu = [p["cpu_usage"]["avg"] for p in points if (p.get("cpu_usage") or {}).get("avg") is not None]
                bandwidth = sum((p.get("bandwidth") or {}).get("total") or 0 for p in points)
                last = points[-1] if points else {}
                plan = {k: vm.get(k) for k in ("id", "hostname", "plan", "state", "cpus", "memory", "disk", "bandwidth")}
                machines.append({**plan, "cpu_avg": round(sum(cpu) / len(cpu), 1) if cpu else None,
                                 "memory_used": (last.get("memory") or {}).get("used_avg"),
                                 "disk_used": (last.get("disk") or {}).get("used_avg"),
                                 "traffic": bandwidth})
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
        raise HTTPException(status_code=400, detail=f"Hostinger API failed: {str(exc)[:200]}")
    return {"configured": True, "machines": machines}


# ---------------------------------------------------------------- backups
@router.get("/backups")
def list_backups():
    files = sorted(backup_service.BACKUP_DIR.glob("omnistudio_backup_*.tar.gz"), reverse=True)
    return {"backups": [{"name": f.name, "size": f.stat().st_size, "created": f.stat().st_mtime} for f in files],
            "offsite": runtime.offsite_target()}


@router.post("/backups")
def make_backup(admin: dict = Depends(require_admin_token)):
    result = backup_service.create_system_backup()
    if not result.get("success"):
        raise HTTPException(status_code=500, detail=result.get("error", "Backup failed"))
    audit(admin.get("email") or "service", "backup.created", result.get("filename", ""))
    runtime.copy_offsite(result.get("filename", ""))
    return result


@router.get("/backups/{name}")
def download_backup(name: str, admin: dict = Depends(require_admin_token)):
    path = backup_service.BACKUP_DIR / name
    if not name.startswith("omnistudio_backup_") or path.parent != backup_service.BACKUP_DIR or not path.is_file():
        raise HTTPException(status_code=404, detail="Backup not found")
    audit(admin.get("email") or "service", "backup.downloaded", name)
    return FileResponse(path, filename=name, headers={"Cache-Control": "no-store"})


class OffsiteRequest(BaseModel):
    connection_id: str = Field(default="", max_length=60)


@router.put("/backups-offsite")
def set_offsite(payload: OffsiteRequest, admin: dict = Depends(require_admin_token)):
    if payload.connection_id and not row(
            "SELECT 1 AS x FROM connections WHERE id = ? AND owner_id = ? AND platform = 's3'",
            (payload.connection_id, admin.get("user_id"))):
        raise HTTPException(status_code=400, detail="Choose one of your own S3 connections.")
    runtime.set_offsite(payload.connection_id, admin.get("user_id"))
    audit(admin.get("email") or "service", "backup.offsite", payload.connection_id)
    return {"success": True}


# ---------------------------------------------------------------- server-wide AI keys
AI_KEYS = {
    "FAL_KEY": ("fal (image and video generation)", "https://fal.ai/dashboard/keys"),
    "GEMINI_API_KEY": ("Google Gemini", "https://aistudio.google.com/apikey"),
    "OPENAI_API_KEY": ("OpenAI", "https://platform.openai.com/api-keys"),
    "ELEVENLABS_API_KEY": ("ElevenLabs (voice)", "https://elevenlabs.io/app/settings/api-keys"),
    "REPLICATE_API_TOKEN": ("Replicate", "https://replicate.com/account/api-tokens"),
}


def _probe(name: str, key: str) -> tuple[bool, str]:
    """A request that shows whether the key works and has credit, without generating media."""
    with httpx.Client(timeout=30) as client:
        if name == "FAL_KEY":  # empty input: a working account answers with a validation error, nothing is billed
            r = client.post("https://fal.run/fal-ai/flux/schnell", headers={"Authorization": f"Key {key}"}, json={})
            ok = r.status_code in (200, 422)
        elif name == "GEMINI_API_KEY":
            r = client.post("https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent",
                            headers={"x-goog-api-key": key}, json={"contents": [{"parts": [{"text": "OK"}]}]})
            ok = r.status_code == 200
        elif name == "OPENAI_API_KEY":
            r = client.post("https://api.openai.com/v1/chat/completions", headers={"Authorization": f"Bearer {key}"},
                            json={"model": "gpt-4o-mini", "max_tokens": 1, "messages": [{"role": "user", "content": "OK"}]})
            ok = r.status_code == 200
        elif name == "ELEVENLABS_API_KEY":
            r = client.get("https://api.elevenlabs.io/v1/user/subscription", headers={"xi-api-key": key})
            ok = r.status_code == 200
        else:
            r = client.get("https://api.replicate.com/v1/account", headers={"Authorization": f"Bearer {key}"})
            ok = r.status_code == 200
    return ok, "Working" if ok else f"Error {r.status_code}: {r.text[:200]}"


@router.get("/keys")
def server_keys():
    runtime.refresh_settings()
    result = []
    for name, (label, link) in AI_KEYS.items():
        value = str(getattr(settings, name, "") or "")
        result.append({"name": name, "label": label, "get_key": link,
                       "masked": f"{value[:4]}…{value[-4:]}" if len(value) > 12 else ""})
    return {"keys": result}


class KeyValue(BaseModel):
    value: str = Field(min_length=8, max_length=400)


@router.put("/keys/{name}")
def save_server_key(name: str, payload: KeyValue, admin: dict = Depends(require_admin_token)):
    if name not in AI_KEYS:
        raise HTTPException(status_code=404, detail="Unknown key")
    runtime.save_setting(name, payload.value.strip())
    audit(admin.get("email") or "service", "keys.updated", name)
    return {"success": True}


@router.post("/keys/{name}/test")
def test_server_key(name: str):
    if name not in AI_KEYS:
        raise HTTPException(status_code=404, detail="Unknown key")
    runtime.refresh_settings()
    key = str(getattr(settings, name, "") or "")
    if not key:
        return {"ok": False, "detail": "No key saved."}
    try:
        ok, detail = _probe(name, key)
    except httpx.HTTPError as exc:
        ok, detail = False, f"Could not reach the provider: {exc}"
    return {"ok": ok, "detail": detail}
