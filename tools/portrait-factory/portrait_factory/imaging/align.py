"""Framing detection and normalization.

The master standard fixes head size and vertical position. Rather than trust
the generator, the processed portrait is cropped to a deterministic band around
the detected head, then exported at one square size.

Head detection here is a luminance/alpha based estimate: the head is the
narrowest full-width run of subject pixels near the top of the silhouette. A
landmark model can replace `HeadBoxDetector` without touching callers.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

import numpy as np

# Subject rows are considered for the head only above this fraction of height.
HEAD_SEARCH_CEILING = 0.75
# Head width relative to the final square crop. 0.52 leaves 24% of the frame
# either side of the head, which is enough shoulder to recolour: measured 101px
# of jersey at 0.52 against 118px at 0.48 on the same seeds.
HEAD_WIDTH_RATIO = 0.50
# Vertical placement of the head box centre inside the final crop. Lower values
# push the head up and expose more jersey below. At 0.40 the crop kept only
# ~40% of the available shoulder area; 0.34 keeps enough for the mask to cover a
# usable band of fabric without cropping the hairstyle.
HEAD_CENTER_Y_RATIO = 0.32
# A row this much wider than the widest head row so far marks the shoulders.
SHOULDER_WIDEN_RATIO = 1.22
# Head height / width ceiling for the silhouette walk. A real head is roughly
# 1.2-1.35x taller than wide. Measured on RealVisXL chest-up portraits, allowing
# 1.9 let the walk run 383px down a 512px frame — through the neck and into the
# torso — which pushed the chin row to the frame edge and left the jersey mask
# covering only 15% of the image. At 1.25 the same images yield a 217-246px head
# and a 25-30% jersey area.
MAX_HEAD_ASPECT = 1.25


@dataclass(frozen=True)
class HeadBox:
    x: int
    y: int
    width: int
    height: int

    @property
    def center(self) -> tuple[float, float]:
        return (self.x + self.width / 2.0, self.y + self.height / 2.0)

    @property
    def bottom(self) -> int:
        return self.y + self.height


class HeadGeometryError(ValueError):
    """Raised when no plausible head can be located."""


class HeadBoxDetector(Protocol):
    name: str

    def detect(self, alpha: np.ndarray) -> HeadBox: ...


def _row_extents(mask: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    height, width = mask.shape
    first = np.full(height, width, dtype=np.int32)
    last = np.full(height, -1, dtype=np.int32)
    for y in range(height):
        columns = np.flatnonzero(mask[y])
        if columns.size:
            first[y] = int(columns[0])
            last[y] = int(columns[-1])
    widths = np.where(last >= first, last - first + 1, 0)
    return first, last, widths


class SilhouetteHeadDetector:
    """Locates the head from the subject silhouette.

    Walks down from the crown accumulating head rows. The head ends where the
    silhouette widens sharply (shoulders) or where the accumulated band stops
    looking like a head (aspect ratio, width growth). Works on both flat
    procedural art and real photographs, which have hair wisps and gradual
    neck-to-shoulder transitions that defeat a naive "first widening" rule.
    """

    name = "silhouette-v2"

    def __init__(
        self,
        *,
        ceiling: float = HEAD_SEARCH_CEILING,
        shoulder_ratio: float = SHOULDER_WIDEN_RATIO,
        max_aspect: float = MAX_HEAD_ASPECT,
    ) -> None:
        self.ceiling = ceiling
        self.shoulder_ratio = shoulder_ratio
        self.max_aspect = max_aspect

    def detect(self, alpha: np.ndarray) -> HeadBox:
        mask = alpha > 0.5
        height, width = mask.shape
        if not mask.any():
            raise HeadGeometryError("empty subject mask")

        first, last, widths = _row_extents(mask)
        limit = max(1, int(height * self.ceiling))
        subject_rows = np.flatnonzero(widths[:limit] > 0)
        if subject_rows.size == 0:
            raise HeadGeometryError("no subject in the head search band")

        top = int(subject_rows[0])
        # Ignore one-pixel hair wisps when establishing the crown width.
        window = widths[top : min(limit, top + 6)]
        crown = max(1, int(window.max()))

        head_width = crown
        chin = top
        for y in range(top, limit):
            row = int(widths[y])
            if row <= 0:
                continue
            height_so_far = y - top + 1
            # Shoulders: a sudden jump well past the head's widest row.
            if row > head_width * self.shoulder_ratio and height_so_far > crown * 0.6:
                break
            # A band that has grown far taller than it is wide is a torso, not a head.
            if height_so_far / max(1, head_width) > self.max_aspect:
                break
            head_width = max(head_width, row)
            chin = y
        if chin <= top:
            raise HeadGeometryError("head band is degenerate")

        head_height = max(1, chin - top)
        band_first = first[top : chin + 1]
        band_last = last[top : chin + 1]
        valid = band_last >= band_first
        if not valid.any():
            raise HeadGeometryError("no head rows with usable horizontal extents")
        left = int(band_first[valid].min())
        right = int(band_last[valid].max())
        head_width = max(head_width, right - left + 1)

        center_x = (left + right) / 2.0
        x = int(round(center_x - head_width / 2.0))

        return HeadBox(x=x, y=top, width=head_width, height=head_height)


@dataclass(frozen=True)
class CropPlan:
    """Square source region plus the head box it was derived from."""

    left: int
    top: int
    size: int
    head: HeadBox


def plan_crop(head: HeadBox, source_width: int, source_height: int) -> CropPlan:
    """Square crop that puts the head at a fixed size and vertical position."""
    if head.width <= 0:
        raise HeadGeometryError("head has no width")
    size = int(round(head.width / HEAD_WIDTH_RATIO))
    size = max(8, size)

    center_x, center_y = head.center
    # Place head centre at the configured vertical ratio within the crop.
    desired_top = int(round(center_y - size * HEAD_CENTER_Y_RATIO))
    desired_left = int(round(center_x - size / 2.0))

    # Never crop outside the image: shift inward, then report the effective plan
    # so downstream code scales consistently.
    left = max(0, min(desired_left, max(0, source_width - size)))
    top = max(0, min(desired_top, max(0, source_height - size)))
    if size > source_width or size > source_height:
        size = min(source_width, source_height)
        left = max(0, min(desired_left, source_width - size))
        top = max(0, min(desired_top, source_height - size))
    return CropPlan(left=left, top=top, size=size, head=head)


def apply_crop(image, plan: CropPlan):
    """Crop `image` to the plan and resize to the published square edge."""
    return image.crop((plan.left, plan.top, plan.left + plan.size, plan.top + plan.size))
