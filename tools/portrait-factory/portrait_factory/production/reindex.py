"""Re-derive duplicate-detection signals for portraits that are already published.

`face_descriptor` used to be taken over the whole head-and-shoulders frame, which
made it a low-frequency thumbnail of the jersey rather than of the face. Rewriting
the stored values is what lets a fixed derivation apply to the portraits that were
accepted before the fix, exactly like `remask` re-derives masks.

Only the descriptor is rebuilt. The perceptual hash is computed on the aligned
image before WebP encoding, so re-deriving it from the lossy published file would
shift correct values by a few bits; it is left untouched.
"""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass, field

import numpy as np
from PIL import Image

from ..imaging.align import HeadGeometryError, SilhouetteHeadDetector
from ..imaging.hashing import face_descriptor
from ..settings import FactorySettings
from ..store import Database
from . import assets
from .repository import ProductionRepository


@dataclass
class ReindexResult:
    rebuilt: int = 0
    changed: int = 0
    skipped: list[tuple[str, str]] = field(default_factory=list)

    def as_dict(self) -> dict[str, object]:
        return {
            "rebuilt": self.rebuilt,
            "changed": self.changed,
            "skipped": [{"portrait_id": pid, "reason": reason} for pid, reason in self.skipped],
        }


def _rebuild(
    connection: sqlite3.Connection,
    row: sqlite3.Row,
    settings: FactorySettings,
    detector: SilhouetteHeadDetector,
) -> tuple[str | None, bool]:
    """Rewrite one descriptor. Returns (skip reason, whether the value changed)."""
    portrait_id = str(row["portrait_id"])
    portrait_file = assets.resolve_published(settings, str(row["portrait_path"]))
    if not portrait_file.is_file():
        return "portrait file missing", False

    with Image.open(portrait_file) as opened:
        portrait = opened.convert("RGBA").copy()

    alpha = np.asarray(portrait, dtype=np.float32)[..., 3] / 255.0
    try:
        head = detector.detect(alpha)
    except HeadGeometryError as error:
        return str(error), False

    descriptor = face_descriptor(portrait, (head.x, head.y, head.width, head.height))
    changed = descriptor != str(row["face_descriptor"])
    connection.execute(
        "UPDATE portraits SET face_descriptor = ? WHERE portrait_id = ?",
        (descriptor, portrait_id),
    )
    return None, changed


def reindex_library(
    database: Database,
    repository: ProductionRepository,
    settings: FactorySettings,
) -> ReindexResult:
    """Rebuild every published portrait's face descriptor at published resolution."""
    detector = SilhouetteHeadDetector()
    result = ReindexResult()
    with database.open() as connection:
        for row in repository.all_published(connection):
            reason, changed = _rebuild(connection, row, settings, detector)
            if reason is not None:
                result.skipped.append((str(row["portrait_id"]), reason))
                continue
            result.rebuilt += 1
            if changed:
                result.changed += 1
    return result
