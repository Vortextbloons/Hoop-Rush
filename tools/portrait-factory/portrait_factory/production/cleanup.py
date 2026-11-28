"""Temporary-file hygiene.

Only paths the factory created inside its own build tree are ever deleted. Raw
candidates are removed when their candidate finishes; the bounded reference set
is trimmed to `production.reference_retention`.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from ..settings import FactorySettings
from ..store import Database
from .repository import ProductionRepository


@dataclass(frozen=True)
class CleanupResult:
    raw_deleted: int
    raw_bytes: int
    references_deleted: int
    orphan_files_deleted: int


def _is_within(path: Path, root: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
        return True
    except ValueError:
        return False


def purge_raw(settings: FactorySettings) -> tuple[int, int]:
    """Delete every leftover raw candidate image. Returns (count, bytes)."""
    deleted = 0
    freed = 0
    if not settings.raw_dir.is_dir():
        return 0, 0
    for path in settings.raw_dir.glob("candidate_*.png"):
        if not _is_within(path, settings.raw_dir):
            continue
        try:
            size = path.stat().st_size
            path.unlink()
        except OSError:
            continue
        deleted += 1
        freed += size
    return deleted, freed


def trim_references(
    database: Database, repository: ProductionRepository, settings: FactorySettings
) -> int:
    """Keep only the oldest `reference_retention` full-resolution references."""
    removed = 0
    with database.open() as connection:
        rows = repository.reference_portraits(connection, 1_000_000)
    keep = max(0, settings.production.reference_retention)
    for row in rows[keep:]:
        portrait_id = str(row["portrait_id"])
        path = settings.build_dir / str(row["reference_path"])
        if _is_within(path, settings.references_dir):
            path.unlink(missing_ok=True)
        with database.open() as connection:
            repository.prune_reference(connection, portrait_id)
        removed += 1
    return removed


def reconcile_orphans(
    database: Database, repository: ProductionRepository, settings: FactorySettings
) -> int:
    """Delete published files whose portrait row no longer exists."""
    with database.open() as connection:
        rows = repository.all_published(connection)
    known = set()
    for row in rows:
        known.add(str(row["portrait_path"]))
        known.add(str(row["mask_path"]))
    deleted = 0
    for directory in (settings.portraits_dir, settings.masks_dir):
        if not directory.is_dir():
            continue
        for path in directory.rglob("*.webp"):
            relative = path.relative_to(settings.library_dir).as_posix()
            if relative in known:
                continue
            if _is_within(path, directory):
                path.unlink(missing_ok=True)
                deleted += 1
    return deleted


def cleanup(
    database: Database,
    repository: ProductionRepository,
    settings: FactorySettings,
    *,
    purge_all_raw: bool = True,
    trim: bool = True,
    reconcile: bool = True,
) -> CleanupResult:
    raw_deleted, raw_bytes = purge_raw(settings) if purge_all_raw else (0, 0)
    references_deleted = trim_references(database, repository, settings) if trim else 0
    orphan_files_deleted = (
        reconcile_orphans(database, repository, settings) if reconcile else 0
    )
    return CleanupResult(
        raw_deleted=raw_deleted,
        raw_bytes=raw_bytes,
        references_deleted=references_deleted,
        orphan_files_deleted=orphan_files_deleted,
    )
