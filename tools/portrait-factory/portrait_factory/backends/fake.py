"""Deterministic procedural backend for development and tests.

Produces a synthetic head-and-shoulders silhouette against a flat grey
backdrop. It is not photorealistic and is never published: its purpose is to
exercise planning, matting, alignment, masking, encoding, deduplication, and
resume behavior end to end without a GPU. Every distinct seed yields a
different face silhouette, so duplicate detection has something to reject.
"""

from __future__ import annotations

import hashlib

from PIL import Image, ImageDraw

BACKGROUND = (198, 198, 200)
JERSEY = (246, 246, 246)


def _seed_bytes(seed: int, salt: str) -> bytes:
    return hashlib.sha256(f"{salt}:{seed}".encode("utf-8")).digest()


class FakeBackend:
    name = "fake"

    def __init__(self, model_id: str = "synthetic-v1") -> None:
        self.model_id = model_id

    def generate(self, request) -> Image.Image:
        return self.generate_batch([request])[0]

    def generate_batch(self, requests: list) -> list[Image.Image]:
        return [self._render(request) for request in requests]

    def _render(self, request) -> Image.Image:
        digest = _seed_bytes(request.seed, request.prompt)
        size = request.width
        image = Image.new("RGB", (size, size), BACKGROUND)
        draw = ImageDraw.Draw(image)

        unit = size / 100.0
        head_width = (24 + digest[0] % 7) * unit
        head_height = (30 + digest[1] % 6) * unit
        center_x = size / 2 + ((digest[2] % 9) - 4) * unit
        top = (12 + digest[3] % 5) * unit
        bottom = top + head_height
        left = center_x - head_width / 2
        right = center_x + head_width / 2

        # Skin tones span the full range the taxonomy describes. A fixed channel
        # spread is guaranteed on top of the tone ramp so every seed produces a
        # frame with real chroma rather than a grey illustration the monochrome
        # check would reject; the ramp alone dips too low for the darkest tones.
        tone = digest[4] % 100
        base_r = 90 + tone * 1.45
        skin = (
            int(max(70, min(245, base_r + digest[5] % 20))),
            int(max(38, min(190, base_r * 0.66 + digest[6] % 14))),
            int(max(26, min(160, base_r * 0.44 + digest[7] % 12))),
        )
        # Widen separation for very dark tones so the spread stays visible.
        if skin[0] - skin[2] < 46:
            skin = (min(245, skin[0] + 20), skin[1], max(20, skin[2] - 26))

        shoulder_top = bottom + 3 * unit
        draw.polygon(
            [
                (size * 0.08, size),
                (size * 0.2, shoulder_top),
                (size * 0.8, shoulder_top),
                (size * 0.92, size),
            ],
            fill=JERSEY,
        )
        draw.rounded_rectangle(
            [center_x - 7 * unit, bottom - 4 * unit, center_x + 7 * unit, shoulder_top + 4 * unit],
            radius=4 * unit,
            fill=skin,
        )
        draw.ellipse([left, top, right, bottom], fill=skin)

        hair = (
            max(0, skin[0] - 90 - digest[7] % 40),
            max(0, skin[1] - 80 - digest[8] % 40),
            max(0, skin[2] - 70 - digest[9] % 30),
        )
        draw.chord([left, top, right, bottom], 180, 360, fill=hair)

        eye_y = top + head_height * 0.52
        eye_dx = head_width * 0.18
        eye_r = max(1.0, head_width * 0.07)
        for direction in (-1, 1):
            cx = center_x + direction * eye_dx
            draw.ellipse([cx - eye_r, eye_y - eye_r, cx + eye_r, eye_y + eye_r], fill=(40, 40, 45))

        mouth_y = top + head_height * 0.76
        mouth_half = head_width * 0.14
        draw.line(
            [(center_x - mouth_half, mouth_y), (center_x + mouth_half, mouth_y)],
            fill=(96, 60, 58),
            width=max(1, int(unit)),
        )
        return image

    def close(self) -> None:
        return None
