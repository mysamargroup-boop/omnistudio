"""Things every uvicorn worker must agree on: saved keys and the off-site backup copy."""
import json
import logging
import os

from config import settings
from hub import cloud, connections

logger = logging.getLogger("omnistudio.runtime")
_seen_stamp = 0.0


def _stamp():
    return settings.OUTPUTS_PATH / ".settings.stamp"


def settings_changed() -> bool:
    try:
        return _stamp().stat().st_mtime != _seen_stamp
    except OSError:
        return False


def refresh_settings() -> None:
    """Reload saved keys if another worker changed them."""
    global _seen_stamp
    if not settings_changed():
        return
    from database import load_settings_into_runtime

    _seen_stamp = _stamp().stat().st_mtime
    load_settings_into_runtime()


def touch_settings() -> None:
    _stamp().touch()
    os.utime(_stamp())


def save_setting(name: str, value: str) -> None:
    from database import db_save_setting

    db_save_setting(name, value)
    setattr(settings, name, value)
    os.environ[name] = value
    touch_settings()


def _offsite_file():
    return settings.OUTPUTS_PATH / "backups" / "offsite.json"


def offsite_target() -> str:
    try:
        return json.loads(_offsite_file().read_text()).get("connection_id", "")
    except (OSError, ValueError):
        return ""


def set_offsite(connection_id: str, owner_id: str | None) -> None:
    _offsite_file().parent.mkdir(parents=True, exist_ok=True)
    _offsite_file().write_text(json.dumps({"connection_id": connection_id, "owner_id": owner_id}))


def copy_offsite(filename: str) -> None:
    """Upload a finished backup to the admin's S3 bucket, if one was chosen."""
    try:
        config = json.loads(_offsite_file().read_text())
    except (OSError, ValueError):
        return
    if not config.get("connection_id"):
        return
    conn = connections.get(config["connection_id"], config.get("owner_id"))
    path = settings.OUTPUTS_PATH / "backups" / filename
    if not conn or not path.is_file():
        return
    try:
        cloud.s3_client(conn["secrets"]).upload_file(str(path), conn["secrets"]["bucket"], f"omnistudio-backups/{filename}")
    except Exception as exc:
        logger.warning("Off-site backup copy failed: %s", exc)
