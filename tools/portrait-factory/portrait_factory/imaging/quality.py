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
# Minimum fraction of the head box that must be subject (hair included). The box
# spans hair, face, and the background margin around them, so a healthy front-
# facing portrait sits near 0.50. Much lower means the box missed the subject.
MIN_HEAD_SUBJECT_COVERAGE = 0.35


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


# Head-box aspect (height / width). A front-facing head reads close to 1.2-1.5;
# a profile view or a head-plus-torso misdetection climbs past 1.9. Kept slightly
# looser than the detector's MAX_HEAD_ASPECT so this rejects only clear outliers.
MAX_HEAD_ASPECT = 1.85


def check_front_facing(rgb: np.ndarray, head: HeadBox) -> QualityVerdict:
    """Flag profile views and torso misdetections via head-box proportions.

    The dark-share eye heuristic measured no better than chance on real output
    (front-facing portraits scored as low as 0.03, profiles 0.33), so rejection
    relies on proportions instead: a profile view is markedly narrower for its
    height than a front-facing head.
    """
    if head.width <= 0:
        return QualityVerdict.reject("face_missing", "head box has no width")
    aspect = head.height / float(head.width)
    if aspect > MAX_HEAD_ASPECT:
        return QualityVerdict.reject(
            "not_front_facing",
            f"head aspect {aspect:.2f} suggests a profile view or torso crop",
        )
    return QualityVerdict.accept()


def check_single_subject(alpha: np.ndarray) -> QualityVerdict:
    """Reject frames containing more than one person."""
    mask = (alpha > 0.5).astype(np.uint8)
    if mask.sum() == 0:
        return QualityVerdict.reject("no_subject", "empty subject mask")

    # Column occupancy: a second person creates a separated column cluster.
    columns = mask.sum(axis=0)
    occupied = columns > max(1, int(mask.shape[0] * 0.04))
    if not occupied.any():
        return QualityVerdict.reject("no_subject", "no sustained column occupancy")
    runs = 0
    previous = False
    gap = 0
    min_gap = max(3, int(mask.shape[1] * 0.02))
    for value in occupied:
        if value:
            if not previous and gap >= min_gap:
                runs += 1
            elif not previous:
                runs += 1 if runs == 0 else 0
            previous = True
            gap = 0
        else:
            previous = False
            gap += 1
    if runs > 1:
        return QualityVerdict.reject("multiple_faces", f"{runs} separated subjects detected")
    return QualityVerdict.accept()


def check_monochrome(rgb: np.ndarray, alpha: np.ndarray | None = None) -> QualityVerdict:
    """Reject desaturated output, which indicates a broken decode, not a portrait.

    Measured on the subject when a matte is available: a neutral grey backdrop
    can dominate a frame with a small head and would otherwise mask real colour.
    """
    sample_rgb = rgb
    if alpha is not None and alpha.shape == rgb.shape[:2]:
        subject = alpha > 0.5
        if subject.any():
            sample_rgb = rgb[subject]

    if sample_rgb.size == 0:
        return QualityVerdict.accept()
    if sample_rgb.ndim == 2:
        pixels = sample_rgb[::4].astype(np.float32)
    else:
        pixels = sample_rgb.astype(np.float32)
    channel_spread = float((pixels.max(axis=-1) - pixels.min(axis=-1)).mean())
    # Real photographs average well above 12 on the subject; a grey frame is near 0.
    if channel_spread < 12.0:
        return QualityVerdict.reject("monochrome", f"channel spread {channel_spread:.1f}")
    return QualityVerdict.accept()


# Jersey colour calibration, measured on real SDXL-Lightning generations.
# Plain white jerseys: mean saturation < 0.15 and < 12% strongly coloured pixels.
# Visible team colour or trim: mean saturation > 0.37 and > 45% strongly coloured.
MAX_JERSEY_SATURATION = 0.22
MAX_JERSEY_STRONG_FRACTION = 0.20
STRONG_SATURATION = 0.45
# A plain white jersey is bright and low-saturation. Measured on published
# RealVisXL output, rejections that slipped through had mean luminance 51 and 87
# where true white jerseys sat at 148-196. Saturation alone misses dark fabric
# because a near-black pixel has little chroma to detect.
MIN_JERSEY_LUMINANCE = 120.0


def check_plain_jersey(rgb: np.ndarray, mask: JerseyMask) -> QualityVerdict:
    """Reject jerseys that are not plain white.

    Two independent failures are checked: colour (team dye or trim) and darkness
    (a black or navy jersey reads as low saturation, so saturation alone let it
    through). Both are needed; measured examples of each exist in the library.
    """
    region = mask.coverage > 0.55
    if int(region.sum()) < 400:
        # Too little jersey visible to judge; the mask check already ran.
        return QualityVerdict.accept()

    pixels = rgb[region]
    if pixels.size == 0:
        return QualityVerdict.accept()

    luminance = 0.299 * pixels[:, 0] + 0.587 * pixels[:, 1] + 0.114 * pixels[:, 2]
    mean_luminance = float(luminance.mean())
    if mean_luminance < MIN_JERSEY_LUMINANCE:
        return QualityVerdict.reject(
            "dark_jersey",
            f"jersey luminance {mean_luminance:.0f} < {MIN_JERSEY_LUMINANCE:.0f}",
        )

    maximum = pixels.max(axis=1)
    minimum = pixels.min(axis=1)
    saturation = np.where(maximum > 0, (maximum - minimum) / np.maximum(maximum, 1.0), 0.0)
    mean_saturation = float(saturation.mean())
    strong_fraction = float((saturation > STRONG_SATURATION).mean())

    if mean_saturation > MAX_JERSEY_SATURATION and strong_fraction > MAX_JERSEY_STRONG_FRACTION:
        return QualityVerdict.reject(
            "colored_jersey",
            f"saturation {mean_saturation:.3f} with {strong_fraction:.0%} strongly coloured",
        )
    return QualityVerdict.accept()
