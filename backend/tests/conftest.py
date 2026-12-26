"""Shared test setup: a long service token and the schema (TestClient skips startup events)."""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest  # noqa: E402

from config import settings  # noqa: E402

# PG_TEST_URL runs the same tests on a throwaway Postgres database (never the live one): it is emptied before each test.
PG_TEST_URL = os.environ.get("PG_TEST_URL", "")
if PG_TEST_URL:
    assert PG_TEST_URL.rstrip("/").rsplit("/", 1)[-1].endswith("_test"), "PG_TEST_URL must name a *_test database"
    settings.DATABASE_URL = PG_TEST_URL
from database import init_database  # noqa: E402
from hub.db import init_hub_db  # noqa: E402


if len(settings.BACKEND_API_TOKEN) < 16:
    settings.BACKEND_API_TOKEN = "pytest-only-service-token-000000"

def _empty_pg() -> None:
    import psycopg2

    import database
    from services.pg_compat import PgConnection

    if database._pg_pool is not None:
        database._pg_pool.closeall()
        database._pg_pool = None
    PgConnection._keys.clear()
    conn = psycopg2.connect(PG_TEST_URL)
    conn.autocommit = True
    conn.cursor().execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public;")
    conn.close()


if PG_TEST_URL:
    _empty_pg()
init_database()
init_hub_db()


@pytest.fixture(autouse=True)
def _fresh_postgres():
    if PG_TEST_URL:
        _empty_pg()
        init_database()
        init_hub_db()
    yield
