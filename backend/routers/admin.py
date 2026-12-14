"""Admin only: users and roles, integration apps, Higgsfield CLI, audit trail."""
import json
import secrets
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from auth import require_admin_token
from config import settings
from hub import higgsfield, integrations
from hub.db import audit, rows, run
from hub.mailer import send_mail
from hub.permissions import GRANTABLE, ROLES
from hub.users import get_user, hash_password, is_primary_admin, list_users, public_user
from routers.auth import send_activation, set_status

router = APIRouter(prefix="/api/admin", tags=["Administration"])


class UserUpdate(BaseModel):
    role: str | None = None
    status: str | None = None
    permissions: list[str] | None = None
    reset_permissions: bool = False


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
    run("DELETE FROM automation_seen WHERE automation_id IN (SELECT id FROM automations WHERE owner_id = ?)", (user_id,))
    for table in ("automations", "connections", "media_files", "publish_posts", "snippets", "edit_jobs"):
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


@router.get("/higgsfield")
def higgsfield_status():
    return higgsfield.status()


@router.get("/audit")
def audit_trail():
    return {"events": rows("SELECT actor, action, target, created_at FROM audit_events ORDER BY id DESC LIMIT 200")}
