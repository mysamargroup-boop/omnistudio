"""Higgsfield CLI wrapper. Reachable only through admin routes."""
import os
import shutil
import subprocess

from config import settings


def _env() -> dict:
    # Keep the CLI login in the persisted volume, outside any served media folder.
    home = settings.OUTPUTS_PATH / ".private" / "higgsfield"
    home.mkdir(parents=True, exist_ok=True)
    # The CLI never needs the studio's own secrets.
    return {"PATH": os.environ.get("PATH", ""), "HOME": str(home), "USERPROFILE": str(home),
            "SYSTEMROOT": os.environ.get("SYSTEMROOT", "")}


def status() -> dict:
    binary = shutil.which("higgsfield")
    if not binary:
        return {"installed": False, "connected": False, "detail": "Higgsfield CLI is not installed on this server."}
    try:
        result = subprocess.run([binary, "account", "status"], capture_output=True, text=True, timeout=30, env=_env())
    except Exception as exc:
        return {"installed": True, "connected": False, "detail": str(exc)}
    output = (result.stdout or result.stderr).strip()[:600]
    return {"installed": True, "connected": result.returncode == 0, "detail": output}
