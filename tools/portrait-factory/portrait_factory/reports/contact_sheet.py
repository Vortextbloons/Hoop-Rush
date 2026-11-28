"""Contact sheets for visual review of accepted portraits.

Renders a grid of published portraits with ids and appearance labels, plus the
jersey mask beside each face so mask quality is reviewable in the same glance.
"""

from __future__ import annotations

import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from ..production import assets
from ..production.repository import ProductionRepository
from ..settings import FactorySettings
from ..store import Database

CELL = 192
PADDING = 8
LABEL_HEIGHT = 30
BACKGROUND = (24, 26, 30)
LABEL_COLOR = (222, 226, 234)
CHECKER = (58, 62, 70)


def _checkered_tile(size: int) -> Image.Image:
    tile = Image.new("RGBA", (size, size), (255, 255, 255, 0))
    draw = ImageDraw.Draw(tile)
    step = max(8, size // 12)
    for y in range(0, size, step):
        for x in range(0, size, step):
            if (x // step + y // step) % 2 == 0:
                draw.rectangle([x, y, x + step - 1, y + step - 1], fill=(*CHECKER, 255))
    return tile


def _font():
    try:
        return ImageFont.load_default(size=11)
    except TypeError:  # Pillow < 10.1 has no size argument
        return ImageFont.load_default()


def _fit(text: str, font, max_width: int) -> str:
    """Trim with an ellipsis so labels never bleed into the next cell."""
    if font.getlength(text) <= max_width:
        return text
    ellipsis = "\u2026"
    trimmed = text
    while trimmed and font.getlength(trimmed + ellipsis) > max_width:
        trimmed = trimmed[:-1]
    return trimmed + ellipsis


def _cell(portrait: Image.Image, label: str) -> Image.Image:
    canvas = Image.new("RGB", (CELL, CELL + LABEL_HEIGHT), BACKGROUND)
    backdrop = _checkered_tile(CELL)
    fitted = portrait.convert("RGBA").resize((CELL, CELL), Image.Resampling.LANCZOS)
    backdrop.alpha_composite(fitted)
    canvas.paste(backdrop.convert("RGB"), (0, 0))
    draw = ImageDraw.Draw(canvas)
    font = _font()
    draw.text((4, CELL + 7), _fit(label, font, CELL - 8), fill=LABEL_COLOR, font=font)
    return canvas


def _short_appearance(appearance: dict[str, str], limit: int = 2) -> str:
    parts = [f"{name}:{value}" for name, value in list(appearance.items())[:limit]]
    return " ".join(parts)


def render_contact_sheet(
    database: Database,
    repository: ProductionRepository,
    settings: FactorySettings,
    *,
    output: Path,
    limit: int = 60,
    columns: int = 6,
    with_masks: bool = False,
) -> Path:
    with database.open() as connection:
        rows = repository.recent_portraits(connection, limit)

    if not rows:
        raise ValueError("no published portraits to render")

    cell_width = CELL
    per_row = max(1, columns) * (2 if with_masks else 1)
    rows_count = (len(rows) + max(1, columns) - 1) // max(1, columns)
    sheet = Image.new(
        "RGB",
        (
            per_row * (cell_width + PADDING) + PADDING,
            rows_count * (CELL + LABEL_HEIGHT + PADDING) + PADDING,
        ),
        BACKGROUND,
    )

    for index, row in enumerate(rows):
        row_index, column_index = divmod(index, max(1, columns))
        x = PADDING + column_index * (cell_width + PADDING) * (2 if with_masks else 1)
        y = PADDING + row_index * (CELL + LABEL_HEIGHT + PADDING)

        portrait_id = str(row["portrait_id"])
        portrait_file = assets.resolve_published(settings, str(row["portrait_path"]))
        if portrait_file.is_file():
            with Image.open(portrait_file) as image:
                portrait = image.copy()
            appearance = json.loads(str(row["appearance_json"]))
            sheet.paste(
                _cell(portrait, f"{portrait_id} {row['portrait_bytes']}B"), (x, y)
            )
            if with_masks:
                mask_file = assets.resolve_published(settings, str(row["mask_path"]))
                if mask_file.is_file():
                    with Image.open(mask_file) as mask:
                        mask_rgba = mask.convert("RGBA")
                    sheet.paste(_cell(mask_rgba, _short_appearance(appearance)), (x + cell_width + PADDING, y))

    output.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(output, format="PNG", optimize=True)
    return output
