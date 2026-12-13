"""Authentication and authorization boundary for all non-public API endpoints."""

import hmac
from typing import Any

from fastapi import Header, HTTPException, Query, Request, status

from config import settings
from hub.permissions import allows, effective_permissions, required_permission
from hub.users import user_from_token
from security_logger import audit_log


def _bearer_token(authorization: str | None) -> str | None:
    if not authorization or not authorization.lower().startswith("bearer "):
        return None
    token = authorization[7:].strip()
    return token or None


def _is_service_token(token: str) -> bool:
    """Server-to-server secrets. They must never be shipped to a browser."""
    # short values (like a PIN) are never accepted as a service secret
    return any(len(secret) >= 12 and hmac.compare_digest(token, secret)
               for secret in (settings.BACKEND_API_TOKEN, settings.ADMIN_API_TOKEN))


def _identify(request: Request, token: str | None) -> dict[str, Any]:
    if token and _is_service_token(token):
        return {"auth_type": "service_token", "user_id": None, "role": "admin", "permissions": ["*"]}
    user = user_from_token(token) if token else None
    if not user:
        audit_log("auth.invalid", ip=request.client.host if request.client else "unknown",
                  reason="invalid_token" if token else "missing_bearer_token")
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Please sign in again.")
    return {"auth_type": "user", "user_id": user["id"], "email": user["email"], "role": user["role"],
            "permissions": effective_permissions(user)}


async def get_current_user_or_token(
    request: Request,
    authorization: str | None = Header(default=None),
    access_token: str | None = Query(default=None),
) -> dict[str, Any]:
    """Identify the caller, then enforce the permission required by the requested path."""
    # ``access_token`` exists solely for browser media elements, which cannot
    # send Authorization headers. API clients should always use the header.
    identity = _identify(request, _bearer_token(authorization) or access_token)
    needed = required_permission(request.url.path)
    if not allows(identity["permissions"], needed):
        audit_log("auth.denied", ip=request.client.host if request.client else "unknown", reason=needed)
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="You don't have access to this feature. Ask the admin.")
    return identity


async def require_admin_token(request: Request, authorization: str | None = Header(default=None)) -> dict[str, Any]:
    """Administrator user or server token only."""
    identity = _identify(request, _bearer_token(authorization))
    if "*" not in identity["permissions"]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Administrator role required")
    return identity
