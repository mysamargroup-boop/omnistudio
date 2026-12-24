"""Admin only: users and roles, integration apps, Higgsfield CLI, audit trail."""
import json
import secrets
from pathlib import Path
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from auth import require_admin_token
from config import settings
from hub import ai, connections, higgsfield, integrations, oauth, whatsapp
from hub.db import audit, rows, run
from hub.integrations import public_url
from hub.mailer import send_mail
from hub.permissions import GRANTABLE, ROLES
from hub.users import (EMAIL_RE, create_user, get_user, get_user_by_email, hash_password, is_primary_admin,
                       list_users, public_user)
from routers.auth import MIN_PASSWORD, send_activation, set_status

router = APIRouter(prefix="/api/admin", tags=["Administration"])


class UserUpdate(BaseModel):
    role: str | None = None
    status: str | None = None
    permissions: list[str] | None = None
    reset_permissions: bool = False


class NewUser(BaseModel):
    email: str = Field(max_length=200)
    name: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=MIN_PASSWORD, max_length=200)
    role: str = "member"


def _target(user_id: str, admin: dict) -> dict:
    user = get_user(user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user_id == admin.get("user_id"):
        raise HTTPException(status_code=400, detail="You cannot change your own role or status.")
    if is_primary_admin(user):
        raise HTTPException(status_code=400, detail="The first admin account cannot be changed by other admins.")
    return user


@router.get("/users")
def users(admin: dict = Depends(require_admin_token)):
    return {"users": list_users(), "roles": ROLES, "permissions": GRANTABLE}


@router.post("/users")
def add_user(payload: NewUser, admin: dict = Depends(require_admin_token)):
    """The admin creates an account directly: already approved, any role."""
    email = payload.email.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Enter a valid email address.")
    if payload.role not in ROLES:
        raise HTTPException(status_code=400, detail="Unknown role")
    if get_user_by_email(email):
        raise HTTPException(status_code=409, detail="An account with this email already exists.")
    user = create_user(email, payload.name, payload.password, role=payload.role, status="active")
    audit(admin.get("email") or "service", f"user.created.{payload.role}", user["id"])
    sent, _ = send_mail(email, "Your OmniStudio account",
                        f"An account was created for you. Sign in at {public_url()}/login with this email and the "
                        "password your admin gives you, then change it under My account.")
    return {"user": public_user(user), "emailed": sent}


@router.patch("/users/{user_id}")
def update_user(user_id: str, payload: UserUpdate, admin: dict = Depends(require_admin_token)):
    user = _target(user_id, admin)
    actor = admin.get("email") or "service"
    if payload.role is not None:
        if payload.role not in ROLES:
            raise HTTPException(status_code=400, detail="Unknown role")
        run("UPDATE users SET role = ?, permissions = NULL WHERE id = ?", (payload.role, user_id))
        audit(actor, f"user.role.{payload.role}", user_id)
    if payload.reset_permissions:
        run("UPDATE users SET permissions = NULL WHERE id = ?", (user_id,))
    elif payload.permissions is not None:
        unknown = set(payload.permissions) - set(GRANTABLE)
        if unknown:
            raise HTTPException(status_code=400, detail=f"Unknown permission: {', '.join(sorted(unknown))}")
        run("UPDATE users SET permissions = ? WHERE id = ?", (json.dumps(payload.permissions), user_id))
        audit(actor, "user.permissions", user_id)
    code = None
    if payload.status is not None:
        if payload.status in ("active", "rejected"):
            code = set_status(user_id, payload.status == "active", actor)
        elif payload.status == "suspended":
            run("UPDATE users SET status = 'suspended', token_version = token_version + 1 WHERE id = ?", (user_id,))
            audit(actor, "user.suspended", user_id)
        else:
            raise HTTPException(status_code=400, detail="Unknown status")
    return {"user": public_user(get_user(user["id"])), "activation_code": code}


@router.post("/users/{user_id}/resend-code")
def resend_code(user_id: str, admin: dict = Depends(require_admin_token)):
    user = _target(user_id, admin)
    if user["status"] != "active" or not user["activation_hash"]:
        raise HTTPException(status_code=400, detail="This account is not waiting for a code.")
    audit(admin.get("email") or "service", "user.code_resent", user_id)
    return {"activation_code": send_activation(user)}


@router.post("/users/{user_id}/reset-password")
def reset_password(user_id: str, admin: dict = Depends(require_admin_token)):
    _target(user_id, admin)
    temporary = secrets.token_urlsafe(12)
    run("UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?",
        (hash_password(temporary), user_id))
    audit(admin.get("email") or "service", "user.password_reset", user_id)
    return {"temporary_password": temporary}


@router.delete("/users/{user_id}")
def delete_user(user_id: str, admin: dict = Depends(require_admin_token)):
    _target(user_id, admin)
    for media_file in rows("SELECT path FROM media_files WHERE owner_id = ?", (user_id,)):
        Path(media_file["path"]).unlink(missing_ok=True)
    for item in rows("SELECT id FROM connections WHERE owner_id = ? AND platform = 'whatsapp'", (user_id,)):
        whatsapp.remove(connections.get(item["id"], user_id))
    for item in rows("SELECT id FROM connections WHERE owner_id = ? AND platform IN ('youtube', 'gdrive')", (user_id,)):
        oauth.revoke_google(connections.get(item["id"], user_id))
    run("DELETE FROM automation_seen WHERE automation_id IN (SELECT id FROM automations WHERE owner_id = ?)", (user_id,))
    for table in ("automations", "connections", "media_files", "publish_posts", "snippets", "edit_jobs",
                  "comment_rules", "comment_events"):
        run(f"DELETE FROM {table} WHERE owner_id = ?", (user_id,))
    for table in ("user_ai_keys", "queue_slots", "usage_events"):
        run(f"DELETE FROM {table} WHERE user_id = ?", (user_id,))
    run("DELETE FROM users WHERE id = ?", (user_id,))
    audit(admin.get("email") or "service", "user.deleted", user_id)
    return {"success": True}


@router.get("/integrations")
def get_integrations():
    return {"integrations": integrations.describe(), "admin_email": settings.ADMIN_EMAIL}


@router.put("/integrations/{provider}")
def put_integration(provider: str, values: dict[str, str], admin: dict = Depends(require_admin_token)):
    if provider not in integrations.PROVIDERS:
        raise HTTPException(status_code=404, detail="Unknown integration")
    integrations.save_config(provider, values)
    audit(admin.get("email") or "service", "integration.saved", provider)
    return {"success": True, "configured": integrations.is_configured(provider)}


@router.delete("/integrations/{provider}")
def remove_integration(provider: str, admin: dict = Depends(require_admin_token)):
    integrations.delete_config(provider)
    audit(admin.get("email") or "service", "integration.removed", provider)
    return {"success": True}


@router.post("/integrations/{provider}/check")
def check_integration(provider: str):
    if provider not in integrations.PROVIDERS or provider == "smtp":
        raise HTTPException(status_code=404, detail="Unknown integration")
    ok, message = integrations.verify(provider)
    if not ok:
        raise HTTPException(status_code=400, detail=message)
    return {"success": True, "message": message}


@router.post("/integrations/smtp/test")
def test_email():
    ok, detail = send_mail(settings.ADMIN_EMAIL, "OmniStudio test email", "Approval emails are working.")
    if not ok:
        raise HTTPException(status_code=400, detail=detail)
    return {"success": True, "sent_to": settings.ADMIN_EMAIL}


class CallbackRequest(BaseModel):
    url: str = Field(max_length=4000)


def _higgs(reply: dict) -> dict:
    if reply.get("error"):
        raise HTTPException(status_code=400, detail=reply["error"])
    return reply


@router.post("/higgsfield/login")
def higgsfield_login(admin: dict = Depends(require_admin_token)):
    return _higgs(higgsfield.login_start())


@router.post("/higgsfield/callback")
def higgsfield_callback(payload: CallbackRequest, admin: dict = Depends(require_admin_token)):
    reply = _higgs(higgsfield.login_finish(payload.url))
    audit(admin.get("email") or "service", "higgsfield.login", "")
    return reply


@router.post("/higgsfield/logout")
def higgsfield_logout(admin: dict = Depends(require_admin_token)):
    reply = higgsfield.logout()
    audit(admin.get("email") or "service", "higgsfield.logout", "")
    return reply


@router.get("/higgsfield")
def higgsfield_status():
    return higgsfield.status()


@router.get("/audit")
def audit_trail():
    # show people, not internal ids
    events = rows("SELECT a.actor, a.action, a.target, a.created_at, u.email AS target_email, u.name AS target_name "
                  "FROM audit_events a LEFT JOIN users u ON u.id = a.target ORDER BY a.id DESC LIMIT 300")
    return {"events": events}


@router.get("/setup")
def setup_status():
    """What is connected, and the exact addresses each developer console asks for."""
    site = public_url().rstrip("/")
    host = urlparse(site).hostname or ""
    apps = integrations.describe()
    return {
        "urls": {"Home page": f"{site}/about", "Privacy policy": f"{site}/privacy", "Terms of service": f"{site}/terms",
                 "Data deletion": f"{site}/privacy#data-deletion",
                 "Authorized domain": ".".join(host.split(".")[-2:])},
        "apps": [{"provider": a["provider"], "label": a["label"], "configured": a["configured"],
                  "redirect_uri": a["redirect_uri"], "webhook_url": a["webhook_url"], "verify_token": a["verify_token"],
                  "console": a["console"]} for a in apps],
    }


@router.get("/models")
def live_models():
    """What the providers offer today with the server's keys, so new models are visible at once."""
    result = []
    for provider, key in (("gemini", settings.GEMINI_API_KEY), ("openai", settings.OPENAI_API_KEY)):
        if not key:
            continue
        try:
            result.append({"provider": provider, "models": ai.list_models(provider, key)})
        except ai.AIError as exc:
            result.append({"provider": provider, "models": [], "error": str(exc)})
    higgs = higgsfield.models()
    if higgs:
        result.append({"provider": "higgsfield", "models": higgs})
    return {"providers": result}
