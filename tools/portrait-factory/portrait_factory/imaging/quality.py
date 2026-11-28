"""Automated quality control.

Every check returns a rejection reason string or `None`. Reasons are stable
identifiers because they are recorded and aggregated in production reports.

Checks run in pipeline order: as soon as one fails, later stages are skipped.
None of these are assumed perfect; each has a corresponding review path.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from PIL import Image

from .align import HeadBox
from .jersey import JerseyMask

# Framing tolerances are sanity limits on the *source* image; the master
# standard (head size and vertical placement) is enforced by `plan_crop`, which
# normalizes every portrait to the same crop. So these only reject source images
# where normalization could not produce a faithful crop.
MIN_HEAD_WIDTH_RATIO = 0.08
# Portrait generators routinely frame the head at 60-80% of the frame width; the
# crop then scales it down. Only reject when the head is so large that the
# hairstyle or chin is clipped (checked separately by `check_framing`).
MAX_HEAD_WIDTH_RATIO = 0.95
MAX_HEAD_CENTER_OFFSET = 0.22
# A head whose crown touches the source top edge is probably cropped.
HEAD_CROP_EDGE_TOLERANCE = 2
# Minimum fraction of the head box that must be subject (hair included).
MIN_HEAD_SUBJECT_COVERAGE = 0.55


@dataclass(frozen=True)
class QualityVerdict:
    reason: str | None = None
    detail: str | None = None

    @property
    def ok(self) -> bool:
        return self.reason is None

    @staticmethod
    def accept() -> "QualityVerdict":
        return QualityVerdict()

    @staticmethod
    def reject(reason: str, detail: str | None = None) -> "QualityVerdict":
        return QualityVerdict(reason=reason, detail=detail)


def sharpness(image: Image.Image) -> float:
    """Variance of the Laplacian; low values read as blur or soft focus."""
    gray = np.asarray(image.convert("L"), dtype=np.float32)
    if gray.shape[0] < 3 or gray.shape[1] < 3:
        return 0.0
    lap = (
        -4.0 * gray[1:-1, 1:-1]
        + gray[:-2, 1:-1]
        + gray[2:, 1:-1]
        + gray[1:-1, :-2]
        + gray[1:-1, 2:]
    )
    return float(lap.var())


def check_sharpness(image: Image.Image, minimum: float) -> QualityVerdict:
    value = sharpness(image)
    if value < minimum:
        return QualityVerdict.reject("blurry", f"laplacian variance {value:.1f} < {minimum:.1f}")
    return QualityVerdict.accept()


def check_subject_fraction(fraction: float, minimum: float, maximum: float) -> QualityVerdict:
    if fraction <= 0.0:
        return QualityVerdict.reject("no_subject", "background matte removed everything")
    if fraction < minimum:
        return QualityVerdict.reject("subject_too_small", f"subject covers {fraction:.1%}")
    if fraction > maximum:
        return QualityVerdict.reject("subject_too_large", f"subject covers {fraction:.1%}")
    return QualityVerdict.accept()


def check_framing(head: HeadBox, alpha: np.ndarray, source_width: int) -> QualityVerdict:
    height, width = alpha.shape
    if head.y <= HEAD_CROP_EDGE_TOLERANCE:
        return QualityVerdict.reject("cropped_hairstyle", "head touches the top of the frame")
    if head.bottom >= height - 1:
        return QualityVerdict.reject("cropped_chin", "head extends past the bottom of the frame")

    head_ratio = head.width / float(source_width)
    if head_ratio < MIN_HEAD_WIDTH_RATIO:
        return QualityVerdict.reject("head_too_small", f"head width is {head_ratio:.0%} of frame")
    if head_ratio > MAX_HEAD_WIDTH_RATIO:
        return QualityVerdict.reject("head_too_large", f"head width is {head_ratio:.0%} of frame")

    center_x = (head.x + head.width / 2.0) / float(source_width)
    if abs(center_x - 0.5) > MAX_HEAD_CENTER_OFFSET:
        return QualityVerdict.reject("off_center", f"head centre at x={center_x:.0%}")

    box = alpha[
        max(0, head.y) : min(height, head.bottom),
        max(0, head.x) : min(width, head.x + head.width),
    ]
    coverage = float((box > 0.5).mean()) if box.size else 0.0
    if coverage < MIN_HEAD_SUBJECT_COVERAGE:
        return QualityVerdict.reject(
            "face_missing", f"head region is only {coverage:.0%} subject"
        )
    return QualityVerdict.accept()


def check_jersey(mask: JerseyMask, error: Exception | None) -> QualityVerdict:
    if error is not None:
        return QualityVerdict.reject("invalid_jersey_mask", str(error))
    return QualityVerdict.accept()
