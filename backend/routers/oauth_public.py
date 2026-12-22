"""Unauthenticated endpoints that providers call: OAuth callback and signed media links."""
import html
import json
import logging

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse

from config import settings
from hub import oauth
from hub.db import audit
from hub.integrations import public_url
from hub.users import get_user, unsign
from routers.auth import google_sign_in

router = APIRouter(prefix="/api/oauth", tags=["OAuth"])
logger = logging.getLogger("omnistudio.oauth")


def _close_popup(ok: bool, message: str, token: str | None = None) -> HTMLResponse:
    payload = json.dumps({"source": "omnistudio-oauth", "ok": ok, "message": message,
                          "token": token}).replace("<", "\\u003c")
    return HTMLResponse(
        "<!DOCTYPE html><meta charset=utf-8><title>OmniStudio</title>"
        f"<body style='font-family:system-ui;text-align:center;margin-top:80px'><p>{html.escape(message)}</p>"
        "<p>You can close this window.</p><script>"
        f"if(window.opener){{window.opener.postMessage({payload}, {json.dumps(public_url())});"
        f"{'window.close();' if ok else ''}}}</script>",
        headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})


@router.get("/callback/{app}", response_class=HTMLResponse)
def callback(app: str, request: Request, state: str = "", code: str = "", error: str = ""):
    try:
        if error or not code:
            return _close_popup(False, "Connection was cancelled.")
        if request.cookies.get(f"oauth_{state[:16]}") != state:
            return _close_popup(False, "Please click Connect again from the OmniStudio window.")
        record = oauth.consume_state(state)
        if record["platform"] == "login":
            if app != "google":
                return _close_popup(False, "This sign-in request is not valid.")
            message, token = google_sign_in(oauth.google_profile(code))
            return _close_popup(True, message, token)
        user = get_user(record["user_id"])
        if not user or user["status"] != "active" or oauth.TARGETS[record["platform"]][0] != app:
            return _close_popup(False, "This connection request is not valid.")
        count = oauth.complete(record, code)
        audit(user["email"], f"connection.{record['platform']}", str(count))
        return _close_popup(True, f"Connected {count} account(s) on {record['platform'].replace('_page', '').title()}.")
    except oauth.ConnectError as exc:
        return _close_popup(False, str(exc))
    except Exception:
        logger.exception("OAuth callback failed")
        return _close_popup(False, "Connection failed. Please try again.")


@router.get("/media/{token}/{name}")
def signed_media(token: str, name: str):
    claims = unsign(token, "media")
    if not claims:
        raise HTTPException(status_code=404, detail="Link expired")
    root = settings.OUTPUTS_PATH.resolve()
    path = (root / claims["sub"]).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(path)
