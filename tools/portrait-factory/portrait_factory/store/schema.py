"""SQLite schema and migration for the factory's production records.

One database holds the plan, generation log, published identities, rejections,
and the ID counter. Raw image bytes never live here; only paths and metadata.
"""

from __future__ import annotations

SCHEMA_VERSION = 1

SCHEMA = """
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Planned appearance configurations. `key` is the taxonomy-ordered identity so
-- re-planning the same configuration is idempotent.
CREATE TABLE IF NOT EXISTS appearance_configs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  values_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- One row per generated image. Accepted rows point at a published portrait.
CREATE TABLE IF NOT EXISTS candidates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  config_id INTEGER NOT NULL REFERENCES appearance_configs(id) ON DELETE CASCADE,
  seed INTEGER NOT NULL,
  batch_position INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'accepted', 'rejected')),
  rejection_reason TEXT,
  rejection_detail TEXT,
  model_id TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  workflow_version TEXT NOT NULL,
  created_at TEXT NOT NULL,
  finished_at TEXT,
  UNIQUE (config_id, seed, batch_position, model_id)
);

CREATE INDEX IF NOT EXISTS candidates_status_idx ON candidates (status);
CREATE INDEX IF NOT EXISTS candidates_config_idx ON candidates (config_id);

-- Immutable published identities. The portrait id is never reused.
CREATE TABLE IF NOT EXISTS portraits (
  portrait_id TEXT PRIMARY KEY,
  candidate_id INTEGER NOT NULL UNIQUE REFERENCES candidates(id),
  config_id INTEGER NOT NULL REFERENCES appearance_configs(id),
  seed INTEGER NOT NULL,
  batch_position INTEGER NOT NULL,
  model_id TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  workflow_version TEXT NOT NULL,
  processing_version TEXT NOT NULL,
  appearance_json TEXT NOT NULL,
  portrait_path TEXT NOT NULL,
  mask_path TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  portrait_bytes INTEGER NOT NULL,
  mask_bytes INTEGER NOT NULL,
  phash TEXT NOT NULL,
  face_descriptor TEXT NOT NULL,
  validation_status TEXT NOT NULL DEFAULT 'accepted'
    CHECK (validation_status IN ('accepted', 'flagged', 'rejected')),
  review_note TEXT,
  reference_path TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS portraits_config_idx ON portraits (config_id);
CREATE INDEX IF NOT EXISTS portraits_status_idx ON portraits (validation_status);
CREATE INDEX IF NOT EXISTS portraits_phash_idx ON portraits (phash);

-- One row per attribute of a published portrait. Denormalized so coverage
-- queries are a single indexed group-by rather than JSON parsing per row.
CREATE TABLE IF NOT EXISTS portrait_attributes (
  portrait_id TEXT NOT NULL REFERENCES portraits(portrait_id),
  category TEXT NOT NULL,
  variation TEXT NOT NULL,
  PRIMARY KEY (portrait_id, category)
);

CREATE INDEX IF NOT EXISTS portrait_attributes_lookup_idx
  ON portrait_attributes (category, variation);

-- Rejected candidates keep their reason and any debug artifacts before deletion.
CREATE TABLE IF NOT EXISTS rejections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL
);
"""


def apply_schema(connection) -> None:
    connection.executescript(SCHEMA)
    connection.execute(
        "INSERT INTO meta (key, value) VALUES ('schema_version', ?) "
        "ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        (str(SCHEMA_VERSION),),
    )
