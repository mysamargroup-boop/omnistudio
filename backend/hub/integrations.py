"""Developer-app credentials (entered once by the admin) and SMTP settings, encrypted at rest."""
import hashlib
import hmac
import json

import httpx

from config import settings
from hub.db import row, run
from services.encryption_service import decrypt_secret, encrypt_secret

# provider -> (label, fields, secret fields, developer console URL)
PROVIDERS = {
    "google": ("Google (YouTube + Drive)", ["client_id", "client_secret", "picker_key", "project_number"], ["client_secret"],
               "https://console.cloud.google.com/apis/credentials"),
    "instagram": ("Instagram Login (Instagram App ID & Secret)", ["client_id", "client_secret"], ["client_secret"],
                  "https://developers.facebook.com/apps/"),
    "meta": ("Facebook Pages", ["client_id", "client_secret"], ["client_secret"],
             "https://developers.facebook.com/apps/"),
    "whatsapp": ("WhatsApp Business (one-click number connect)",
                 ["client_id", "client_secret", "config_id", "video_template", "ideas_template", "template_language"],
                 ["client_secret"], "https://developers.facebook.com/apps/"),
    "linkedin": ("LinkedIn", ["client_id", "client_secret"], ["client_secret"],
                 "https://www.linkedin.com/developers/apps"),
    "microsoft": ("Microsoft (OneDrive)", ["client_id", "client_secret"], ["client_secret"],
                  "https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade"),
    "smtp": ("Email (SMTP) for approval mails", ["host", "port", "username", "password", "from_email"],
             ["password"], "https://myaccount.google.com/apppasswords"),
    "apify": ("Apify (public Instagram profile analysis)", ["api_token"], ["api_token"],
              "https://console.apify.com/settings/integrations"),
    "hostinger": ("Hostinger API (VPS plan and usage)", ["api_token"], ["api_token"],
                  "https://hpanel.hostinger.com/profile/api"),
}


# Fields that may stay empty: Google Picker (choosing Drive files) needs a browser API key and the project number.
OPTIONAL = {"google": {"picker_key", "project_number"},
            # approved WhatsApp templates for messages sent when the user has not written for 24 hours
            "whatsapp": {"video_template", "ideas_template", "template_language"}}


def public_url() -> str:
    return (settings.PUBLIC_URL or "https://vid.flairloop.com").rstrip("/")


def redirect_uri(provider: str) -> str:
    return f"{public_url()}/api/oauth/callback/{provider}"


def webhook_url() -> str:
    return f"{public_url()}/api/webhooks/meta"


def webhook_verify_token() -> str:
    """Typed into Meta's webhook form. Derived, so it needs no storage and is the same on every worker."""
    return hmac.new(settings.JWT_SECRET.encode(), b"meta-webhook", hashlib.sha256).hexdigest()[:32]


def get_config(provider: str) -> dict:
    record = row("SELECT config FROM integration_apps WHERE provider = ?", (provider,))
    return json.loads(decrypt_secret(record["config"])) if record else {}


def is_configured(provider: str) -> bool:
    config = get_config(provider)
    needed = ["host", "from_email"] if provider == "smtp" else [f for f in PROVIDERS[provider][1] if f not in OPTIONAL.get(provider, ())]
    return all(config.get(f) for f in needed)


def save_config(provider: str, values: dict) -> None:
    config = get_config(provider)
    for field in PROVIDERS[provider][1]:
        value = str(values.get(field) or "").strip()
        if value:  # blank means "keep the stored value"
            config[field] = value
    run("INSERT OR REPLACE INTO integration_apps (provider, config) VALUES (?, ?)",
        (provider, encrypt_secret(json.dumps(config))))


def delete_config(provider: str) -> None:
    run("DELETE FROM integration_apps WHERE provider = ?", (provider,))


# Token endpoints used to check an app's ID and secret with a deliberately bogus code.
TOKEN_URLS = {
    "google": "https://oauth2.googleapis.com/token",
    "microsoft": "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    "linkedin": "https://www.linkedin.com/oauth/v2/accessToken",
}
BAD_CLIENT = ("invalid_client", "unauthorized_client", "client_id", "client secret", "client_secret",
              "application with identifier")


def verify(provider: str) -> tuple[bool, str]:
    """Ask the provider whether the saved keys are accepted. No user account is involved."""
    if not is_configured(provider):
        return False, "Fill in every field and save first."
    config = get_config(provider)
    try:
        with httpx.Client(timeout=20) as client:
            if provider == "instagram":
                return True, "Fields saved. Verify with Connect Instagram in Social Hub."
            if provider in ("meta", "whatsapp"):
                reply = client.get("https://graph.facebook.com/oauth/access_token", params={
                    "client_id": config["client_id"], "client_secret": config["client_secret"],
                    "grant_type": "client_credentials"})
                ok = "access_token" in reply.json()
                return ok, "Meta accepted the app ID and secret." if ok else reply.json().get("error", {}).get("message", "Rejected")
            if provider in TOKEN_URLS:
                reply = client.post(TOKEN_URLS[provider], data={
                    "grant_type": "authorization_code", "code": "key-check-not-a-real-code",
                    "client_id": config["client_id"], "client_secret": config["client_secret"],
                    "redirect_uri": redirect_uri(provider)})
                body = reply.json()
                detail = f"{body.get('error', '')} {body.get('error_description', '')}".lower()
                # "that code is wrong" (invalid_grant) means the ID and secret themselves were accepted
                accepted = "invalid_grant" in detail
                if not accepted and any(word in detail for word in BAD_CLIENT):
                    return False, f"Rejected: {body.get('error_description') or body.get('error')}"
                if accepted or "code" in detail:
                    return True, "The ID and secret were accepted. Also add the redirect URI shown above in the developer console."
                return False, f"Unexpected reply: {body.get('error_description') or body.get('error') or reply.status_code}"
            if provider == "apify":
                reply = client.get("https://api.apify.com/v2/users/me",
                                   headers={"Authorization": f"Bearer {config['api_token']}"})
            else:
                reply = client.get("https://developers.hostinger.com/api/vps/v1/virtual-machines",
                                   headers={"Authorization": f"Bearer {config['api_token']}"})
            ok = reply.status_code == 200
            return ok, "Token accepted." if ok else f"Rejected (HTTP {reply.status_code})."
    except (httpx.HTTPError, ValueError) as exc:
        return False, f"Could not reach the provider: {type(exc).__name__}"


def describe() -> list[dict]:
    result = []
    for key, (label, fields, secret, console) in PROVIDERS.items():
        config = get_config(key)
        result.append({
            "provider": key, "label": label, "console": console, "configured": is_configured(key),
            "redirect_uri": redirect_uri(key) if key in ("google", "instagram", "meta", "linkedin", "microsoft") else None,
            "webhook_url": webhook_url() if key in ("whatsapp", "instagram") else None,
            "verify_token": webhook_verify_token() if key in ("whatsapp", "instagram") else None,
            "fields": [{"name": f, "secret": f in secret, "set": bool(config.get(f)), "optional": f in OPTIONAL.get(key, ()),
                        "value": "" if f in secret else config.get(f, "")} for f in fields],
        })
    return result
