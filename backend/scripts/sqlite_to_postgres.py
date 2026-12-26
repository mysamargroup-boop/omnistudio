"""Copy every table of an OmniStudio SQLite file into OmniStudio's own Postgres (DATABASE_URL), in one transaction.

    DATABASE_URL=postgresql://... python scripts/sqlite_to_postgres.py /path/to/snapshot.db

Refuses to run if the Postgres tables already hold data. The schema comes from the app itself (init_database and
init_hub_db), so Postgres gets exactly what the code expects; tables or columns that exist only in the old file
are added with matching types. Row counts are compared at the end and nothing is kept unless every table matches.
Prints table names and counts only, never values.
"""
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from config import settings  # noqa: E402

import database  # noqa: E402
from database import init_database, is_postgres  # noqa: E402
from hub.db import init_hub_db  # noqa: E402
from services.pg_compat import translate_ddl  # noqa: E402

TYPES = {"INTEGER": "BIGINT", "INT": "BIGINT", "REAL": "DOUBLE PRECISION", "BLOB": "BYTEA", "": "TEXT"}


def pg_type(sqlite_type: str) -> str:
    base = (sqlite_type or "").upper().split("(")[0].strip()
    return TYPES.get(base, "TEXT" if base in ("TEXT", "DATETIME", "TIMESTAMP", "VARCHAR", "CHAR", "JSON") else "TEXT")


def main(source: str) -> int:
    if not is_postgres():
        print("DATABASE_URL must point at Postgres")
        return 2
    if not Path(source).exists():
        print(f"No such file: {source}")
        return 2
    print(f"Target: {settings.DATABASE_URL.split('@')[-1]}")
    init_database()
    init_hub_db()

    old = sqlite3.connect(f"file:{source}?mode=ro", uri=True)
    old.row_factory = sqlite3.Row
    tables = [r["name"] for r in old.execute("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
    import psycopg2
    from psycopg2.extras import execute_values

    pg = psycopg2.connect(settings.DATABASE_URL)
    cur = pg.cursor()
    cur.execute("SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema()")
    existing = {r[0] for r in cur.fetchall()}
    for table in tables:
        if table in existing:
            cur.execute(f'SELECT EXISTS (SELECT 1 FROM "{table}")')
            if cur.fetchone()[0]:
                print(f"Refusing: {table} in Postgres already has rows. Nothing was changed.")
                return 3
    try:
        report = []
        for table in tables:
            columns = [dict(r) for r in old.execute(f'PRAGMA table_info("{table}")')]
            if table not in existing:  # made lazily by some feature: create it from the old definition
                ddl = old.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", (table,)).fetchone()[0]
                for statement in translate_ddl(ddl.replace("CREATE TABLE ", "CREATE TABLE IF NOT EXISTS ", 1)):
                    cur.execute(statement)
            cur.execute("SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = %s",
                        (table,))
            have = {r[0] for r in cur.fetchall()}
            for col in columns:
                if col["name"] not in have:  # an old column the current code no longer creates: keep its data anyway
                    cur.execute(f'ALTER TABLE "{table}" ADD COLUMN "{col["name"]}" {pg_type(col["type"])}')
            names = [c["name"] for c in columns]
            data = [tuple(r) for r in old.execute(f'SELECT {", ".join(chr(34) + n + chr(34) for n in names)} FROM "{table}"')]
            if data:
                execute_values(cur, f'INSERT INTO "{table}" ({", ".join(chr(34) + n + chr(34) for n in names)}) VALUES %s', data,
                               page_size=500)
            # BIGSERIAL ids continue after the copied ones
            for col in columns:
                cur.execute("SELECT pg_get_serial_sequence(%s, %s)", (f'"{table}"', col["name"]))
                seq = cur.fetchone()[0]
                if seq:
                    cur.execute(f'SELECT setval(%s, COALESCE((SELECT MAX("{col["name"]}") FROM "{table}"), 0) + 1, false)', (seq,))
            cur.execute(f'SELECT COUNT(*) FROM "{table}"')
            copied = cur.fetchone()[0]
            report.append((table, len(data), copied))
            if copied != len(data):
                raise RuntimeError(f"{table}: {len(data)} rows in SQLite but {copied} in Postgres")
        pg.commit()
    except Exception as exc:
        pg.rollback()
        print(f"FAILED, nothing was kept: {type(exc).__name__}: {str(exc)[:500]}")
        return 1
    finally:
        old.close()
    width = max(len(t) for t, _, _ in report)
    for table, before, after in report:
        print(f"{table.ljust(width)}  {before:>7}  ->  {after:>7}")
    print(f"OK: {len(report)} tables, {sum(b for _, b, _ in report)} rows copied")
    database._pg_pool and database._pg_pool.closeall()
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else ""))
