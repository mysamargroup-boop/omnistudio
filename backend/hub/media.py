"""Per-user media storage under outputs/users/<id>/ (served only through owner-checked routes)."""
import mimetypes
import shutil
import re
import uuid
from datetime import timedelta
from pathlib import Path

from config import settings
from hub.db import row, rows, run
from hub.integrations import public_url
from hub.users import sign

MAX_FILE_BYTES = 500 * 1024 * 1024
MAX_USER_BYTES = 2 * 1024 * 1024 * 1024
EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".mp4", ".mov", ".mp3", ".m4a", ".wav"}


class MediaError(Exception):
    pass


def safe_name(name: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._ -]+", "_", Path(name).name).strip(" .")
    if Path(cleaned).suffix.lower() not in EXTENSIONS:
        raise MediaError("Only JPG, PNG, WEBP, MP4, MOV, MP3, M4A and WAV files are supported.")
    return cleaned[-120:]


def used_bytes(owner_id: str) -> int:
    return row("SELECT COALESCE(SUM(size), 0) AS total FROM media_files WHERE owner_id = ?", (owner_id,))["total"]


def store(owner_id: str, name: str, chunks) -> dict:
    name = safe_name(name)
    media_id = f"med_{uuid.uuid4().hex[:16]}"
    folder = settings.OUTPUTS_PATH / "users" / owner_id
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{media_id}{Path(name).suffix.lower()}"
    budget = min(MAX_FILE_BYTES, MAX_USER_BYTES - used_bytes(owner_id))
    size = 0
    try:
        with open(path, "wb") as handle:
            for chunk in chunks:
                size += len(chunk)
                if size > budget:
                    raise MediaError("File is too large or your 2 GB storage limit is full.")
                if shutil.disk_usage(folder).free < 5 * 1024**3 + len(chunk):
                    raise MediaError("Uploads paused to protect server space. Remove unused media or contact support.")
                handle.write(chunk)
        if not size:
            raise MediaError("The file is empty.")
    except BaseException:
        path.unlink(missing_ok=True)
        raise
    mime = mimetypes.guess_type(name)[0] or "application/octet-stream"
    run("INSERT INTO media_files (id, owner_id, path, name, mime, size) VALUES (?, ?, ?, ?, ?, ?)",
        (media_id, owner_id, str(path), name, mime, size))
    return {"id": media_id, "name": name, "mime": mime, "size": size}


def get(media_id: str, owner_id: str) -> dict | None:
    return row("SELECT * FROM media_files WHERE id = ? AND owner_id = ?", (media_id, owner_id))


def listing(owner_id: str) -> list[dict]:
    return rows("SELECT id, name, mime, size, created_at FROM media_files WHERE owner_id = ? "
                "ORDER BY created_at DESC LIMIT 100", (owner_id,))


def delete(media_id: str, owner_id: str) -> bool:
    record = get(media_id, owner_id)
    if not record:
        return False
    Path(record["path"]).unlink(missing_ok=True)
    run("DELETE FROM media_files WHERE id = ?", (media_id,))
    return True


def public_link(path: Path) -> str:
    """One-hour signed URL so Instagram's servers can fetch a file."""
    relative = path.resolve().relative_to(settings.OUTPUTS_PATH.resolve()).as_posix()
    token = sign({"sub": relative, "auth_type": "media"}, timedelta(hours=1))
    return f"{public_url()}/api/oauth/media/{token}/{path.name}"
