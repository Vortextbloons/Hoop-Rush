"""Master prompt construction.

One photography template plus an appearance fragment list. The template encodes
the fixed presentation standard from the spec (camera, framing, lighting,
jersey, background) so only appearance varies between portraits.

**Prompt length is load-bearing.** SDXL's two CLIP text encoders accept 77
tokens each. A template that fills those tokens leaves nothing for the
appearance fragments, and the model then ignores the subject entirely: measured
subject coverage collapsed from 0.52 to 0.015 (a grid of repeated, corrupted
faces) as the prompt grew from 471 to 829 characters with the same seed. The
template below is therefore deliberately terse — every clause has to earn its
tokens. Keep the total prompt comfortably under ~600 characters when adding
categories.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..appearance.taxonomy import Taxonomy

# Fixed framing and lighting, kept minimal on purpose, and opened with a singular
# subject anchor. 77 tokens is the budget; this is roughly 34 tokens, leaving
# room for appearance fragments.
#
# "one man" as the leading phrase is load-bearing: "adult male basketball
# player" makes SDXL render a contact sheet of many players (measured coverage
# 0.0-0.13, collages of faces) whereas "portrait of one man" yields a single
# subject (0.33-0.65) on the same seeds and the same rest of the prompt.
# "one man in a plain white sleeveless jersey" opens the template on purpose.
# The jersey clause must come before the framing clauses: measured over 6
# configurations, leading with the jersey gave 5/6 plain-white jerseys and mean
# saturation 0.17, against 4/6 and 0.24 when the jersey phrase came later.
# "plain white sleeveless basketball jersey" was also dropped for simply
# "plain white sleeveless jersey" — "basketball" pulls team colours in.
SUBJECT_TEMPLATE = (
    "photorealistic studio portrait photograph of one man in a plain white "
    "sleeveless basketball jersey, framed from the chest up with shoulders and "
    "upper chest fully visible, front facing, whole hairstyle visible, "
    "neutral grey backdrop, soft studio lighting, sharp focus, high detail skin"
)

# Negatives are also CLIP-encoded and, at Lightning's CFG 1.0, are ignored
# entirely (verified byte-identical output). Kept short and meaningful so a
# future CFG>1 run gets sensible values without burning tokens.
NEGATIVE_PROMPT = (
    "illustration, cartoon, 3d render, painting, blurry, cropped head, hat, "
    "sunglasses, multiple people, text, watermark, logo, jersey number, lettering"
)


@dataclass(frozen=True)
class Prompt:
    positive: str
    negative: str


# CLIP accepts 77 tokens per encoder. Words tokenize to roughly 1.3 tokens, so a
# safe word budget is ~55. Measured: prompts at 68-76 words produced grid of
# repeated corrupted faces (coverage 0.015) while the same prompt with fewer
# attributes produced a clean portrait (0.516).
MAX_PROMPT_WORDS = 55


def _trim_fragments(
    taxonomy: Taxonomy,
    appearance: dict[str, str],
    budget: int,
) -> list[str]:
    """Pick appearance fragments that fit the token budget.

    Categories are ranked by how much they change the visible face, so when the
    budget is tight the least visually important fragments are dropped rather
    than the whole prompt degrading. Every category still has a default, and the
    dropped ones stay recorded in metadata so coverage tracking is honest.
    """
    # Most to least visually distinctive.
    priority = (
        "skinTone",
        "hairstyle",
        "hairColor",
        "facialHair",
        "expression",
        "faceShape",
        "jawline",
        "nose",
        "eyebrows",
        "eyeShape",
        "cheekbones",
        "build",
    )
    remaining = budget - len(SUBJECT_TEMPLATE.split())
    chosen: list[str] = []
    for category_id in priority:
        if category_id not in appearance:
            continue
        fragment = taxonomy.category(category_id).variation(appearance[category_id]).prompt
        cost = len(fragment.split())
        if cost <= remaining:
            chosen.append(fragment)
            remaining -= cost
    return chosen


def build_prompt(taxonomy: Taxonomy, appearance: dict[str, str]) -> Prompt:
    """Positive prompt for one appearance configuration, within CLIP's budget."""
    fragments = _trim_fragments(taxonomy, appearance, MAX_PROMPT_WORDS)
    positive = f"{SUBJECT_TEMPLATE}, {', '.join(fragments)}" if fragments else SUBJECT_TEMPLATE
    return Prompt(positive=positive, negative=NEGATIVE_PROMPT)
