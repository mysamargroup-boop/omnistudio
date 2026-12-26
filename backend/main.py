from typing import Optional
from fastapi import FastAPI, Depends, HTTPException, Request, Query
from fastapi.middleware.cors import CORSMiddleware
from pathlib import Path
from fastapi.responses import FileResponse
from path_utils import safe_resolve_output_path

from config import settings
from services.ffmpeg_service import check_ffmpeg
from auth import get_current_user_or_token
from routers import image, video, voice, pipeline, assets, settings as settings_router, analytics, brand_kit, publish, characters, apify, prompts, metadata, skills
from routers import admin, admin_server, auth as auth_router, comments, oauth_public, social, tools, videos, webhooks, whatsapp
import asyncio
from hub import runtime
from fastapi.middleware.gzip import GZipMiddleware

from limiter import limiter
from slowapi.errors import RateLimitExceeded
from slowapi import _rate_limit_exceeded_handler

from structured_logging import setup_structured_logging
from request_id_middleware import RequestIDMiddleware
from timeout_middleware import SlowlorisTimeoutMiddleware

# Initialize structured JSON logging
setup_structured_logging()

app = FastAPI(
    title="OmniStudio AI",
    description="Advanced Multi-Model AI Creative Studio — Personal Edition",
    version="1.0.0",
    docs_url="/docs" if settings.ENABLE_API_DOCS else None,
    redoc_url="/redoc" if settings.ENABLE_API_DOCS else None,
    openapi_url="/openapi.json" if settings.ENABLE_API_DOCS else None,
)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

def custom_openapi():
    if app.openapi_schema:
        return app.openapi_schema
    from fastapi.openapi.utils import get_openapi
    schema = get_openapi(
        title="OmniStudio AI API",
        version="1.0.0",
        description="OmniStudio AI High-End Generative Studio Engine",
        routes=app.routes,
    )
    schema["components"]["securitySchemes"] = {
        "BearerAuth": {
            "type": "http",
            "scheme": "bearer",
            "bearerFormat": "JWT",
            "description": "Token returned by /api/auth/login"
        },
        "ApiKeyAuth": {
            "type": "apiKey",
            "in": "header",
            "name": "X-API-Key",
            "description": "Enter your BACKEND_API_TOKEN or ADMIN_API_TOKEN"
        }
    }
    schema["security"] = [{"BearerAuth": []}, {"ApiKeyAuth": []}]
    app.openapi_schema = schema
    return app.openapi_schema

app.openapi = custom_openapi

@app.on_event("startup")
async def on_startup():
    from database import init_database, load_settings_into_runtime
    from services.cron_service import cron_scheduler
    try:
        from hub.db import init_hub_db
        init_database()
        init_hub_db()
        load_settings_into_runtime()
    except Exception as e:
        import logging
        logging.getLogger("omnistudio").warning("Startup DB init: %s", e)
    try:
        cron_scheduler.start()
    except Exception as e:
        import logging
        logging.getLogger("omnistudio").warning("Startup cron scheduler: %s", e)

@app.on_event("shutdown")
async def on_shutdown():
    from services.cron_service import cron_scheduler
    try:
        cron_scheduler.stop()
    except Exception as e:
        pass

# CORS: Origin whitelist + explicit methods + explicit headers (no wildcard)
SAFE_CORS_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
SAFE_CORS_HEADERS = [
    # Browser standard
    "Accept", "Accept-Language", "Content-Language", "Content-Type", "Content-Length",
    "Origin", "Referer", "User-Agent", "DNT",
    # Authentication (OmniStudio)
    "Authorization", "X-API-Key", "X-Requested-With", "X-Idempotency-Key",
    # Correlation & Tracing
    "X-Request-ID", "X-Correlation-ID",
    "Range",
    # Media uploads
    "X-File-Size", "X-File-Name", "X-File-Type",
    # Fetch metadata
    "sentry-trace", "baggage",
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.get_cors_origins(),
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?|https://vid\.flairloop\.com",
    allow_credentials=True,
    allow_methods=SAFE_CORS_METHODS,
    allow_headers=SAFE_CORS_HEADERS,
    expose_headers=["Content-Disposition", "Content-Length", "X-Request-ID", "X-Correlation-ID", "X-RateLimit-Remaining"],
    max_age=3600,  # Cache preflight responses 1 hour (reduces OPTIONS requests)
)
app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(RequestIDMiddleware)
app.add_middleware(SlowlorisTimeoutMiddleware)


@app.middleware("http")
async def reload_saved_keys(request: Request, call_next):
    # a key saved on one worker must reach the other three
    if runtime.settings_changed():
        await asyncio.to_thread(runtime.refresh_settings)
    return await call_next(request)


# Output files are protected too. StaticFiles would bypass FastAPI dependencies.
outputs_path = Path(__file__).parent / "outputs"
outputs_path.mkdir(parents=True, exist_ok=True)

# Public latency & health benchmark routes (no auth required for live ping)
@app.get("/api/settings/ping")
@app.get("/api/ping")
def ping_benchmark():
    import time
    return {
        "status": "online",
        "timestamp": time.time(),
        "server": "OmniStudio Neural Engine",
        "version": "5.0.0"
    }

# Register all routers with API Key / Passcode validation
api_security = [Depends(get_current_user_or_token)]

app.include_router(image.router, dependencies=api_security)
app.include_router(video.router, dependencies=api_security)
app.include_router(voice.router, dependencies=api_security)
app.include_router(pipeline.router, dependencies=api_security)
app.include_router(assets.router, dependencies=api_security)
app.include_router(settings_router.router, dependencies=api_security)
app.include_router(analytics.router, dependencies=api_security)
app.include_router(brand_kit.router, dependencies=api_security)
app.include_router(publish.router, dependencies=api_security)
app.include_router(characters.router, dependencies=api_security)
app.include_router(apify.router, dependencies=api_security)
app.include_router(prompts.router, dependencies=api_security)
app.include_router(metadata.router, dependencies=api_security)
app.include_router(skills.router, dependencies=api_security)
app.include_router(videos.router, dependencies=api_security)  # before social: /api/social/videos
app.include_router(social.router, dependencies=api_security)
app.include_router(auth_router.account_router, dependencies=api_security)
app.include_router(admin.router, dependencies=api_security)
app.include_router(admin_server.router, dependencies=api_security)
app.include_router(tools.ai_router, dependencies=api_security)
app.include_router(tools.insights_router, dependencies=api_security)
app.include_router(tools.editor_router, dependencies=api_security)
app.include_router(whatsapp.router, dependencies=api_security)
app.include_router(comments.router, dependencies=api_security)
# Public: sign-in, registration and provider callbacks.
app.include_router(auth_router.public_router)
app.include_router(oauth_public.router)
app.include_router(webhooks.router)

try:
    from presentation.api.v2.image_routes import router as image_v2_router
    app.include_router(image_v2_router, dependencies=api_security)
except Exception as e:
    import logging
    logging.getLogger(__name__).error(f"Failed to load v2 routers: {e}")


@app.get("/outputs/trash/{media_type}/{filename:path}", dependencies=api_security)
def serve_trash_output(media_type: str, filename: str, download: Optional[bool] = Query(False)):
    path = safe_resolve_output_path(filename, f"trash/{media_type}", must_exist=True)
    headers = {"Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "Accept-Ranges": "bytes"}
    if download:
        headers["Content-Disposition"] = f'attachment; filename="{Path(filename).name}"'
    return FileResponse(path, headers=headers)


@app.get("/outputs/{media_type}/{filename:path}", dependencies=api_security)
async def serve_output(media_type: str, filename: str, download: Optional[bool] = Query(False), w: Optional[int] = Query(None, ge=16, le=2048)):
    if media_type == "trash":
        raise HTTPException(status_code=400, detail="Use /outputs/trash/<type>/<filename> for trash assets")
    try:
        path = safe_resolve_output_path(filename, media_type, must_exist=True)
    except HTTPException as e:
        if e.status_code == 404:
            # Fallback search in alternate media folders (e.g. images vs final vs publish)
            alt_types = [t for t in ("images", "final", "publish", "videos", "audio") if t != media_type]
            found_path = None
            for alt in alt_types:
                try:
                    alt_p = safe_resolve_output_path(filename, alt, must_exist=True)
                    if alt_p.exists() and alt_p.is_file():
                        found_path = alt_p
                        break
                except Exception:
                    continue
            if found_path:
                path = found_path
            else:
                raise e
        else:
            raise e

    if w and not download:
        import asyncio
        from services.thumbnail_service import get_thumbnail
        thumb = await asyncio.to_thread(get_thumbnail, path, w)
        if thumb is not None:
            return FileResponse(
                thumb,
                media_type="image/webp",
                headers={
                    # Thumbnail filename is content-hashed (mtime+size), so it is safe to cache aggressively
                    "Cache-Control": "public, max-age=2592000, immutable",
                    "Referrer-Policy": "no-referrer",
                },
            )

    # Allow browser caching for media assets (1 day, stale-while-revalidate 7 days) and byte-range streaming for videos
    headers = {
        "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
        "Accept-Ranges": "bytes",
        "Referrer-Policy": "no-referrer",
    }
    if download:
        headers["Content-Disposition"] = f'attachment; filename="{Path(filename).name}"'
    return FileResponse(path, headers=headers)

@app.get("/api/docs", include_in_schema=False)
def api_docs_redirect():
    from fastapi.responses import RedirectResponse
    return RedirectResponse(url="/docs")

@app.get("/api/redoc", include_in_schema=False)
def api_redoc_redirect():
    from fastapi.responses import RedirectResponse
    return RedirectResponse(url="/redoc")

if settings.ENABLE_API_DOCS:
    @app.get("/api/openapi.json", include_in_schema=False)
    def api_openapi_proxy():
        return app.openapi()

@app.get("/api/health")
@app.get("/health")
def health_check():
    ffmpeg = check_ffmpeg()
    return {
        "status": "healthy",
        "ffmpeg": bool(ffmpeg.get("available") if isinstance(ffmpeg, dict) else ffmpeg),
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True, timeout_keep_alive=15)
