"""Shared test setup: a long service token and the schema (TestClient skips startup events)."""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
# Tests must never write into the real Supabase project.
os.environ["SUPABASE_URL"] = ""
os.environ["SUPABASE_ANON_KEY"] = ""

from config import settings  # noqa: E402
from database import init_database  # noqa: E402
from hub.db import init_hub_db  # noqa: E402

settings.SUPABASE_URL = settings.SUPABASE_ANON_KEY = ""

if len(settings.BACKEND_API_TOKEN) < 16:
    settings.BACKEND_API_TOKEN = "pytest-only-service-token-000000"

init_database()
init_hub_db()
