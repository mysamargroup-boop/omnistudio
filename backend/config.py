import os
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent
OUTPUT_DIR = BASE_DIR / "outputs"
ENV_FILE = BASE_DIR / ".env"

class Settings(BaseSettings):
    OPENAI_API_KEY: str = ""
    ELEVENLABS_API_KEY: str = ""
    REPLICATE_API_TOKEN: str = ""
    GEMINI_API_KEY: str = ""
    SARVAM_API_KEY: str = ""
    FAL_KEY: str = ""
    ANTHROPIC_API_KEY: str = ""
    
    # Database (Supabase PostgreSQL / Neon / SQLite fallback)
    DATABASE_URL: str = ""
    SUPABASE_URL: str = ""
    SUPABASE_ANON_KEY: str = ""
    SUPABASE_SERVICE_ROLE_KEY: str = ""  # server only; needed once row level security is on
    
    # Cloud Object Storage (Cloudflare R2 or S3)
    R2_ACCOUNT_ID: str = ""
    R2_ACCESS_KEY_ID: str = ""
    R2_SECRET_ACCESS_KEY: str = ""
    R2_BUCKET_NAME: str = ""
    R2_PUBLIC_DOMAIN: str = ""
    
    # Paths
    BASE_DIR: Path = BASE_DIR
    OUTPUTS_PATH: Path = OUTPUT_DIR
    IMAGES_PATH: Path = OUTPUT_DIR / "images"
    VIDEOS_PATH: Path = OUTPUT_DIR / "videos"
    AUDIO_PATH: Path = OUTPUT_DIR / "audio"
    FINAL_PATH: Path = OUTPUT_DIR / "final"
    TRASH_PATH: Path = OUTPUT_DIR / "trash"
    
    # Authentication & Security
    ENCRYPTION_KEY: str = ""
    STUDIO_PASSCODE: str = ""  # legacy, no longer grants access
    ADMIN_EMAIL: str = "mysamargroup@gmail.com"
    ADMIN_SETUP_CODE: str = ""
    PUBLIC_URL: str = "https://vid.flairloop.com"
    BACKEND_API_TOKEN: str = ""
    ADMIN_API_TOKEN: str = ""
    JWT_SECRET: str = ""
    SUPABASE_JWT_SECRET: str = ""
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRY_HOURS: int = 12

    # Social Media API Keys (BYOK Direct Integrations)
    META_ACCESS_TOKEN: str = ""
    META_APP_ID: str = ""
    META_APP_SECRET: str = ""
    INSTAGRAM_ACCOUNT_ID: str = ""
    FACEBOOK_PAGE_ID: str = ""
    
    TWITTER_API_KEY: str = ""
    TWITTER_API_SECRET: str = ""
    TWITTER_BEARER_TOKEN: str = ""
    TWITTER_ACCESS_TOKEN: str = ""
    TWITTER_ACCESS_SECRET: str = ""
    
    YOUTUBE_API_KEY: str = ""
    YOUTUBE_CLIENT_ID: str = ""
    YOUTUBE_CLIENT_SECRET: str = ""
    YOUTUBE_REFRESH_TOKEN: str = ""
    
    LINKEDIN_CLIENT_ID: str = ""
    LINKEDIN_CLIENT_SECRET: str = ""
    LINKEDIN_ACCESS_TOKEN: str = ""
    LINKEDIN_ORGANIZATION_ID: str = ""
    
    TIKTOK_CLIENT_KEY: str = ""
    TIKTOK_CLIENT_SECRET: str = ""
    TIKTOK_ACCESS_TOKEN: str = ""
    
    PINTEREST_APP_ID: str = ""
    PINTEREST_APP_SECRET: str = ""
    PINTEREST_ACCESS_TOKEN: str = ""
    
    TELEGRAM_BOT_TOKEN: str = ""
    TELEGRAM_CHAT_ID: str = ""

    # Server settings
    HOST: str = "0.0.0.0"
    PORT: int = 8000
    ENVIRONMENT: str = "development"
    CORS_ORIGINS: str = ""

    def get_cors_origins(self) -> list[str]:
        """
        Whitelist allowed CORS origins.
        Merges secure defaults with environment-configured origins.
        Wildcard '*' is strictly prohibited for security.
        """
        defaults = [
            "http://localhost:3000",
            "http://localhost:3050",
            "http://localhost:3060",
            "http://127.0.0.1:3000",
            "http://127.0.0.1:3050",
            "http://127.0.0.1:3060",
            "http://31.97.231.218:3050",
            "http://31.97.231.218:3060",
            "http://31.97.231.218",
            "https://vid.flairloop.com",
            "http://vid.flairloop.com",
            "https://www.vid.flairloop.com",
            "http://www.vid.flairloop.com",
            "https://31-97-231-218.sslip.io",
            "http://31-97-231-218.sslip.io",
        ]
        origins = list(defaults)
        raw = (self.CORS_ORIGINS or "").strip()
        if raw:
            if raw.startswith("[") and raw.endswith("]"):
                try:
                    import json
                    parsed = json.loads(raw)
                    if isinstance(parsed, list):
                        for o in parsed:
                            item = str(o).strip().rstrip("/")
                            if item and item != "*" and item not in origins:
                                origins.append(item)
                except Exception:
                    pass
            else:
                for part in raw.split(","):
                    item = part.strip().rstrip("/")
                    if item and item != "*" and item not in origins:
                        origins.append(item)
        return origins

    model_config = SettingsConfigDict(
        env_file=str(ENV_FILE),
        extra="ignore",
    )

settings = Settings()

# Ensure directories exist
for path in [
    settings.IMAGES_PATH,
    settings.VIDEOS_PATH,
    settings.AUDIO_PATH,
    settings.FINAL_PATH,
    settings.TRASH_PATH,
    settings.TRASH_PATH / "images",
    settings.TRASH_PATH / "videos",
    settings.TRASH_PATH / "audio",
    settings.TRASH_PATH / "final",
]:
    path.mkdir(parents=True, exist_ok=True)

import threading

_env_lock = threading.Lock()

ALLOWED_CONFIG_KEYS = {
    "OPENAI_API_KEY", "ELEVENLABS_API_KEY", "REPLICATE_API_TOKEN", "GEMINI_API_KEY", "SARVAM_API_KEY",
    "FAL_KEY", "ANTHROPIC_API_KEY",
    "DATABASE_URL", "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY",
    "R2_BUCKET_NAME", "R2_PUBLIC_DOMAIN", "BACKEND_API_TOKEN", "JWT_SECRET",
    "SUPABASE_JWT_SECRET", "ACCESS_PIN", "STUDIO_PASSCODE", "ENABLE_LOCAL_AUTH", "ENVIRONMENT",
    "CORS_ORIGINS", "LOG_LEVEL",
    # Social Media API Keys
    "META_ACCESS_TOKEN", "META_APP_ID", "META_APP_SECRET", "INSTAGRAM_ACCOUNT_ID", "FACEBOOK_PAGE_ID",
    "TWITTER_API_KEY", "TWITTER_API_SECRET", "TWITTER_BEARER_TOKEN", "TWITTER_ACCESS_TOKEN", "TWITTER_ACCESS_SECRET",
    "YOUTUBE_API_KEY", "YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET", "YOUTUBE_REFRESH_TOKEN",
    "LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET", "LINKEDIN_ACCESS_TOKEN", "LINKEDIN_ORGANIZATION_ID",
    "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "TIKTOK_ACCESS_TOKEN",
    "PINTEREST_APP_ID", "PINTEREST_APP_SECRET", "PINTEREST_ACCESS_TOKEN",
    "TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID",
}

def save_api_keys(keys: dict[str, str]):
    """Persist API keys to .env and update current runtime settings with thread-safety and key allowlist."""
    with _env_lock:
        env_content = {}
        if ENV_FILE.exists():
            with open(ENV_FILE, "r", encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if line and not line.startswith("#") and "=" in line:
                        k, v = line.split("=", 1)
                        env_content[k.strip()] = v.strip()
        
        for k, v in keys.items():
            clean_k = k.strip()
            # Only allow whitelisted config keys to prevent arbitrary env injection
            if clean_k in ALLOWED_CONFIG_KEYS and v is not None:
                clean_v = str(v).strip()
                env_content[clean_k] = clean_v
                if hasattr(settings, clean_k):
                    setattr(settings, clean_k, clean_v)
                os.environ[clean_k] = clean_v
                    
        with open(ENV_FILE, "w", encoding="utf-8") as f:
            for k, v in env_content.items():
                f.write(f"{k}={v}\n")
                
        return get_key_status()

def get_key_status():
    """Check which keys are configured"""
    return {
        "openai": bool(settings.OPENAI_API_KEY),
        "elevenlabs": bool(settings.ELEVENLABS_API_KEY),
        "replicate": bool(settings.REPLICATE_API_TOKEN),
        "gemini": bool(settings.GEMINI_API_KEY),
        "sarvam": bool(settings.SARVAM_API_KEY),
        "fal": bool(settings.FAL_KEY),
        "anthropic": bool(settings.ANTHROPIC_API_KEY),
        "database": bool(settings.DATABASE_URL),
        "r2_storage": bool(settings.R2_ACCESS_KEY_ID and settings.R2_SECRET_ACCESS_KEY),
        "studio_auth": bool(settings.BACKEND_API_TOKEN or settings.JWT_SECRET or settings.SUPABASE_JWT_SECRET),
        "edge_tts": True,  # Free built-in fallback
        "ffmpeg": True,
        # Social Media Keys Status
        "meta": bool(settings.META_ACCESS_TOKEN or (settings.META_APP_ID and settings.META_APP_SECRET)),
        "instagram": bool(settings.INSTAGRAM_ACCOUNT_ID and (settings.META_ACCESS_TOKEN or settings.META_APP_ID)),
        "facebook": bool(settings.FACEBOOK_PAGE_ID and (settings.META_ACCESS_TOKEN or settings.META_APP_ID)),
        "twitter": bool(settings.TWITTER_BEARER_TOKEN or (settings.TWITTER_API_KEY and settings.TWITTER_ACCESS_TOKEN)),
        "youtube": bool(settings.YOUTUBE_API_KEY or (settings.YOUTUBE_CLIENT_ID and settings.YOUTUBE_REFRESH_TOKEN)),
        "linkedin": bool(settings.LINKEDIN_ACCESS_TOKEN or (settings.LINKEDIN_CLIENT_ID and settings.LINKEDIN_CLIENT_SECRET)),
        "tiktok": bool(settings.TIKTOK_ACCESS_TOKEN or (settings.TIKTOK_CLIENT_KEY and settings.TIKTOK_CLIENT_SECRET)),
        "pinterest": bool(settings.PINTEREST_ACCESS_TOKEN or settings.PINTEREST_APP_ID),
        "telegram": bool(settings.TELEGRAM_BOT_TOKEN and settings.TELEGRAM_CHAT_ID),
    }
