"""Perceptual hashing and coarse face descriptors for duplicate detection.

`phash` is a 64-bit DCT hash used for cheap, exact near-duplicate rejection.
`face_descriptor` is a normalized low-frequency descriptor of the head region
used to catch restyled near-duplicates that a DCT hash misses.
"""

from __future__ import annotations

import numpy as np
from PIL import Image

PHASH_SIZE = 32
PHASH_LOW_FREQ = 8
DESCRIPTOR_SIZE = 16


def _to_gray(image: Image.Image, size: int) -> np.ndarray:
    gray = image.convert("L").resize((size, size), Image.Resampling.LANCZOS)
    return np.asarray(gray, dtype=np.float32)


def _dct_2d(block: np.ndarray) -> np.ndarray:
    """Type-II DCT along both axes using a precomputed matrix."""
    n = block.shape[0]
    indices = np.arange(n)
    basis = np.cos(np.pi * (2 * indices[None, :] + 1) * indices[:, None] / (2 * n))
    basis[0, :] *= 1 / np.sqrt(2)
    return basis @ block @ basis.T


def phash(image: Image.Image) -> str:
    """Hex 64-bit perceptual hash of the luminance channel."""
    small = _to_gray(image, PHASH_SIZE)
    coefficients = _dct_2d(small)
    low = coefficients[:PHASH_LOW_FREQ, :PHASH_LOW_FREQ].flatten()
    # Exclude the DC term when choosing the threshold.
    median = float(np.median(low[1:]))
    bits = (low > median).astype(np.uint8)
    packed = np.packbits(bits)
    return packed.tobytes().hex()


def phash_distance(left: str, right: str) -> int:
    """Hamming distance between two hex phashes."""
    a = np.frombuffer(bytes.fromhex(left), dtype=np.uint8)
    b = np.frombuffer(bytes.fromhex(right), dtype=np.uint8)
    if a.shape != b.shape:
        raise ValueError("phash lengths differ")
    return int(np.unpackbits(a ^ b).sum())


def face_descriptor(image: Image.Image, head: tuple[int, int, int, int]) -> str:
    """Normalized low-frequency descriptor of the head crop, hex encoded."""
    x, y, width, height = head
    box = (max(0, x), max(0, y), max(1, x + width), max(1, y + height))
    crop = image.crop(box).resize((DESCRIPTOR_SIZE, DESCRIPTOR_SIZE), Image.Resampling.LANCZOS)
    values = np.asarray(crop.convert("L"), dtype=np.float32).flatten()
    centered = values - values.mean()
    norm = float(np.linalg.norm(centered))
    if norm > 0:
        centered = centered / norm
    quantized = np.clip(np.round(centered * 127.0), -127, 127).astype(np.int8)
    return quantized.tobytes().hex()


def descriptor_similarity(left: str, right: str) -> float:
    a = np.frombuffer(bytes.fromhex(left), dtype=np.int8).astype(np.float32)
    b = np.frombuffer(bytes.fromhex(right), dtype=np.int8).astype(np.float32)
    if a.shape != b.shape:
        raise ValueError("descriptor lengths differ")
    denom = float(np.linalg.norm(a) * np.linalg.norm(b))
    if denom == 0:
        return 0.0
    return float(np.dot(a, b) / denom)
