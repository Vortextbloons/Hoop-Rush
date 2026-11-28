"""Coverage tree: mirrors the library into one folder per variation.

`library/coverage/<category>/<variation>/portrait_XXXXXX.webp` makes coverage
auditable with nothing more than a file browser or `du -sh`. Entries are hard
links where the filesystem allows it, so the tree costs directory entries rather
than a second copy of every portrait.

This tree is a development view. It is not part of the shipped asset set and the
manifest never references it.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from pathlib import Path

from ..appearance.taxonomy import Taxonomy
from ..production import assets
from ..production.repository import ProductionRepository
from ..settings import FactorySettings
from ..store import Database


@dataclass(frozen=True)
class CoverageTreeResult:
    links_created: int
    links_updated: int
    stale_removed: int
    categories: int

    def as_dict(self) -> dict[str, object]:
        return {
            "links_created": self.links_created,
            "links_updated": self.links_updated,
            "stale_removed": self.stale_removed,
            "categories": self.categories,
        }


def _link_or_copy(source: Path, target: Path) -> str:
    """Hard-link `source` to `target`, reporting which method was used."""
    if target.exists() or target.is_symlink():
        if target.stat().st_size == source.stat().st_size:
            return "unchanged"
        target.unlink()
    target.parent.mkdir(parents=True, exist_ok=True)
    try:
        os.link(source, target)
        return "linked"
    except OSError:
        # Different volume or filesystem without hard links.
        target.write_bytes(source.read_bytes())
        return "copied"


def build_coverage_tree(
    database: Database,
    repository: ProductionRepository,
    settings: FactorySettings,
    taxonomy: Taxonomy,
    *,
    prune: bool = True,
) -> CoverageTreeResult:
    with database.open() as connection:
        rows = repository.all_published(connection)

    root = settings.library_dir / "coverage"
    created = updated = 0
    expected: set[Path] = set()

    for row in rows:
        if str(row["validation_status"]) == "rejected":
            continue
        portrait_id = str(row["portrait_id"])
        portrait_file = assets.resolve_published(settings, str(row["portrait_path"]))
        if not portrait_file.is_file():
            continue
        appearance = json.loads(str(row["appearance_json"]))
        for category_id, variation_id in appearance.items():
            target = assets.coverage_path(settings, category_id, variation_id, portrait_id)
            expected.add(target)
            state = _link_or_copy(portrait_file, target)
            if state == "linked":
                created += 1
            elif state == "copied":
                created += 1
            elif state == "unchanged":
                pass

    stale = 0
    if prune and root.is_dir():
        for path in root.rglob("*.webp"):
            if path not in expected:
                path.unlink(missing_ok=True)
                stale += 1

    # Remove directories left empty by pruning.
    if prune and root.is_dir():
        for directory in sorted(
            (path for path in root.rglob("*") if path.is_dir()),
            key=lambda path: len(path.parts),
            reverse=True,
        ):
            try:
                directory.rmdir()
            except OSError:
                pass

    return CoverageTreeResult(
        links_created=created,
        links_updated=updated,
        stale_removed=stale,
        categories=len(taxonomy.categories),
    )


def coverage_counts(settings: FactorySettings) -> list[dict[str, object]]:
    """Portrait count per category/variation, straight from the tree."""
    root = settings.library_dir / "coverage"
    rows: list[dict[str, object]] = []
    if not root.is_dir():
        return rows
    for category_dir in sorted(path for path in root.iterdir() if path.is_dir()):
        for variation_dir in sorted(path for path in category_dir.iterdir() if path.is_dir()):
            count = sum(1 for _ in variation_dir.glob("*.webp"))
            rows.append(
                {
                    "category": category_dir.name,
                    "variation": variation_dir.name,
                    "portraits": count,
                    "path": variation_dir.as_posix(),
                }
            )
    return rows
