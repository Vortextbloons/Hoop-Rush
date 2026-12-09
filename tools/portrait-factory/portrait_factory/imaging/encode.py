"""Encoding published portrait and mask assets under a size budget.

Portraits are lossy WebP with alpha; masks are single-channel images. Metadata
is stripped. The encoder lowers quality only when the result would otherwise
blow the average file-size budget, and rejects the encode if quality drops far
enough to damage facial features.
"""

from __future__ import annotations

import io
from dataclasses import dataclass

from PIL import Image


class EncodeError(ValueError):
    """Raised when an asset cannot be encoded within the quality floor."""

    def __init__(self, message: str, reason: str) -> None:
        super().__init__(message)
        self.reason = reason


@dataclass(frozen=True)
class EncodedAsset:
    data: bytes
    width: int
    height: int

    @property
    def byte_size(self) -> int:
        return len(self.data)


# Never drop below this quality for a published portrait; below it, edges and
# facial detail start to visibly fail the standard.
QUALITY_FLOOR = 42


def encode_portrait(
    image: Image.Image,
    *,
    quality: int,
    budget_bytes: int,
    method: int = 4,
) -> EncodedAsset:
    """Encode an RGBA portrait to WebP, stepping quality down to meet budget."""
    if image.mode != "RGBA":
        image = image.convert("RGBA")
    attempt = max(QUALITY_FLOOR, min(100, quality))
    last: bytes | None = None
    while attempt >= QUALITY_FLOOR:
        buffer = io.BytesIO()
        image.save(buffer, format="WEBP", quality=attempt, method=method, alpha_quality=90)
        last = buffer.getvalue()
        if len(last) <= budget_bytes:
            return EncodedAsset(data=last, width=image.width, height=image.height)
        attempt -= 4
    if last is None:  # pragma: no cover - loop always runs at least once
        raise EncodeError("portrait encoding produced no data", "encode_failed")
    if len(last) > budget_bytes * 1.5:
        raise EncodeError(
            f"portrait needs {len(last)} bytes, over 1.5x the {budget_bytes} byte budget",
            "oversized_asset",
        )
    return EncodedAsset(data=last, width=image.width, height=image.height)


def encode_mask(mask: Image.Image, *, quality: int, method: int = 4) -> EncodedAsset:
    """Encode a grayscale jersey mask as WebP (lossy is fine for soft coverage)."""
    if mask.mode != "L":
        mask = mask.convert("L")
    buffer = io.BytesIO()
    mask.save(buffer, format="WEBP", quality=quality, method=method)
    return EncodedAsset(data=buffer.getvalue(), width=mask.width, height=mask.height)


def decode(data: bytes) -> Image.Image:
    return Image.open(io.BytesIO(data))
