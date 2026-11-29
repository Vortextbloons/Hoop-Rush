"""All SQL the production layer needs, in one place.

Callers pass an open connection; transactions are owned by `Database.open`.
"""

from __future__ import annotations

import json
import sqlite3
from dataclasses import dataclass
from typing import Sequence

from ..appearance.sampling import AppearanceConfig
from ..appearance.taxonomy import Taxonomy
from ..store import Database, portrait_id_for, utc_now


@dataclass(frozen=True)
class PlannedCandidate:
    candidate_id: int
    config_id: int
    seed: int
    batch_position: int


@dataclass(frozen=True)
class AcceptedPortrait:
    portrait_id: str
    candidate_id: int


STATUS_PENDING = "pending"
STATUS_PROCESSING = "processing"
STATUS_ACCEPTED = "accepted"
STATUS_REJECTED = "rejected"


class ProductionRepository:
    def __init__(self, database: Database) -> None:
        self.database = database

    # ---- planning -------------------------------------------------------

    def config_keys(self, connection: sqlite3.Connection) -> set[str]:
        rows = connection.execute("SELECT key FROM appearance_configs").fetchall()
        return {str(row["key"]) for row in rows}

    def insert_configuration(
        self, connection: sqlite3.Connection, config: AppearanceConfig
    ) -> int:
        existing = connection.execute(
            "SELECT id FROM appearance_configs WHERE key = ?", (config.key,)
        ).fetchone()
        if existing is not None:
            return int(existing["id"])
        cursor = connection.execute(
            "INSERT INTO appearance_configs (key, values_json, created_at) VALUES (?, ?, ?)",
            (config.key, json.dumps(config.as_dict()), utc_now()),
        )
        return int(cursor.lastrowid)

    def insert_candidate(
        self,
        connection: sqlite3.Connection,
        *,
        config_id: int,
        seed: int,
        batch_position: int,
        model_id: str,
        prompt_version: str,
        workflow_version: str,
    ) -> int:
        cursor = connection.execute(
            """
            INSERT OR IGNORE INTO candidates
              (config_id, seed, batch_position, status, model_id, prompt_version,
               workflow_version, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                config_id,
                seed,
                batch_position,
                STATUS_PENDING,
                model_id,
                prompt_version,
                workflow_version,
                utc_now(),
            ),
        )
        if cursor.rowcount == 1:
            return int(cursor.lastrowid)
        row = connection.execute(
            """
            SELECT id FROM candidates
            WHERE config_id = ? AND seed = ? AND batch_position = ? AND model_id = ?
            """,
            (config_id, seed, batch_position, model_id),
        ).fetchone()
        return int(row["id"])

    # ---- work queue -----------------------------------------------------

    def claim_pending(
        self, connection: sqlite3.Connection, limit: int
    ) -> Sequence[PlannedCandidate]:
        """Claim pending candidates for processing, oldest first."""
        rows = connection.execute(
            """
            SELECT id, config_id, seed, batch_position
            FROM candidates
            WHERE status = ?
            ORDER BY id
            LIMIT ?
            """,
            (STATUS_PENDING, limit),
        ).fetchall()
        candidates = [
            PlannedCandidate(
                candidate_id=int(row["id"]),
                config_id=int(row["config_id"]),
                seed=int(row["seed"]),
                batch_position=int(row["batch_position"]),
            )
            for row in rows
        ]
        if candidates:
            connection.executemany(
                "UPDATE candidates SET status = ? WHERE id = ?",
                [(STATUS_PROCESSING, candidate.candidate_id) for candidate in candidates],
            )
        return candidates

    def claim_pending_for_config(
        self, connection: sqlite3.Connection, config_id: int, limit: int
    ) -> Sequence[PlannedCandidate]:
        """Claim pending candidates for one configuration, oldest seed first."""
        rows = connection.execute(
            """
            SELECT id, config_id, seed, batch_position
            FROM candidates
            WHERE status = ? AND config_id = ?
            ORDER BY batch_position, id
            LIMIT ?
            """,
            (STATUS_PENDING, config_id, limit),
        ).fetchall()
        candidates = [
            PlannedCandidate(
                candidate_id=int(row["id"]),
                config_id=int(row["config_id"]),
                seed=int(row["seed"]),
                batch_position=int(row["batch_position"]),
            )
            for row in rows
        ]
        if candidates:
            connection.executemany(
                "UPDATE candidates SET status = ? WHERE id = ?",
                [(STATUS_PROCESSING, candidate.candidate_id) for candidate in candidates],
            )
        return candidates

    def mark_pending(self, connection: sqlite3.Connection, candidate_id: int) -> None:
        connection.execute(
            "UPDATE candidates SET status = ? WHERE id = ?", (STATUS_PENDING, candidate_id)
        )

    def claim_pending_ids(self, connection: sqlite3.Connection, limit: int) -> list[int]:
        return [candidate.candidate_id for candidate in self.claim_pending(connection, limit)]

    # ---- outcomes -------------------------------------------------------

    def next_portrait_id(self, connection: sqlite3.Connection) -> str:
        row = connection.execute(
            "SELECT value FROM meta WHERE key = 'portrait_sequence'"
        ).fetchone()
        sequence = 0 if row is None else int(row["value"])
        return portrait_id_for(sequence + 1)

    def reserve_portrait_sequence(self, connection: sqlite3.Connection) -> int:
        row = connection.execute(
            "SELECT value FROM meta WHERE key = 'portrait_sequence'"
        ).fetchone()
        sequence = 0 if row is None else int(row["value"])
        sequence += 1
        connection.execute(
            "INSERT INTO meta (key, value) VALUES ('portrait_sequence', ?) "
            "ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            (str(sequence),),
        )
        return sequence

    def reference_count(self, connection: sqlite3.Connection) -> int:
        row = connection.execute(
            "SELECT COUNT(*) AS n FROM portraits WHERE reference_path IS NOT NULL"
        ).fetchone()
        return int(row["n"])

    def record_acceptance(
        self,
        connection: sqlite3.Connection,
        *,
        taxonomy: Taxonomy,
        candidate_id: int,
        appearance: dict[str, str],
        model_id: str,
        prompt_version: str,
        workflow_version: str,
        processing_version: str,
        portrait_path: str,
        mask_path: str,
        width: int,
        height: int,
        portrait_bytes: int,
        mask_bytes: int,
        phash: str,
        face_descriptor: str,
        reference_path: str | None,
    ) -> AcceptedPortrait:
        sequence = self.reserve_portrait_sequence(connection)
        portrait_id = portrait_id_for(sequence)

        row = connection.execute(
            "SELECT config_id, seed, batch_position FROM candidates WHERE id = ?",
            (candidate_id,),
        ).fetchone()
        if row is None:
            raise ValueError(f"unknown candidate {candidate_id}")

        connection.execute(
            """
            INSERT INTO portraits (
              portrait_id, candidate_id, config_id, seed, batch_position, model_id,
              prompt_version, workflow_version, processing_version, appearance_json,
              portrait_path, mask_path, width, height, portrait_bytes, mask_bytes,
              phash, face_descriptor, validation_status, reference_path, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'accepted', ?, ?)
            """,
            (
                portrait_id,
                candidate_id,
                int(row["config_id"]),
                int(row["seed"]),
                int(row["batch_position"]),
                model_id,
                prompt_version,
                workflow_version,
                processing_version,
                json.dumps(appearance),
                portrait_path,
                mask_path,
                width,
                height,
                portrait_bytes,
                mask_bytes,
                phash,
                face_descriptor,
                reference_path,
                utc_now(),
            ),
        )
        connection.executemany(
            "INSERT INTO portrait_attributes (portrait_id, category, variation) VALUES (?, ?, ?)",
            [
                (portrait_id, category.id, appearance[category.id])
                for category in taxonomy.categories
            ],
        )
        connection.execute(
            "UPDATE candidates SET status = ?, finished_at = ? WHERE id = ?",
            (STATUS_ACCEPTED, utc_now(), candidate_id),
        )
        return AcceptedPortrait(portrait_id=portrait_id, candidate_id=candidate_id)

    def record_rejection(
        self,
        connection: sqlite3.Connection,
        *,
        candidate_id: int,
        reason: str,
        detail: str | None = None,
    ) -> None:
        connection.execute(
            "UPDATE candidates SET status = ?, rejection_reason = ?, rejection_detail = ?, "
            "finished_at = ? WHERE id = ?",
            (STATUS_REJECTED, reason, detail, utc_now(), candidate_id),
        )
        connection.execute(
            "INSERT INTO rejections (candidate_id, reason, detail, created_at) VALUES (?, ?, ?, ?)",
            (candidate_id, reason, detail, utc_now()),
        )

    # ---- reporting ------------------------------------------------------

    def accepted_count(self, connection: sqlite3.Connection) -> int:
        row = connection.execute("SELECT COUNT(*) AS n FROM portraits").fetchone()
        return int(row["n"])

    def candidate_count(self, connection: sqlite3.Connection) -> int:
        row = connection.execute("SELECT COUNT(*) AS n FROM candidates").fetchone()
        return int(row["n"])

    def rejected_count(self, connection: sqlite3.Connection) -> int:
        row = connection.execute(
            "SELECT COUNT(*) AS n FROM candidates WHERE status = ?", (STATUS_REJECTED,)
        ).fetchone()
        return int(row["n"])

    def pending_count(self, connection: sqlite3.Connection) -> int:
        row = connection.execute(
            "SELECT COUNT(*) AS n FROM candidates WHERE status IN (?, ?)",
            (STATUS_PENDING, STATUS_PROCESSING),
        ).fetchone()
        return int(row["n"])

    def storage_totals(self, connection: sqlite3.Connection) -> tuple[int, int, int]:
        row = connection.execute(
            "SELECT COUNT(*) AS n, COALESCE(SUM(portrait_bytes), 0) AS p, "
            "COALESCE(SUM(mask_bytes), 0) AS m FROM portraits"
        ).fetchone()
        return int(row["n"]), int(row["p"]), int(row["m"])

    def coverage(self, connection: sqlite3.Connection) -> dict[str, dict[str, int]]:
        rows = connection.execute(
            "SELECT category, variation, COUNT(*) AS n FROM portrait_attributes "
            "GROUP BY category, variation"
        ).fetchall()
        coverage: dict[str, dict[str, int]] = {}
        for row in rows:
            coverage.setdefault(str(row["category"]), {})[str(row["variation"])] = int(row["n"])
        return coverage

    def rejection_reasons(self, connection: sqlite3.Connection) -> dict[str, int]:
        rows = connection.execute(
            "SELECT reason, COUNT(*) AS n FROM rejections GROUP BY reason ORDER BY n DESC"
        ).fetchall()
        return {str(row["reason"]): int(row["n"]) for row in rows}

    def recent_portraits(self, connection: sqlite3.Connection, limit: int) -> list[sqlite3.Row]:
        return connection.execute(
            """
            SELECT portrait_id, portrait_path, mask_path, width, height,
                   portrait_bytes, mask_bytes, appearance_json, created_at
            FROM portraits
            ORDER BY portrait_id DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()

    def recent_flagged(self, connection: sqlite3.Connection, limit: int) -> list[sqlite3.Row]:
        return connection.execute(
            """
            SELECT portrait_id, portrait_path, validation_status, review_note
            FROM portraits
            WHERE validation_status <> 'accepted'
            ORDER BY portrait_id DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()

    def set_review(
        self,
        connection: sqlite3.Connection,
        portrait_id: str,
        status: str,
        note: str | None,
    ) -> None:
        connection.execute(
            "UPDATE portraits SET validation_status = ?, review_note = ? WHERE portrait_id = ?",
            (status, note, portrait_id),
        )

    def prune_reference(self, connection: sqlite3.Connection, portrait_id: str) -> None:
        connection.execute(
            "UPDATE portraits SET reference_path = NULL WHERE portrait_id = ?", (portrait_id,)
        )

    def reference_portraits(
        self, connection: sqlite3.Connection, limit: int
    ) -> list[sqlite3.Row]:        return connection.execute(
            """
            SELECT portrait_id, reference_path FROM portraits
            WHERE reference_path IS NOT NULL
            ORDER BY portrait_id
            LIMIT ?
            """,
            (limit,),
        ).fetchall()

    def all_published(self, connection: sqlite3.Connection) -> list[sqlite3.Row]:
        return connection.execute(
            """
            SELECT portrait_id, candidate_id, config_id, seed, batch_position,
                   portrait_path, mask_path, width, height, portrait_bytes,
                   mask_bytes, appearance_json, model_id, prompt_version,
                   workflow_version, processing_version, phash, face_descriptor,
                   validation_status, created_at
            FROM portraits
            ORDER BY portrait_id
            """
        ).fetchall()

    def hashes(self, connection: sqlite3.Connection) -> list[tuple[str, str, str]]:
        rows = connection.execute("SELECT portrait_id, phash, face_descriptor FROM portraits")
        return [
            (str(row["portrait_id"]), str(row["phash"]), str(row["face_descriptor"]))
            for row in rows
        ]
