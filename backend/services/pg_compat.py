"""Run the app's SQLite-flavoured SQL on PostgreSQL.

The code base writes SQL once, in SQLite's dialect. When DATABASE_URL points at Postgres, every statement passes
through `translate` (and table definitions through `translate_ddl`) so the same code works on both:

    ?                              -> %s (outside quotes; literal % doubled)
    INSERT OR IGNORE INTO ...      -> INSERT INTO ... ON CONFLICT DO NOTHING
    INSERT OR REPLACE INTO t (...) -> INSERT INTO t (...) ... ON CONFLICT (primary key) DO UPDATE SET ...
    MAX(a, b) / MIN(a, b)          -> GREATEST(a, b) / LEAST(a, b)       (two-argument scalar forms only)
    datetime('now', '-45 minutes') -> the same 'YYYY-MM-DD HH:MM:SS' UTC text SQLite produces
    CURRENT_TIMESTAMP              -> that text too, so time columns compare and sort exactly as before
    LIKE                           -> ILIKE (SQLite's LIKE ignores case)
    char(10)                       -> chr(10)
    INTEGER PRIMARY KEY AUTOINCREMENT, REAL, DATETIME, BLOB (DDL) -> BIGSERIAL PRIMARY KEY, DOUBLE PRECISION, TEXT, BYTEA
"""
import re
import threading

NOW_TEXT = "to_char(timezone('utc', now()), 'YYYY-MM-DD HH24:MI:SS')"
_UNITS = {"second", "seconds", "minute", "minutes", "hour", "hours", "day", "days", "month", "months", "year", "years"}


def _split_outside_quotes(sql: str):
    """Yield (is_code, text) chunks so string literals are never rewritten."""
    out, start, i, n = [], 0, 0, len(sql)
    while i < n:
        if sql[i] == "'":
            if start < i:
                out.append((True, sql[start:i]))
            j = i + 1
            while j < n:
                if sql[j] == "'" and j + 1 < n and sql[j + 1] == "'":
                    j += 2
                    continue
                if sql[j] == "'":
                    break
                j += 1
            out.append((False, sql[i:j + 1]))
            start = i = j + 1
            continue
        i += 1
    if start < n:
        out.append((True, sql[start:]))
    return out


def _datetime_now(match: re.Match) -> str:
    modifier = match.group(1)
    if not modifier:
        return NOW_TEXT
    amount, unit = modifier.strip().split()
    if unit.lower() not in _UNITS:
        raise ValueError(f"Unsupported datetime modifier: {modifier}")
    return f"to_char(timezone('utc', now()) + interval '{amount} {unit}', 'YYYY-MM-DD HH24:MI:SS')"


def _two_arg_minmax(sql: str) -> str:
    """MAX(a, b) with two top-level arguments is SQLite's scalar max: Postgres calls it GREATEST."""
    result, i = [], 0
    pattern = re.compile(r"\b(MAX|MIN)\s*\(", re.I)
    while True:
        match = pattern.search(sql, i)
        if not match:
            result.append(sql[i:])
            return "".join(result)
        depth, j, commas = 1, match.end(), 0
        while j < len(sql) and depth:
            if sql[j] == "(":
                depth += 1
            elif sql[j] == ")":
                depth -= 1
            elif sql[j] == "," and depth == 1:
                commas += 1
            j += 1
        name = ("GREATEST" if match.group(1).upper() == "MAX" else "LEAST") if commas else match.group(1)
        result.append(sql[i:match.start()] + name + "(")
        i = match.end()


def translate(sql: str, with_params: bool = True, primary_keys=None) -> str:
    # datetime('now', '-1 hour') holds quotes, so it is rewritten before the quote-aware pass
    sql = re.sub(r"datetime\(\s*'now'\s*(?:,\s*'([^']+)')?\s*\)", _datetime_now, sql, flags=re.I)
    pieces = []
    for is_code, text in _split_outside_quotes(sql):
        if is_code:
            text = re.sub(r"\bCURRENT_TIMESTAMP\b", NOW_TEXT, text, flags=re.I)
            text = re.sub(r"\bNOT\s+LIKE\b", "NOT ILIKE", text, flags=re.I)
            text = re.sub(r"(?<!NOT )(?<!I)\bLIKE\b", "ILIKE", text, flags=re.I)
            text = re.sub(r"\bchar\(\s*(\d+)\s*\)", r"chr(\1)", text, flags=re.I)
            if with_params:
                text = text.replace("%", "%%").replace("?", "%s")
        elif with_params:
            text = text.replace("%", "%%")
        pieces.append(text)
    sql = _two_arg_minmax("".join(pieces))
    head = re.match(r"\s*INSERT\s+OR\s+(IGNORE|REPLACE)\s+INTO\s+(\w+)\s*(\(([^)]*)\))?", sql, re.I)
    if head:
        kind, table, columns = head.group(1).upper(), head.group(2), head.group(4)
        sql = re.sub(r"^\s*INSERT\s+OR\s+(IGNORE|REPLACE)\s+INTO", "INSERT INTO", sql, count=1, flags=re.I).rstrip().rstrip(";")
        if kind == "IGNORE":
            sql += " ON CONFLICT DO NOTHING"
        else:
            keys = primary_keys(table) if primary_keys else []
            cols = [c.strip() for c in (columns or "").split(",") if c.strip()]
            if not keys or not cols:
                raise ValueError(f"INSERT OR REPLACE into {table} needs a primary key and a column list")
            rest = [c for c in cols if c not in keys]
            sql += f" ON CONFLICT ({', '.join(keys)}) " + (
                "DO UPDATE SET " + ", ".join(f"{c} = EXCLUDED.{c}" for c in rest) if rest else "DO NOTHING")
    return sql


def translate_ddl(script: str) -> list[str]:
    """CREATE TABLE / INDEX statements, one per item, in Postgres types."""
    script = re.sub(r"--[^\n]*", "", script)
    script = re.sub(r"\bINTEGER\s+PRIMARY\s+KEY\s+AUTOINCREMENT\b", "BIGSERIAL PRIMARY KEY", script, flags=re.I)
    script = re.sub(r"\bDATETIME\b", "TEXT", script, flags=re.I)
    script = re.sub(r"\bTIMESTAMP\b(?!\s*\()", "TEXT", script, flags=re.I)
    script = re.sub(r"\bREAL\b", "DOUBLE PRECISION", script, flags=re.I)
    script = re.sub(r"\bBLOB\b", "BYTEA", script, flags=re.I)
    script = re.sub(r"DEFAULT\s+CURRENT_TIMESTAMP", f"DEFAULT {NOW_TEXT}", script, flags=re.I)
    return [s.strip() for s in script.split(";") if s.strip()]


class Row(dict):
    """Like sqlite3.Row: row["name"], row[0], keys() and dict(row) all work."""

    def __init__(self, columns, values):
        super().__init__(zip(columns, values))
        self._values = tuple(values)

    def __getitem__(self, key):
        if isinstance(key, int):
            return self._values[key]
        return super().__getitem__(key)

    def __iter__(self):  # dict(row) and "for value in row" behave like sqlite3.Row for dict(); keys come from keys()
        return super().__iter__()


class PgCursor:
    def __init__(self, conn: "PgConnection"):
        self._conn = conn
        self._cur = conn.raw.cursor()

    @property
    def rowcount(self) -> int:
        return self._cur.rowcount

    @property
    def description(self):
        return self._cur.description

    def execute(self, sql: str, params=()):
        params = tuple(params) if params is not None else ()
        stripped = sql.strip()
        pragma = re.match(r"PRAGMA\s+table_info\((\w+)\)", stripped, re.I)
        if pragma:  # schema migrations ask which columns a table has
            self._cur.execute("SELECT 0 AS cid, column_name AS name FROM information_schema.columns "
                              "WHERE table_schema = current_schema() AND table_name = %s ORDER BY ordinal_position",
                              (pragma.group(1),))
            return self
        if re.match(r"PRAGMA\b", stripped, re.I):
            return self  # SQLite tuning has no meaning here
        if re.match(r"(CREATE|ALTER)\b", stripped, re.I):  # schema changes: Postgres types, no parameters
            self._cur.execute(translate_ddl(sql)[0])
            return self
        self._cur.execute(translate(sql, bool(params), self._conn.primary_keys), params or None)
        return self

    def executemany(self, sql: str, seq):
        for params in seq:
            self.execute(sql, params)
        return self

    def executescript(self, script: str):
        for statement in translate_ddl(script):
            if statement.upper().startswith(("CREATE", "ALTER", "DROP")):
                self._cur.execute(statement)
            else:
                self.execute(statement)
        return self

    def _wrap(self, values):
        return Row([d[0] for d in self._cur.description], values) if values is not None else None

    def fetchone(self):
        if self._cur.description is None:
            return None
        return self._wrap(self._cur.fetchone())

    def fetchall(self):
        if self._cur.description is None:
            return []
        return [self._wrap(v) for v in self._cur.fetchall()]

    def fetchmany(self, size=None):
        return [self._wrap(v) for v in self._cur.fetchmany(size or self._cur.arraysize)]

    def __iter__(self):
        return iter(self.fetchall())

    def close(self):
        self._cur.close()


class PgConnection:
    """The parts of sqlite3.Connection the app uses, on a pooled Postgres connection."""

    _keys: dict[str, list[str]] = {}
    _lock = threading.Lock()

    def __init__(self, raw):
        self.raw = raw

    def cursor(self) -> PgCursor:
        return PgCursor(self)

    def execute(self, sql: str, params=()):
        return self.cursor().execute(sql, params)

    def executescript(self, script: str):
        cur = self.cursor().executescript(script)
        self.raw.commit()
        return cur

    def commit(self):
        self.raw.commit()

    def rollback(self):
        self.raw.rollback()

    def primary_keys(self, table: str) -> list[str]:
        with self._lock:
            if table not in self._keys:
                cur = self.raw.cursor()
                cur.execute(
                    "SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey) "
                    "WHERE i.indrelid = %s::regclass AND i.indisprimary ORDER BY array_position(i.indkey, a.attnum)", (table,))
                keys = [r[0] for r in cur.fetchall()]
                if not keys:  # no primary key: the first unique constraint is what REPLACE would hit
                    cur.execute(
                        "SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey) "
                        "WHERE i.indrelid = %s::regclass AND i.indisunique ORDER BY i.indexrelid, array_position(i.indkey, a.attnum)",
                        (table,))
                    keys = [r[0] for r in cur.fetchall()]
                cur.close()
                self._keys[table] = keys
            return self._keys[table]
