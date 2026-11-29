"""Manifest export: the compact index the game consumes.

Development metadata stays in the database. The manifest carries only what a
runtime needs to locate a portrait and its mask, plus the appearance attributes
used for character-creation filters.
"""

from __future__ import annotations

import json
from pathlib import Path

from ..production.repository import ProductionRepository
from ..settings import FactorySettings
from ..store import Database


def build_manifest(
    database: Database,
    repository: ProductionRepository,
    settings: FactorySettings,
    *,
    statuses: tuple[str, ...] = ("accepted",),
) -> dict[str, object]:
    with database.open() as connection:
        rows = repository.all_published(connection)

    entries: list[dict[str, object]] = []
    total_bytes = 0
    for row in rows:
        if str(row["validation_status"]) not in statuses:
            continue
        portrait_id = str(row["portrait_id"])
        portrait_bytes = int(row["portrait_bytes"])
        mask_bytes = int(row["mask_bytes"])
        total_bytes += portrait_bytes + mask_bytes
        entries.append(
            {
                "id": portrait_id,
                "portrait": str(row["portrait_path"]),
                "mask": str(row["mask_path"]),
                "width": int(row["width"]),
                "height": int(row["height"]),
                "bytes": portrait_bytes,
                "maskBytes": mask_bytes,
                "appearance": json.loads(str(row["appearance_json"])),
            }
        )

    return {
        "schemaVersion": settings.versions.manifest,
        "namespace": settings.versions.library_namespace,
        "libraryVersion": settings.versions.library_version,
        "assetBase": "portraits/",
        "count": len(entries),
        "totalBytes": total_bytes,
        "portraits": entries,
    }


def export_manifest(
    database: Database,
    repository: ProductionRepository,
    settings: FactorySettings,
    output: Path,
    *,
    statuses: tuple[str, ...] = ("accepted",),
) -> Path:
    manifest = build_manifest(database, repository, settings, statuses=statuses)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
    return output
