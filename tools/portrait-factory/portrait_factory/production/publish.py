"""Mirror the published library into the directory the game serves.

`produce` stops at the local build library, which nothing outside this tool can
reach. The game loads portraits over HTTP from a stable, versioned path, so
publishing copies the sharded portrait and mask folders into one and writes the
runtime manifest beside them.

Copies compare bytes and skip matches, so publishing after a short run moves only
the new files instead of rewriting the whole library.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from ..reports.manifest import export_manifest
from ..settings import FactorySettings
from ..store import Database
from . import assets
from .repository import ProductionRepository


@dataclass
class PublishResult:
    destination: Path
    copied: int = 0
    unchanged: int = 0
    entries: int = 0

    @property
    def total(self) -> int:
        return self.copied + self.unchanged

    def as_dict(self) -> dict[str, object]:
        return {
            "destination": self.destination.as_posix(),
            "portraits": self.entries,
            "files_copied": self.copied,
            "files_unchanged": self.unchanged,
        }


def _copy_if_changed(source: Path, target: Path) -> bool:
    """Copy `source` over `target`. Returns True when bytes were written."""
    data = source.read_bytes()
    if target.is_file() and target.stat().st_size == len(data):
        try:
            if target.read_bytes() == data:
                return False
        except OSError:  # pragma: no cover - unreadable target is rewritten
            pass
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    return True


def publish_library(
    database: Database,
    repository: ProductionRepository,
    settings: FactorySettings,
    destination: Path | None = None,
) -> PublishResult:
    """Copy every published asset to `destination` and write the manifest there."""
    target_root = (destination or settings.publish_dir).resolve()
    result = PublishResult(destination=target_root)

    with database.open() as connection:
        rows = repository.all_published(connection)

    for row in rows:
        if str(row["validation_status"]) != "accepted":
            continue
        for key in ("portrait_path", "mask_path"):
            relative = str(row[key])
            source = assets.resolve_published(settings, relative)
            if not source.is_file():
                raise FileNotFoundError(f"{row['portrait_id']}: missing {relative}")
            if _copy_if_changed(source, target_root / relative):
                result.copied += 1
            else:
                result.unchanged += 1
        result.entries += 1

    export_manifest(database, repository, settings, target_root / "portraits-manifest.json")
    return result
