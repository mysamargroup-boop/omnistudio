"""Public sign-in, registration and email approval, plus the signed-in user's own account."""
import hmac
import html
import secrets
from datetime import timedelta

from fastapi import APIRouter, Depends, Form, HTTPException, Request, Response
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field

from auth import get_current_user_or_token
from config import settings
from hub import oauth
from hub.db import audit, row, run
from hub.integrations import is_configured, public_url
from hub.mailer import send_mail
from hub.users import (EMAIL_RE, activation_matches, create_session_token, create_user, get_user, get_user_by_email,
                       hash_password, issue_activation_code, public_user, sign, unsign, verify_password)
from limiter import limiter

public_router = APIRouter(prefix="/api/auth", tags=["Authentication"])
account_router = APIRouter(prefix="/api/accounts", tags=["My Account"])

MIN_PASSWORD = 10
SUBMITTED = "Request submitted. You can sign in after the admin approves your account."


class RegisterRequest(BaseModel):
    email: str = Field(max_length=200)
    name: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=MIN_PASSWORD, max_length=200)
    setup_code: str = Field(default="", max_length=200)


class LoginRequest(BaseModel):
    email: str = Field(max_length=200)
    password: str = Field(max_length=200)
    code: str = Field(default="", max_length=20)


class PasswordRequest(BaseModel):
    current_password: str = Field(max_length=200)
    new_password: str = Field(min_length=MIN_PASSWORD, max_length=200)


class ForgotRequest(BaseModel):
    email: str = Field(max_length=200)


class ResetRequest(BaseModel):
    token: str = Field(max_length=2000)
    password: str = Field(min_length=MIN_PASSWORD, max_length=200)


def send_activation(user: dict) -> str | None:
    """Email a fresh code. Returns the code only when it could not be emailed, so the admin can pass it on."""
    code = issue_activation_code(user["id"])
    sent, _ = send_mail(user["email"], "Your OmniStudio account is approved",
                        f"Your account was approved.\n\nYour activation code: {code}\n\n"
                        f"Sign in at {public_url()}/login with your email, password and this code "
                        "(needed only the first time).")
    return None if sent else code


def set_status(user_id: str, approve: bool, actor: str) -> str | None:
    """Shared by the admin panel and the email link. Returns an undelivered activation code, if any."""
    before = get_user(user_id)
    status = "active" if approve else "rejected"
    run("UPDATE users SET status = ?, token_version = token_version + 1, "
        "approved_at = CASE WHEN ? = 'active' THEN CURRENT_TIMESTAMP ELSE approved_at END WHERE id = ?",
        (status, status, user_id))
    audit(actor, f"user.{status}", user_id)
    user = get_user(user_id)
    if not approve:
        send_mail(user["email"], "Your OmniStudio account", "Your account request was not approved.")
        return None
    if before["status"] == "pending" and not user["google_sub"]:
        return send_activation(user)
    send_mail(user["email"], "Your OmniStudio account is active", f"Sign in at {public_url()}/login")
    return None


def _notify_admin(user: dict) -> None:
    token = sign({"sub": user["id"], "auth_type": "approve"}, timedelta(days=7))
    send_mail(settings.ADMIN_EMAIL, f"OmniStudio: approval needed for {user['email']}",
              f"{user['name']} <{user['email']}> asked for an account.\n\n"
              f"Approve or reject: {public_url()}/api/auth/approve?token={token}\n\n"
              f"Or open {public_url()}/hq")


@public_router.post("/register")
@limiter.limit("5/minute")
def register(payload: RegisterRequest, request: Request):
    email = payload.email.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Enter a valid email address.")
    existing = get_user_by_email(email)
    if email == settings.ADMIN_EMAIL.strip().lower():
        code = settings.ADMIN_SETUP_CODE
        if not code or not hmac.compare_digest(payload.setup_code.strip().encode(), code.encode()):
            raise HTTPException(status_code=403, detail="The admin account needs the server setup code.")
        if existing:
            raise HTTPException(status_code=409, detail="The admin account already exists. Please sign in.")
        user = create_user(email, payload.name, payload.password, role="admin", status="active")
        # Adopt posts created before accounts existed.
        run("UPDATE publish_posts SET owner_id = ? WHERE owner_id IS NULL", (user["id"],))
        audit(email, "admin.bootstrap", user["id"])
        return {"status": "active", "message": "Admin account created.",
                "access_token": create_session_token(user), "user": public_user(user)}
    if not existing:
        user = create_user(email, payload.name, payload.password)
        audit(email, "user.requested", user["id"])
        _notify_admin(user)
        send_mail(email, "OmniStudio: we received your request",
                  f"Hello {user['name']},\n\nYour account request reached the admin. "
                  "You will get another email, with your activation code, once it is approved.")
    return {"status": "pending", "message": SUBMITTED}


@public_router.post("/login")
@limiter.limit("10/minute")
def login(payload: LoginRequest, request: Request):
    email = payload.email.strip().lower()
    # Per-account lockout: client IPs can be spoofed on directly exposed ports.
    failures = row("SELECT COUNT(*) AS n FROM audit_events WHERE action = 'login.failed' AND target = ? "
                   "AND created_at > datetime('now', '-15 minutes')", (email,))["n"]
    if failures >= 10:
        raise HTTPException(status_code=429, detail="Too many attempts. Try again in 15 minutes.")
    user = get_user_by_email(email)
    if not user or not verify_password(payload.password, user["password_hash"]):
        audit("anonymous", "login.failed", email)
        raise HTTPException(status_code=401, detail="Wrong email or password.")
    if user["status"] != "active":
        messages = {"pending": "Your account is waiting for admin approval.",
                    "rejected": "Your account request was not approved.",
                    "suspended": "Your account is suspended. Contact the admin."}
        raise HTTPException(status_code=403, detail=messages.get(user["status"], "Account is not active."))
    if user["activation_hash"]:
        if not payload.code.strip():
            raise HTTPException(status_code=428, detail="Enter the activation code from your approval email.")
        if not activation_matches(user, payload.code):
            audit("anonymous", "login.failed", email)
            raise HTTPException(status_code=401, detail="Wrong activation code.")
        run("UPDATE users SET activation_hash = NULL WHERE id = ?", (user["id"],))
    return {"access_token": create_session_token(user), "user": public_user(user)}


@public_router.get("/options")
def options():
    return {"google": is_configured("google")}


@public_router.post("/google/start")
@limiter.limit("20/minute")
def google_start(request: Request, response: Response):
    try:
        url, state = oauth.start("", "login")
    except oauth.ConnectError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    secure = request.headers.get("x-forwarded-proto", request.url.scheme) == "https"
    response.set_cookie(f"oauth_{state[:16]}", state, max_age=600, httponly=True, secure=secure,
                        samesite="lax", path="/api/oauth")
    return {"url": url}


def google_sign_in(profile: dict) -> tuple[str, str | None]:
    """profile = Google's verified userinfo. Returns (message, session token or None)."""
    email = str(profile.get("email", "")).strip().lower()
    if not profile.get("email_verified") or not EMAIL_RE.match(email):
        return "Google did not confirm this email address.", None
    user = get_user_by_email(email)
    unusable = lambda: hash_password(secrets.token_urlsafe(32))
    if not user:
        if email == settings.ADMIN_EMAIL.strip().lower():
            return "Create the admin account first, on the admin page with the setup code.", None
        user = create_user(email, str(profile.get("name") or email.split("@")[0])[:80], secrets.token_urlsafe(32))
        run("UPDATE users SET google_sub = ? WHERE id = ?", (profile.get("sub"), user["id"]))
        audit(email, "user.requested.google", user["id"])
        _notify_admin(user)
        return SUBMITTED, None
    # A password nobody proved to own (pending or never activated) is discarded: Google proved the mailbox.
    if not user["google_sub"] and (user["status"] == "pending" or user["activation_hash"]):
        run("UPDATE users SET password_hash = ? WHERE id = ?", (unusable(), user["id"]))
    run("UPDATE users SET google_sub = ?, activation_hash = NULL WHERE id = ?", (profile.get("sub"), user["id"]))
    if user["status"] != "active":
        return {"pending": "Your account is waiting for admin approval.",
                "suspended": "Your account is suspended. Contact the admin."}.get(
                    user["status"], "Your account request was not approved."), None
    audit(email, "login.google", user["id"])
    return "Signed in.", create_session_token(get_user(user["id"]))


@public_router.post("/forgot")
@limiter.limit("5/minute")
def forgot_password(payload: ForgotRequest, request: Request):
    """The answer is the same whether or not the account exists."""
    email = payload.email.strip().lower()
    user = get_user_by_email(email)
    enabled = is_configured("smtp")
    if user and user["status"] == "active":
        if enabled:
            token = sign({"sub": user["id"], "auth_type": "reset", "tv": user["token_version"]}, timedelta(hours=1))
            # in the URL fragment, so the token never reaches server logs
            send_mail(email, "OmniStudio: reset your password",
                      f"Open this link within one hour to choose a new password:\n{public_url()}/reset#{token}\n\n"
                      "If you did not ask for this, ignore this email.")
        else:
            audit("anonymous", "password.requested", user["id"])
    return {"email_enabled": enabled,
            "message": "If that account exists, a reset link is on its way to the email." if enabled else
            "Email is not set up on this site yet. Ask your admin to reset your password; your request was noted."}


@public_router.post("/reset")
@limiter.limit("10/minute")
def reset_with_link(payload: ResetRequest, request: Request):
    claims = unsign(payload.token, "reset")
    user = get_user(claims["sub"]) if claims else None
    # token_version moves on every password change, so a link works only once
    if not user or user["status"] != "active" or user["token_version"] != claims.get("tv"):
        raise HTTPException(status_code=400, detail="This reset link has expired or was already used.")
    run("UPDATE users SET password_hash = ?, activation_hash = NULL, token_version = token_version + 1 WHERE id = ?",
        (hash_password(payload.password), user["id"]))
    audit(user["email"], "password.reset_by_email", user["id"])
    return {"success": True, "message": "Password changed. You can sign in now."}


def _page(body: str) -> HTMLResponse:
    return HTMLResponse(
        "<!DOCTYPE html><meta charset=utf-8><meta name=viewport content='width=device-width'>"
        f"<title>OmniStudio</title><body style='font-family:system-ui;max-width:420px;margin:60px auto;padding:0 20px'>{body}",
        headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})


def _pending_from(token: str) -> dict | None:
    claims = unsign(token, "approve")
    user = get_user(claims["sub"]) if claims else None
    return user if user and user["status"] == "pending" else None


@public_router.get("/approve", response_class=HTMLResponse)
def approve_page(token: str):
    # GET only shows buttons: mail scanners open links and must not approve anyone.
    user = _pending_from(token)
    if not user:
        return _page("<h3>This request is already handled or the link expired.</h3>")
    return _page(
        f"<h3>Account request</h3><p><b>{html.escape(user['name'])}</b><br>{html.escape(user['email'])}</p>"
        f"<form method=post><input type=hidden name=token value='{html.escape(token)}'>"
        "<button name=decision value=approve style='padding:10px 18px'>Approve</button> "
        "<button name=decision value=reject style='padding:10px 18px'>Reject</button></form>")


@public_router.post("/approve", response_class=HTMLResponse)
def approve_submit(token: str = Form(), decision: str = Form()):
    user = _pending_from(token)
    if not user or decision not in ("approve", "reject"):
        return _page("<h3>This request is already handled or the link expired.</h3>")
    code = set_status(user["id"], decision == "approve", "email-link")
    extra = f"<p>The email could not be sent. Give them this activation code: <b>{code}</b></p>" if code else ""
    return _page(f"<h3>{'Approved' if decision == 'approve' else 'Rejected'}: {html.escape(user['email'])}</h3>{extra}")


def _current(identity: dict) -> dict:
    if not identity.get("user_id"):
        raise HTTPException(status_code=400, detail="Sign in with a user account.")
    return get_user(identity["user_id"])


@account_router.get("/me")
def me(identity: dict = Depends(get_current_user_or_token)):
    return {"user": public_user(_current(identity))}


@account_router.post("/password")
def change_password(payload: PasswordRequest, identity: dict = Depends(get_current_user_or_token)):
    user = _current(identity)
    if not verify_password(payload.current_password, user["password_hash"]):
        raise HTTPException(status_code=400, detail="Current password is wrong.")
    run("UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?",
        (hash_password(payload.new_password), user["id"]))
    audit(user["email"], "password.changed", user["id"])
    return {"access_token": create_session_token(get_user(user["id"]))}
