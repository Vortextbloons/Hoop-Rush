"""Background matting.

Background removal must be enforced in post-processing rather than trusted to
the prompt, so this module owns it. The default matte estimates the backdrop
colour from the image border and removes pixels close to it, which suits the
enforced flat-neutral backdrop. A learned subject segmenter can be substituted
by implementing `SubjectMatte`; nothing downstream cares which one ran.
"""

from __future__ import annotations

from typing import Protocol

import numpy as np
from PIL import Image

# Fraction of the shorter edge used for border sampling.
BORDER_FRACTION = 0.04
# Distance above which a pixel is certainly subject.
STRONG_DISTANCE = 42.0
# Distance below which a pixel is certainly backdrop.
WEAK_DISTANCE = 14.0


class SubjectMatte(Protocol):
    """Produces a soft alpha channel separating subject from backdrop."""

    name: str

    def alpha(self, image: Image.Image) -> np.ndarray:
        """Return float alpha in [0, 1] with shape (height, width)."""
        ...


def _border_samples(rgb: np.ndarray) -> np.ndarray:
    height, width, _ = rgb.shape
    band = max(1, int(round(min(height, width) * BORDER_FRACTION)))
    edges = np.concatenate(
        [
            rgb[:band, :, :].reshape(-1, 3),
            rgb[-band:, :, :].reshape(-1, 3),
            rgb[:, :band, :].reshape(-1, 3),
            rgb[:, -band:, :].reshape(-1, 3),
        ]
    )
    return edges


def estimate_backdrop(rgb: np.ndarray) -> np.ndarray:
    """Median border colour; robust to a subject touching one edge."""
    samples = _border_samples(rgb)
    return np.median(samples, axis=0)


def _feather(alpha: np.ndarray, radius: int) -> np.ndarray:
    if radius <= 0:
        return alpha
    # Separable box blur; cheap and adequate for a 1px alpha edge.
    kernel = np.ones(2 * radius + 1, dtype=np.float32) / (2 * radius + 1)
    padded = np.pad(alpha, radius, mode="edge")
    horizontal = np.apply_along_axis(lambda row: np.convolve(row, kernel, mode="valid"), 1, padded)
    return np.apply_along_axis(lambda col: np.convolve(col, kernel, mode="valid"), 0, horizontal)


class BorderColorMatte:
    """Distance-to-backdrop matte with a soft ramp and edge feathering."""

    name = "border-color-v1"

    def __init__(self, *, feather_radius: int = 2) -> None:
        self.feather_radius = feather_radius

    def alpha(self, image: Image.Image) -> np.ndarray:
        rgb = np.asarray(image.convert("RGB"), dtype=np.float32)
        backdrop = estimate_backdrop(rgb)
        distance = np.sqrt(((rgb - backdrop) ** 2).sum(axis=2))
        alpha = np.clip((distance - WEAK_DISTANCE) / (STRONG_DISTANCE - WEAK_DISTANCE), 0.0, 1.0)
        return _feather(alpha.astype(np.float32), self.feather_radius)


def apply_alpha(image: Image.Image, alpha: np.ndarray) -> Image.Image:
    """Return an RGBA copy of `image` carrying `alpha` as its transparency."""
    rgba = image.convert("RGBA")
    channel = Image.fromarray(np.clip(alpha * 255.0, 0, 255).astype(np.uint8), mode="L")
    rgba.putalpha(channel)
    return rgba


def subject_fraction(alpha: np.ndarray) -> float:
    if alpha.size == 0:
        return 0.0
    return float((alpha > 0.5).mean())
