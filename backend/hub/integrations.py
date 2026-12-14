"""Developer-app credentials (entered once by the admin) and SMTP settings, encrypted at rest."""
import json

from config import settings
from hub.db import row, run
from services.encryption_service import decrypt_secret, encrypt_secret

# provider -> (label, fields, secret fields, developer console URL)
PROVIDERS = {
    "google": ("Google (YouTube + Drive)", ["client_id", "client_secret"], ["client_secret"],
               "https://console.cloud.google.com/apis/credentials"),
    "meta": ("Meta (Facebook + Instagram)", ["client_id", "client_secret"], ["client_secret"],
             "https://developers.facebook.com/apps/"),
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


def public_url() -> str:
    return (settings.PUBLIC_URL or "https://vid.flairloop.com").rstrip("/")


def redirect_uri(provider: str) -> str:
    return f"{public_url()}/api/oauth/callback/{provider}"


def get_config(provider: str) -> dict:
    record = row("SELECT config FROM integration_apps WHERE provider = ?", (provider,))
    return json.loads(decrypt_secret(record["config"])) if record else {}


def is_configured(provider: str) -> bool:
    config = get_config(provider)
    needed = ["host", "from_email"] if provider == "smtp" else PROVIDERS[provider][1]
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


def describe() -> list[dict]:
    result = []
    for key, (label, fields, secret, console) in PROVIDERS.items():
        config = get_config(key)
        result.append({
            "provider": key, "label": label, "console": console, "configured": is_configured(key),
            "redirect_uri": redirect_uri(key) if key in ("google", "meta", "linkedin", "microsoft") else None,
            "fields": [{"name": f, "secret": f in secret, "set": bool(config.get(f)),
                        "value": "" if f in secret else config.get(f, "")} for f in fields],
        })
    return result
