"""Client for the Higgsfield container. Reachable only through admin routes."""
import httpx

from config import settings


def _call(method: str, path: str, body: dict | None = None) -> dict:
    try:
        with httpx.Client(timeout=90, trust_env=False) as client:
            reply = client.request(method, settings.HIGGSFIELD_URL + path, json=body if method == "POST" else None)
            reply.raise_for_status()
            return reply.json()
    except (httpx.HTTPError, ValueError):
        return {"installed": False, "connected": False, "detail": "The Higgsfield service is not running.",
                "error": "The Higgsfield service is not running.", "models": []}


def status() -> dict:
    return _call("GET", "/status")


def login_start() -> dict:
    return _call("POST", "/login/start", {})


def login_finish(url: str) -> dict:
    return _call("POST", "/login/finish", {"url": url})


def logout() -> dict:
    return _call("POST", "/logout", {})


def models() -> list[str]:
    return _call("GET", "/models").get("models", [])
