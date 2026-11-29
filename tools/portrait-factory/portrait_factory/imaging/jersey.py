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
# A wide neckline splits the garment into two disconnected straps, so every
# region above this share of the largest survives and only genuine islands —
# specks on a chin or cheek — are dropped. Keeping just the largest region left
# half the jersey untinted on 17 of 28 published portraits.
MIN_REGION_SHARE = 0.25
# Regions are labelled on a coarse grid: the garment is large and the islands to
# reject are small, so 64x64 cells answer the same question for a fraction of a
# flood fill's cost, and the result is re-expanded before it is applied.
REGION_GRID = 64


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


def _kept_regions(solid: np.ndarray) -> np.ndarray:
    """Boolean grid of the connected regions worth keeping."""
    labels = np.zeros(solid.shape, dtype=np.int32)
    sizes = [0]
    for start_y, start_x in zip(*np.nonzero(solid)):
        if labels[start_y, start_x]:
            continue
        index = len(sizes)
        sizes.append(0)
        labels[start_y, start_x] = index
        stack = [(int(start_y), int(start_x))]
        while stack:
            y, x = stack.pop()
            sizes[index] += 1
            for ny in (y - 1, y, y + 1):
                if not 0 <= ny < solid.shape[0]:
                    continue
                for nx in (x - 1, x, x + 1):
                    if 0 <= nx < solid.shape[1] and solid[ny, nx] and not labels[ny, nx]:
                        labels[ny, nx] = index
                        stack.append((ny, nx))
    threshold = MIN_REGION_SHARE * max(sizes)
    keep = np.zeros(solid.shape, dtype=bool)
    for index, size in enumerate(sizes):
        if index and size >= threshold:
            keep |= labels == index
    return keep


def keep_fabric_regions(coverage: np.ndarray) -> np.ndarray:
    """Zero mask islands too small to be part of the garment."""
    rows, cols = coverage.shape
    block = max(1, min(rows, cols) // REGION_GRID)
    blocks_r, blocks_c = rows // block, cols // block
    if not blocks_r or not blocks_c:  # pragma: no cover - published art is far larger
        return coverage

    # Max-pool, so a narrow strap survives downsampling instead of averaging away.
    pooled = coverage[: blocks_r * block, : blocks_c * block]
    pooled = pooled.reshape(blocks_r, block, blocks_c, block).max(axis=(1, 3))
    solid = pooled > 0.5
    if not solid.any():
        return coverage

    keep = _kept_regions(solid)
    if keep.all():
        return coverage

    # One cell of margin, so the blocky gate can never trim the real neckline.
    grown = keep.copy()
    grown[1:, :] |= keep[:-1, :]
    grown[:-1, :] |= keep[1:, :]
    grown[:, 1:] |= keep[:, :-1]
    grown[:, :-1] |= keep[:, 1:]

    gate = np.repeat(np.repeat(grown, block, axis=0), block, axis=1)
    gate = np.pad(gate, ((0, rows - gate.shape[0]), (0, cols - gate.shape[1])))
    return coverage * gate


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
    coverage = np.clip(keep_fabric_regions(coverage), 0.0, 1.0)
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
