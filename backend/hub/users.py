"""User records, password hashing and session tokens (stdlib scrypt + HS256 JWT)."""
import base64
import hashlib
import hmac
import json
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from jose import JWTError, jwt

from config import settings
from hub.db import row, rows, run
from hub.permissions import effective_permissions

EMAIL_RE = re.compile(r"^[^@\s<>\"']+@[^@\s<>\"']+\.[^@\s<>\"']+$")


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"scrypt${base64.b64encode(salt).decode()}${base64.b64encode(digest).decode()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _, salt, digest = stored.split("$")
        actual = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt), n=2**14, r=8, p=1)
        return hmac.compare_digest(actual, base64.b64decode(digest))
    except (ValueError, TypeError):
        return False


def _hydrate(record: dict | None) -> dict | None:
    if record:
        record["permissions"] = json.loads(record["permissions"]) if record["permissions"] else None
    return record


def get_user(user_id: str) -> dict | None:
    return _hydrate(row("SELECT * FROM users WHERE id = ?", (user_id,)))


def get_user_by_email(email: str) -> dict | None:
    return _hydrate(row("SELECT * FROM users WHERE email = ?", (email.strip().lower(),)))


def public_user(user: dict) -> dict:
    return {
        "id": user["id"], "email": user["email"], "name": user["name"], "role": user["role"],
        "status": user["status"], "permissions": effective_permissions(user),
        "created_at": user["created_at"],
    }


def list_users() -> list[dict]:
    return [public_user(_hydrate(r)) for r in rows("SELECT * FROM users ORDER BY status = 'pending' DESC, created_at")]


def create_user(email: str, name: str, password: str, role: str = "member", status: str = "pending") -> dict:
    user_id = f"usr_{uuid.uuid4().hex[:12]}"
    run(
        "INSERT INTO users (id, email, name, password_hash, role, status, approved_at) "
        "VALUES (?, ?, ?, ?, ?, ?, CASE WHEN ? = 'active' THEN CURRENT_TIMESTAMP END)",
        (user_id, email.strip().lower(), name.strip(), hash_password(password), role, status, status),
    )
    return get_user(user_id)


def sign(payload: dict, ttl: timedelta) -> str:
    if not settings.JWT_SECRET:
        raise RuntimeError("JWT_SECRET must be configured")
    now = datetime.now(timezone.utc)
    return jwt.encode({**payload, "iat": now, "exp": now + ttl}, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)


def unsign(token: str, auth_type: str) -> dict | None:
    if not settings.JWT_SECRET:
        return None
    try:
        claims = jwt.decode(token, settings.JWT_SECRET, algorithms=[settings.JWT_ALGORITHM])
    except JWTError:
        return None
    return claims if claims.get("auth_type") == auth_type else None


def create_session_token(user: dict) -> str:
    return sign({"sub": user["id"], "auth_type": "user", "tv": user["token_version"]},
                timedelta(hours=settings.JWT_EXPIRY_HOURS))


def user_from_token(token: str) -> dict | None:
    """Loads the user on every request so suspension and role changes apply immediately."""
    claims = unsign(token, "user")
    if not claims:
        return None
    user = get_user(claims["sub"])
    if not user or user["status"] != "active" or user["token_version"] != claims.get("tv"):
        return None
    return user
