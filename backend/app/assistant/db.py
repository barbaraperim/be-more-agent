"""The assistant's local SQLite database (``<assistant_data_dir>/assistant.db``).

Holds only what the assistant itself owns: memories the user asked BMO to keep. Game saves,
personal media and the RPG's memories live elsewhere and never come here.
Small, local operations on the event loop thread; no network, no ORM.
"""

from __future__ import annotations

import sqlite3
from pathlib import Path

SCHEMA_VERSION = 2

_SCHEMA = [
    # v1
    """
    CREATE TABLE memories (
        id TEXT PRIMARY KEY,
        content TEXT NOT NULL,
        category TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        source TEXT NOT NULL,
        user_approved INTEGER NOT NULL DEFAULT 1
    );
    CREATE VIRTUAL TABLE memories_fts USING fts5(
        content, category, id UNINDEXED, tokenize = 'unicode61 remove_diacritics 2'
    );
    """,
    # v2: alarms and timers were removed from BMO; drop the table v1 used to create.
    """
    DROP INDEX IF EXISTS alarms_status;
    DROP TABLE IF EXISTS alarms;
    """,
]


def open_db(path: Path | str) -> sqlite3.Connection:
    """Open (and create or migrate) the database. ``":memory:"`` for tests."""
    if str(path) != ":memory:":
        Path(path).parent.mkdir(parents=True, exist_ok=True)
    # Autocommit with explicit BEGIN. Used from the event loop thread only; the check is off
    # so tests (and the startup thread) may touch it too, never concurrently.
    conn = sqlite3.connect(str(path), isolation_level=None, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    migrate(conn)
    return conn


def migrate(conn: sqlite3.Connection) -> None:
    """Bring the schema up to ``SCHEMA_VERSION`` (also after a backup is restored)."""
    version = conn.execute("PRAGMA user_version").fetchone()[0]
    if version > SCHEMA_VERSION:
        raise RuntimeError(f"assistant.db is from a newer version ({version})")
    for v in range(version, SCHEMA_VERSION):
        conn.executescript("BEGIN;" + _SCHEMA[v] + f"PRAGMA user_version={v + 1};COMMIT;")
