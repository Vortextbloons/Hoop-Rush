"""Master prompt construction.

One photography template plus an appearance fragment list. The template encodes
the fixed presentation standard from the spec (camera, framing, lighting,
jersey, background) so only appearance varies between portraits.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..appearance.taxonomy import Taxonomy

# Fixed framing and lighting. Kept in one place so an approved A1 change is a
# one-line edit that bumps `versions.prompt_template`.
SUBJECT_TEMPLATE = (
    "photorealistic studio portrait photograph of an adult male professional "
    "basketball player, front-facing head-and-shoulders composition, entire "
    "hairstyle visible, centered head, consistent head size, natural expression, "
    "plain white sleeveless basketball jersey with no branding, lettering, "
    "numbers or trim, soft even studio key light from the front-left with subtle "
    "fill, neutral flat light grey backdrop, shallow depth of field, sharp focus "
    "on the eyes, high detail skin texture, editorial sports photography"
)

NEGATIVE_PROMPT = (
    "illustration, painting, cartoon, anime, 3d render, cgi, doll, plastic skin, "
    "over-smoothed, airbrushed, extra fingers, deformed hands, distorted face, "
    "asymmetric eyes, crossed eyes, extra heads, multiple people, cropped head, "
    "cropped hair, hat, cap, headband, bandana, sunglasses, eyeglasses, jewelry, "
    "earring, tattoo, open mouth, screaming, grimacing, tongue out, side profile, "
    "looking away, low angle, high angle, tilted head, motion blur, heavy grain, "
    "jpeg artifacts, text, watermark, signature, logo, jersey number, lettering, "
    "dark background, busy background, vignette, harsh shadows, aged face, child, "
    "elderly"
)


@dataclass(frozen=True)
class Prompt:
    positive: str
    negative: str


def build_prompt(taxonomy: Taxonomy, appearance: dict[str, str]) -> Prompt:
    """Positive prompt for one appearance configuration."""
    fragments = taxonomy.prompt_for(appearance)
    if fragments:
        positive = f"{SUBJECT_TEMPLATE}, {fragments}"
    else:  # pragma: no cover - taxonomy always yields fragments
        positive = SUBJECT_TEMPLATE
    return Prompt(positive=positive, negative=NEGATIVE_PROMPT)
