"""Connection and query helpers for the factory database."""

from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

from .schema import apply_schema


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def portrait_id_for(sequence: int) -> str:
    """Permanent portrait id. Wider than the spec example so growth is free."""
    if sequence < 1:
        raise ValueError("portrait sequence starts at 1")
    return f"portrait_{sequence:06d}"


def portrait_sequence(portrait_id: str) -> int:
    prefix = "portrait_"
    if not portrait_id.startswith(prefix):
        raise ValueError(f"not a portrait id: {portrait_id}")
    return int(portrait_id[len(prefix) :])


class Database:
    """Thin wrapper so callers never hold a raw sqlite handle by accident."""

    def __init__(self, path: Path) -> None:
        self.path = path

    def connect(self) -> sqlite3.Connection:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(self.path, timeout=30.0)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        return connection

    @contextmanager
    def open(self) -> Iterator[sqlite3.Connection]:
        connection = self.connect()
        try:
            yield connection
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        finally:
            connection.close()

    def initialize(self) -> None:
        with self.open() as connection:
            apply_schema(connection)

    def meta(self, connection: sqlite3.Connection, key: str) -> str | None:
        row = connection.execute("SELECT value FROM meta WHERE key = ?", (key,)).fetchone()
        return None if row is None else str(row["value"])

    def set_meta(self, connection: sqlite3.Connection, key: str, value: str) -> None:
        connection.execute(
            "INSERT INTO meta (key, value) VALUES (?, ?) "
            "ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            (key, value),
        )
