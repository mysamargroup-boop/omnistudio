"""Rate limiting configuration for OmniStudio AI.

Uses slowapi with in-memory storage (or Redis when configured) to protect sensitive
endpoints (e.g. PIN verification, settings/keys, generative models) from brute-force
and runaway requests.
"""

from slowapi import Limiter
from starlette.requests import Request


def get_real_client_ip(request: Request) -> str:
    """Client IP as reported by our reverse proxy.

    The proxy appends the address it saw as the last X-Forwarded-For entry; anything before it,
    and headers such as CF-Connecting-IP, can be typed in by the client and must not be trusted.
    """
    forwarded = [p.strip() for p in request.headers.get("x-forwarded-for", "").split(",") if p.strip()]
    if forwarded:
        return forwarded[-1]
    return request.client.host if request.client else "127.0.0.1"


limiter = Limiter(key_func=get_real_client_ip, default_limits=["240/minute"])

