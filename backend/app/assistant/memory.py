"""Long-term assistant memory: only what the user explicitly asked BMO to keep.

Separate from the RPG's personal memories (never imported) and from the short-term
conversation history (in RAM, never written). Every entry can be listed, edited and deleted
from the dashboard or by asking BMO to forget it. Retrieval is plain SQLite full-text search:
a few relevant entries per request, never the whole table.
"""

from __future__ import annotations

import re
import sqlite3
import uuid
from collections.abc import Callable
from datetime import datetime, timezone
from typing import Any, Literal, get_args

MemoryCategory = Literal["nome", "preferencia", "musica", "jogos", "lembrete", "aparelho", "outro"]
CATEGORIES: tuple[str, ...] = get_args(MemoryCategory)
MemorySource = Literal["conversation", "dashboard"]

MAX_CONTENT = 300
MAX_MEMORIES = 500


class MemoryFull(Exception):
    pass


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _row(r: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": r["id"],
        "content": r["content"],
        "category": r["category"],
        "createdAt": r["created_at"],
        "updatedAt": r["updated_at"],
        "source": r["source"],
        "userApproved": bool(r["user_approved"]),
    }


def clean(text: str) -> str:
    return " ".join(text.split())[:MAX_CONTENT]


def _fts_query(text: str) -> str:
    """Words of 3+ letters OR-ed together, quoted (no FTS syntax from the user gets through)."""
    words = [w for w in re.findall(r"\w+", text.lower()) if len(w) >= 3][:12]
    return " OR ".join(f'"{w}"' for w in words)


class MemoryStore:
    def __init__(self, conn: sqlite3.Connection, now: Callable[[], str] = _now) -> None:
        self._db = conn
        self._now = now

    def count(self) -> int:
        return int(self._db.execute("SELECT COUNT(*) FROM memories").fetchone()[0])

    def get(self, memory_id: str) -> dict[str, Any] | None:
        r = self._db.execute("SELECT * FROM memories WHERE id = ?", (memory_id,)).fetchone()
        return _row(r) if r else None

    def list(self, limit: int = 100, category: str | None = None) -> list[dict[str, Any]]:
        if category:
            rows = self._db.execute(
                "SELECT * FROM memories WHERE category = ? ORDER BY updated_at DESC LIMIT ?",
                (category, limit),
            )
        else:
            rows = self._db.execute(
                "SELECT * FROM memories ORDER BY updated_at DESC LIMIT ?", (limit,)
            )
        return [_row(r) for r in rows]

    def search(self, query: str, limit: int = 5) -> list[dict[str, Any]]:
        q = _fts_query(query)
        if not q:
            return []
        rows = self._db.execute(
            "SELECT m.* FROM memories_fts f JOIN memories m ON m.id = f.id "
            "WHERE memories_fts MATCH ? ORDER BY bm25(memories_fts) LIMIT ?",
            (q, limit),
        )
        return [_row(r) for r in rows]

    def add(
        self,
        content: str,
        category: str = "outro",
        source: MemorySource = "conversation",
    ) -> dict[str, Any]:
        content = clean(content)
        if not content:
            raise ValueError("empty memory")
        if category not in CATEGORIES:
            raise ValueError(f"unknown category {category}")
        if self.count() >= MAX_MEMORIES:
            raise MemoryFull()
        # The same thing said twice: refresh it instead of duplicating.
        dup = self._db.execute(
            "SELECT id FROM memories WHERE lower(content) = lower(?)", (content,)
        ).fetchone()
        if dup:
            return self.update(dup["id"], category=category) or {}
        mid = uuid.uuid4().hex[:10]
        ts = self._now()
        self._db.execute("BEGIN")
        self._db.execute(
            "INSERT INTO memories VALUES (?, ?, ?, ?, ?, ?, 1)",
            (mid, content, category, ts, ts, source),
        )
        self._db.execute(
            "INSERT INTO memories_fts (content, category, id) VALUES (?, ?, ?)",
            (content, category, mid),
        )
        self._db.execute("COMMIT")
        return self.get(mid) or {}

    def update(
        self, memory_id: str, *, content: str | None = None, category: str | None = None
    ) -> dict[str, Any] | None:
        cur = self.get(memory_id)
        if cur is None:
            return None
        new_content = clean(content) if content is not None else cur["content"]
        new_category = category or cur["category"]
        if not new_content:
            raise ValueError("empty memory")
        if new_category not in CATEGORIES:
            raise ValueError(f"unknown category {new_category}")
        self._db.execute("BEGIN")
        self._db.execute(
            "UPDATE memories SET content = ?, category = ?, updated_at = ? WHERE id = ?",
            (new_content, new_category, self._now(), memory_id),
        )
        self._db.execute("DELETE FROM memories_fts WHERE id = ?", (memory_id,))
        self._db.execute(
            "INSERT INTO memories_fts (content, category, id) VALUES (?, ?, ?)",
            (new_content, new_category, memory_id),
        )
        self._db.execute("COMMIT")
        return self.get(memory_id)

    def delete(self, memory_id: str) -> bool:
        self._db.execute("BEGIN")
        n = self._db.execute("DELETE FROM memories WHERE id = ?", (memory_id,)).rowcount
        self._db.execute("DELETE FROM memories_fts WHERE id = ?", (memory_id,))
        self._db.execute("COMMIT")
        return n > 0

    def clear(self) -> int:
        self._db.execute("BEGIN")
        n = self._db.execute("DELETE FROM memories").rowcount
        self._db.execute("DELETE FROM memories_fts")
        self._db.execute("COMMIT")
        return n

    def for_context(self, user_text: str, limit: int = 4) -> list[str]:
        """What goes into a request: the preferred name, plus a few entries related to what
        the user just said. Never the whole table."""
        picked: dict[str, str] = {}
        for m in self.list(limit=1, category="nome"):
            picked[m["id"]] = m["content"]
        for m in self.search(user_text, limit=limit):
            if len(picked) >= limit:
                break
            picked.setdefault(m["id"], m["content"])
        return list(picked.values())
