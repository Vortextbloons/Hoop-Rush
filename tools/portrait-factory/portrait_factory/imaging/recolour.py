"""Team recolouring of a portrait through its published jersey mask.

This is the reference implementation of the runtime recolour: the game ships the
same arithmetic in TypeScript, so the rules here are kept explicit and the mask
is expected to arrive already cleaned by `extract_jersey_mask`. Nothing here
re-derives mask topology — a browser should never pay for a flood fill per
avatar.
"""

from __future__ import annotations

import numpy as np
from PIL import Image

# Darkest a fabric shadow may become, as a fraction of full team colour.
# Measured: raw jersey shadows reach luminance 27-47 of 255, and multiplying the
# team colour by that produced solid black blobs on collars.
SHADOW_FLOOR = 0.55
# Collar and armhole trim is dark and neutral, measured at RGB(33,34,27) with
# chroma 0.02 against fabric's 0.05-0.14. Trim keeps its original colour.
TRIM_MAX_LUMINANCE = 0.34
TRIM_MAX_CHROMA = 0.20
# Mask coverage ramp. Below the low mark is background or skin, above the high
# mark is confidently fabric. Smoothstep between them keeps the neckline edge
# smooth; a hard threshold produced a visible staircase.
MASK_SOFT_LO = 0.45
MASK_SOFT_HI = 0.80


def recolour(
    portrait: Image.Image,
    mask: Image.Image,
    colour: tuple[int, int, int],
) -> Image.Image:
    """Apply team colour through the mask, preserving fabric shading and trim."""
    pixels = np.asarray(portrait.convert("RGBA"), dtype=np.float32)
    coverage = np.asarray(mask.convert("L"), dtype=np.float32) / 255.0
    rgb = pixels[..., :3]
    if not (coverage > 0.5).any():
        return portrait

    # Sharpen rather than binarise. A hard threshold gave a visible staircase on
    # the neckline; a steep ramp keeps fabric coverage smooth while still
    # excluding skin that the mask only partially covers.
    weight = np.clip((coverage - MASK_SOFT_LO) / (MASK_SOFT_HI - MASK_SOFT_LO), 0.0, 1.0)
    weight = weight * weight * (3.0 - 2.0 * weight)

    luminance = (0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]) / 255.0
    base = np.array(colour, dtype=np.float32) / 255.0

    # Trim: dark and near-neutral. Chroma is the discriminator, since shadowed
    # white fabric stays slightly cool while printed black trim is neutral.
    maximum = rgb.max(axis=2) / 255.0
    minimum = rgb.min(axis=2) / 255.0
    chroma = np.where(maximum > 0, (maximum - minimum) / np.maximum(maximum, 1e-6), 0.0)
    trim = ((luminance < TRIM_MAX_LUMINANCE) & (chroma < TRIM_MAX_CHROMA)).astype(np.float32)
    fabric = weight * (1.0 - trim)

    region = fabric > 0.5
    if not region.any():
        return portrait

    low = float(np.percentile(luminance[region], 3))
    high = float(np.percentile(luminance[region], 97))
    span = max(0.08, high - low)
    normalised = np.clip((luminance - low) / span, 0.0, 1.0)
    shade = SHADOW_FLOOR + (1.0 - SHADOW_FLOOR) * normalised

    tinted = np.clip(base[None, None, :] * shade[..., None], 0.0, 1.0) * 255.0

    detail = np.clip((luminance - 0.5) * 0.22, -0.06, 0.06)[..., None]
    tinted = np.clip(tinted * (1.0 + detail), 0.0, 255.0)

    blended = rgb * (1 - fabric[..., None]) + tinted * fabric[..., None]
    combined = np.concatenate([blended, pixels[..., 3:]], axis=2)
    return Image.fromarray(np.clip(combined, 0, 255).astype(np.uint8), "RGBA")
