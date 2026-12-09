"""Rebuild jersey masks for portraits that are already published.

Mask extraction is the one stage that gets retuned after art exists. Re-deriving
from the published portrait keeps a mask change from costing a full GPU
regeneration: the stored image is already aligned and alpha-carrying, and the
head box is recoverable from its silhouette.

The mask is rebuilt at published resolution rather than the working resolution
used by `process_candidate`, so edges are marginally softer than a fresh
production run. Re-running `produce` remains the path for new art.
"""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass, field

import numpy as np
from PIL import Image

from ..imaging.align import HeadGeometryError, SilhouetteHeadDetector
from ..imaging.encode import encode_mask
from ..imaging.jersey import (
    JerseyMaskError,
    extract_jersey_mask,
    mask_image,
    validate_jersey_mask,
)
from ..settings import FactorySettings
from ..store import Database
from . import assets
from .repository import ProductionRepository


@dataclass
class RemaskResult:
    rebuilt: int = 0
    skipped: list[tuple[str, str]] = field(default_factory=list)

    def as_dict(self) -> dict[str, object]:
        return {
            "rebuilt": self.rebuilt,
            "skipped": [{"portrait_id": pid, "reason": reason} for pid, reason in self.skipped],
        }


def _rebuild(
    connection: sqlite3.Connection,
    row: sqlite3.Row,
    settings: FactorySettings,
    detector: SilhouetteHeadDetector,
) -> str | None:
    """Rewrite one mask file. Returns a skip reason, or None when it succeeded."""
    portrait_id = str(row["portrait_id"])
    portrait_file = assets.resolve_published(settings, str(row["portrait_path"]))
    mask_file = assets.resolve_published(settings, str(row["mask_path"]))
    if not portrait_file.is_file():
        return "portrait file missing"

    with Image.open(portrait_file) as opened:
        portrait = opened.convert("RGBA").copy()

    alpha = np.asarray(portrait, dtype=np.float32)[..., 3] / 255.0
    try:
        head = detector.detect(alpha)
        jersey = extract_jersey_mask(portrait, alpha, head)
        validate_jersey_mask(jersey)
    except (HeadGeometryError, JerseyMaskError) as error:
        return str(error)

    encoded = encode_mask(
        mask_image(jersey), quality=settings.image.mask_quality, method=settings.image.webp_method
    )
    mask_file.parent.mkdir(parents=True, exist_ok=True)
    mask_file.write_bytes(encoded.data)
    connection.execute(
        "UPDATE portraits SET mask_bytes = ? WHERE portrait_id = ?",
        (encoded.byte_size, portrait_id),
    )
    return None


def remask_library(
    database: Database,
    repository: ProductionRepository,
    settings: FactorySettings,
) -> RemaskResult:
    """Rebuild every published mask from its published portrait."""
    detector = SilhouetteHeadDetector()
    result = RemaskResult()
    with database.open() as connection:
        for row in repository.all_published(connection):
            reason = _rebuild(connection, row, settings, detector)
            if reason is None:
                result.rebuilt += 1
            else:
                result.skipped.append((str(row["portrait_id"]), reason))
    return result
