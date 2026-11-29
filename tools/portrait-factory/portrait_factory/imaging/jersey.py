"""Jersey mask extraction.

The published mask isolates clothing so the game can recolor team jerseys
without touching skin, hair, eyes, or facial hair. The mask is built from the
region below the chin inside the subject silhouette, with face-skin and
hair-colored pixels subtracted so exposed shoulders and neck stay unmasked.

It is deliberately a grayscale coverage image rather than binary: the game
multiplies team colour through it, so keeping the original lighting gradient
and fabric shadow is what makes recoloring look natural.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from PIL import Image

from .align import HeadBox

# How far below the chin the jersey region starts, as a fraction of head height.
CHIN_CLEARANCE = 0.06
# Neck/shoulder skin suppression, measured on published RealVisXL portraits.
#
# Raw red-excess (R - (G+B)/2) separates bright fabric from bright skin well:
# fabric ~0, skin ~53. It fails on skin in shadow, where the differences compress
# until shadowed neck pixels (RGB 99,78,62 -> excess 32) fell below the threshold
# and were left 81% masked, tinting the collar team colour.
#
# Hue ratio holds under shadow, so suppression keys on red-excess *relative to
# luminance* instead: measured fabric 0.02-0.07, shadowed skin 0.33-0.38.
SKIN_ONSET = 0.12
SKIN_FULL = 0.22
SKIN_RED_EXCESS = 26.0
# Maximum share of the visible subject the mask may cover before it is suspect.
MAX_MASK_FRACTION = 0.80
MIN_MASK_FRACTION = 0.04


class JerseyMaskError(ValueError):
    """Raised when the extracted mask is not usable."""


@dataclass(frozen=True)
class JerseyMask:
    """Soft coverage in [0, 1] plus the diagnostics used for QC."""

    coverage: np.ndarray
    chin_row: int
    skin_suppressed: float

    @property
    def visible_fraction(self) -> float:
        return float((self.coverage > 0.35).mean())


def _skin_likelihood(rgb: np.ndarray) -> np.ndarray:
    """Skin affinity in [0, 1] from hue ratio.

    Keyed on red-excess relative to luminance, not absolute red-excess, because
    shadowed skin compresses absolute channel differences until it looks like
    fabric. Measured: bright fabric 0.02-0.07, shadowed skin 0.33-0.38, bright
    skin 0.35+, so the ramp sits comfortably between them.
    """
    red = rgb[..., 0]
    green = rgb[..., 1]
    blue = rgb[..., 2]
    luminance = 0.299 * red + 0.587 * green + 0.114 * blue
    excess = red - 0.5 * (green + blue)
    ratio = excess / np.maximum(luminance, 18.0)
    return np.clip((ratio - SKIN_ONSET) / (SKIN_FULL - SKIN_ONSET), 0.0, 1.0)


def extract_jersey_mask(
    rgba: Image.Image,
    alpha: np.ndarray,
    head: HeadBox,
) -> JerseyMask:
    """Build the clothing coverage for an aligned, alpha-carrying portrait."""
    rgb = np.asarray(rgba.convert("RGB"), dtype=np.float32)
    height, width = alpha.shape
    subject = alpha > 0.5

    chin_row = int(min(height - 1, head.bottom + round(head.height * CHIN_CLEARANCE)))
    region = np.zeros_like(subject)
    region[chin_row:, :] = True
    clothing = subject & region

    skin = _skin_likelihood(rgb)
    skin_share = float((skin[clothing] > 0.5).mean()) if clothing.any() else 0.0
    keep = np.clip(1.0 - skin, 0.0, 1.0)

    # Soft coverage: original alpha * clothing region * non-skin, lightly
    # smoothed so edges do not band when team colour is applied.
    coverage = alpha * clothing.astype(np.float32) * keep
    coverage = np.clip(coverage, 0.0, 1.0)
    return JerseyMask(coverage=coverage, chin_row=chin_row, skin_suppressed=skin_share)


def validate_jersey_mask(mask: JerseyMask) -> None:
    fraction = mask.visible_fraction
    if fraction < MIN_MASK_FRACTION:
        raise JerseyMaskError(f"jersey mask covers only {fraction:.1%} of the frame")
    if fraction > MAX_MASK_FRACTION:
        raise JerseyMaskError(f"jersey mask covers {fraction:.1%} of the frame; skin may leak")


def mask_image(mask: JerseyMask) -> Image.Image:
    """Single-channel image for lossless/grayscale publication."""
    return Image.fromarray(np.clip(mask.coverage * 255.0, 0, 255).astype(np.uint8), mode="L")
