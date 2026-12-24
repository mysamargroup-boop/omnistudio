"""OAuth 2.0 popup flows. Users only click "Allow"; tokens never reach the browser."""
import logging
import secrets
import time
from urllib.parse import urlencode

import httpx

from hub import connections
from hub.db import row, rows, run
from hub.integrations import get_config, is_configured, redirect_uri

logger = logging.getLogger("omnistudio.oauth")

GRAPH = "https://graph.facebook.com/v23.0"
_FB_DIALOG = "https://www.facebook.com/v23.0/dialog/oauth"
_GOOGLE = "https://accounts.google.com/o/oauth2/v2/auth"
_MS = "https://login.microsoftonline.com/common/oauth2/v2.0"

# target the user clicks -> (developer app, authorize URL, scopes)
TARGETS = {
    "login": ("google", _GOOGLE, "openid email profile"),
    "youtube": ("google", _GOOGLE, "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly"),
    # drive.file: only the files and folders the user picks in Google Picker (non-sensitive, no Drive verification)
    "gdrive": ("google", _GOOGLE, "openid email https://www.googleapis.com/auth/drive.file"),
    "facebook": ("meta", _FB_DIALOG, "pages_show_list,pages_read_engagement,pages_manage_posts,business_management"),
    "instagram_page": ("meta", _FB_DIALOG, "pages_show_list,pages_read_engagement,business_management,instagram_basic,instagram_content_publish,instagram_manage_comments,instagram_manage_insights"),
    "instagram": ("instagram", "https://www.instagram.com/oauth/authorize",
                  "instagram_business_basic,instagram_business_content_publish,instagram_business_manage_comments,instagram_business_manage_insights"),
    # Separate from "instagram": message access needs its own Meta approval, and must not break plain logins.
    "instagram_auto": ("instagram", "https://www.instagram.com/oauth/authorize",
                       "instagram_business_basic,instagram_business_content_publish,instagram_business_manage_comments,"
                       "instagram_business_manage_insights,instagram_business_manage_messages"),
    "linkedin": ("linkedin", "https://www.linkedin.com/oauth/v2/authorization", "openid profile w_member_social"),
    "onedrive": ("microsoft", f"{_MS}/authorize", "offline_access User.Read Files.Read"),
}
TOKEN_URLS = {
    "google": "https://oauth2.googleapis.com/token",
    "linkedin": "https://www.linkedin.com/oauth/v2/accessToken",
    "microsoft": f"{_MS}/token",
}


class ConnectError(Exception):
    pass


def availability() -> dict[str, bool]:
    return {target: is_configured(app) for target, (app, _, _) in TARGETS.items() if target != "login"}


def start(user_id: str, target: str) -> tuple[str, str]:
    app, authorize_url, scope = TARGETS[target]
    if not is_configured(app):
        if app == "instagram":
            raise ConnectError("Direct Instagram Login needs an Instagram App ID and Secret in Admin → Integrations. Ask your admin to finish setup.")
        raise ConnectError("The admin has not set up this integration yet (Admin → Integrations).")
    state = secrets.token_urlsafe(32)
    run("DELETE FROM oauth_states WHERE expires_at < ?", (time.time(),))
    run("INSERT INTO oauth_states (state, user_id, platform, expires_at) VALUES (?, ?, ?, ?)",
        (state, user_id, target, time.time() + 600))
    params = {"client_id": get_config(app)["client_id"], "redirect_uri": redirect_uri(app),
              "response_type": "code", "scope": scope, "state": state}
    if app == "instagram":
        params.update(enable_fb_login="0", force_authentication="1")
    if target == "login":
        params.update(prompt="select_account")
    elif app == "google":
        params.update(access_type="offline", prompt="consent select_account", include_granted_scopes="false")
    if app == "microsoft":
        params.update(prompt="select_account")
    return f"{authorize_url}?{urlencode(params)}", state


def consume_state(state: str) -> dict:
    record = row("SELECT * FROM oauth_states WHERE state = ?", (state,))
    # single use: whoever deletes the row owns the callback
    if not record or not run("DELETE FROM oauth_states WHERE state = ?", (state,)) or record["expires_at"] < time.time():
        raise ConnectError("This connection link has expired. Please click Connect again.")
    return record


def _check(response: httpx.Response) -> dict:
    try:
        data = response.json()
    except ValueError:
        data = {}
    if response.status_code >= 400 or "error" in data:
        error = data.get("error")
        detail = data.get("error_description") or (error.get("message") if isinstance(error, dict) else error)
        raise ConnectError(f"Provider rejected the request: {detail or response.status_code}")
    return data


def _exchange(app: str, code: str) -> dict:
    config = get_config(app)
    form = {"client_id": config["client_id"], "client_secret": config["client_secret"],
            "code": code, "redirect_uri": redirect_uri(app)}
    with httpx.Client(timeout=30) as client:
        if app == "instagram":
            short = _check(client.post("https://api.instagram.com/oauth/access_token",
                                       data={**form, "grant_type": "authorization_code"}))
            return _check(client.get("https://graph.instagram.com/access_token", params={
                "grant_type": "ig_exchange_token", "client_secret": config["client_secret"],
                "access_token": short["access_token"]}))
        if app == "meta":
            short = _check(client.get(f"{GRAPH}/oauth/access_token", params=form))
            return _check(client.get(f"{GRAPH}/oauth/access_token", params={
                "grant_type": "fb_exchange_token", "client_id": config["client_id"],
                "client_secret": config["client_secret"], "fb_exchange_token": short["access_token"]}))
        return _check(client.post(TOKEN_URLS[app], data={**form, "grant_type": "authorization_code"}))


def google_profile(code: str) -> dict:
    token = _exchange("google", code)
    with httpx.Client(timeout=30) as client:
        return _check(client.get("https://openidconnect.googleapis.com/v1/userinfo",
                                 headers={"Authorization": f"Bearer {token['access_token']}"}))


def complete(record: dict, code: str) -> int:
    """Exchange the code and store every account it unlocks. Returns the number connected."""
    target, user_id = record["platform"], record["user_id"]
    app = TARGETS[target][0]
    token = _exchange(app, code)
    access = token["access_token"]
    expires_at = time.time() + token["expires_in"] if token.get("expires_in") else None
    stored = {"access_token": access, "refresh_token": token.get("refresh_token")}
    bearer = {"Authorization": f"Bearer {access}"}
    with httpx.Client(timeout=30) as client:
        if app == "instagram":
            me = _check(client.get("https://graph.instagram.com/v23.0/me",
                                   params={"fields": "user_id,username"}, headers=bearer))
            stored["instagram_login"] = True
            if target == "instagram_auto":
                _check(client.post("https://graph.instagram.com/v23.0/me/subscribed_apps", headers=bearer, params={
                    "subscribed_fields": "comments,messages,messaging_postbacks"}))
                stored["automation"] = True
            connections.save(user_id, "instagram", str(me["user_id"]), "@" + me["username"], stored, expires_at)
            return 1
        if target == "youtube":
            items = _check(client.get("https://www.googleapis.com/youtube/v3/channels",
                                      params={"part": "snippet", "mine": "true"}, headers=bearer)).get("items", [])
            if not items:
                raise ConnectError("This Google account has no YouTube channel.")
            connections.save(user_id, "youtube", items[0]["id"], items[0]["snippet"]["title"], stored, expires_at)
            return 1
        if target == "gdrive":
            me = _check(client.get("https://openidconnect.googleapis.com/v1/userinfo", headers=bearer))
            stored["picked_only"] = "drive.file" in str(token.get("scope", "drive.file"))  # older logins see the whole Drive
            connections.save(user_id, "gdrive", me["sub"], me.get("email", "Google Drive"), stored, expires_at)
            return 1
        if target == "onedrive":
            me = _check(client.get("https://graph.microsoft.com/v1.0/me", headers=bearer))
            connections.save(user_id, "onedrive", me["id"], me.get("userPrincipalName", "OneDrive"), stored, expires_at)
            return 1
        if target == "linkedin":
            me = _check(client.get("https://api.linkedin.com/v2/userinfo", headers=bearer))
            connections.save(user_id, "linkedin", me["sub"], me.get("name", "LinkedIn profile"), stored, expires_at)
            return 1
        if target == "instagram_page":
            pages = _check(client.get(f"{GRAPH}/me/accounts", params={
                "fields": "instagram_business_account{id,username}", "access_token": access})).get("data", [])
            profiles = [p["instagram_business_account"] for p in pages if p.get("instagram_business_account")]
            if not profiles:
                raise ConnectError("No professional Instagram account linked to the selected Pages.")
            for ig in profiles:
                connections.save(user_id, "instagram", ig["id"], "@" + ig.get("username", ig["id"]), stored, expires_at)
            return len(profiles)
        pages = _check(client.get(f"{GRAPH}/me/accounts", params={
            "fields": "id,name,access_token", "access_token": access})).get("data", [])
        if not pages:
            raise ConnectError("No Facebook Page found on this account.")
        for page in pages:
            connections.save(user_id, "facebook", page["id"], page["name"], {"access_token": page["access_token"]})
        return len(pages)


def instagram_graph(conn: dict) -> str:
    return "https://graph.instagram.com/v23.0" if conn["secrets"].get("instagram_login") else GRAPH


_next_refresh = 0.0


def keep_instagram_alive() -> None:
    """Direct Instagram logins last 60 days. Renewing them early means automations never stop on their own."""
    global _next_refresh
    now = time.time()
    if now < _next_refresh:
        return
    _next_refresh = now + 6 * 3600
    for item in rows("SELECT id, owner_id FROM connections WHERE platform = 'instagram' AND status = 'connected' "
                     "AND expires_at BETWEEN ? AND ?", (now, now + 10 * 86400)):
        conn = connections.get(item["id"], item["owner_id"])
        if not conn["secrets"].get("instagram_login"):
            continue
        try:
            with httpx.Client(timeout=30) as client:
                data = _check(client.get("https://graph.instagram.com/refresh_access_token", params={
                    "grant_type": "ig_refresh_token", "access_token": conn["secrets"]["access_token"]}))
            connections.update_secrets(conn["id"], {**conn["secrets"], "access_token": data["access_token"]},
                                       now + data.get("expires_in", 60 * 86400))
        except (httpx.HTTPError, ConnectError, KeyError) as exc:
            logger.warning("Instagram renewal failed for %s: %s", conn["id"], exc)


def access_token(conn: dict) -> str:
    """Return a live access token, refreshing Google / Microsoft tokens when needed."""
    stored, expires_at = conn["secrets"], conn["expires_at"]
    if not expires_at or expires_at - 90 > time.time():
        return stored["access_token"]
    app = {"youtube": "google", "gdrive": "google", "onedrive": "microsoft"}.get(conn["platform"])
    if not app or not stored.get("refresh_token"):
        raise ConnectError(f"{conn['name']}: login expired, please connect it again.")
    config = get_config(app)
    with httpx.Client(timeout=30) as client:
        data = _check(client.post(TOKEN_URLS[app], data={
            "client_id": config.get("client_id"), "client_secret": config.get("client_secret"),
            "grant_type": "refresh_token", "refresh_token": stored["refresh_token"]}))
    stored.update(access_token=data["access_token"], refresh_token=data.get("refresh_token") or stored["refresh_token"])
    conn["expires_at"] = time.time() + data.get("expires_in", 3600)
    connections.update_secrets(conn["id"], stored, conn["expires_at"])
    return stored["access_token"]


def revoke_google(conn: dict | None) -> None:
    """Tell Google to cancel a YouTube or Drive login when it is disconnected (YouTube API policy III.D.2.3).

    Best effort: the stored tokens are deleted anyway, and the user can also remove access in their Google settings.
    """
    if not conn or conn["platform"] not in ("youtube", "gdrive"):
        return
    token = conn["secrets"].get("refresh_token") or conn["secrets"].get("access_token")
    if not token:
        return
    try:
        with httpx.Client(timeout=15) as client:
            client.post("https://oauth2.googleapis.com/revoke", data={"token": token})
    except httpx.HTTPError as exc:
        logger.warning("Google revoke failed for %s: %s", conn["id"], exc)
