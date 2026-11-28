"""Appearance taxonomy: categories, weights, minimums, and compatibility.

Owns parsing and validation of `data/appearance.json`. Sampling lives in
`appearance.sampling`; this module only describes what is selectable.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path


class TaxonomyError(ValueError):
    """Raised when the appearance taxonomy is malformed."""


@dataclass(frozen=True)
class Variation:
    category: str
    id: str
    prompt: str
    weight: float
    min_share: float

    @property
    def key(self) -> str:
        return f"{self.category}:{self.id}"


@dataclass(frozen=True)
class Category:
    id: str
    label: str
    variations: tuple[Variation, ...]

    def variation(self, variation_id: str) -> Variation:
        for variation in self.variations:
            if variation.id == variation_id:
                return variation
        raise TaxonomyError(f"unknown {self.id} variation: {variation_id}")

    @property
    def total_weight(self) -> float:
        return sum(variation.weight for variation in self.variations)


@dataclass(frozen=True)
class Incompatibility:
    id: str
    when: tuple[str, ...]
    blocks: tuple[str, ...]


@dataclass(frozen=True)
class Taxonomy:
    version: int
    categories: tuple[Category, ...]
    incompatibilities: tuple[Incompatibility, ...]

    def category(self, category_id: str) -> Category:
        for category in self.categories:
            if category.id == category_id:
                return category
        raise TaxonomyError(f"unknown category: {category_id}")

    @property
    def keys(self) -> tuple[str, ...]:
        return tuple(category.id for category in self.categories)

    def blocked_by(self, chosen: dict[str, str]) -> frozenset[str]:
        """Variation keys disallowed by a partially chosen configuration."""
        selected = frozenset(f"{name}:{value}" for name, value in chosen.items())
        blocked: set[str] = set()
        for rule in self.incompatibilities:
            if all(condition in selected for condition in rule.when):
                blocked.update(rule.blocks)
        return frozenset(blocked)

    def variations(self) -> tuple[Variation, ...]:
        return tuple(variation for category in self.categories for variation in category.variations)

    def prompt_for(self, config: dict[str, str]) -> str:
        """Prompt fragments in taxonomy order for a full configuration."""
        parts: list[str] = []
        for category in self.categories:
            variation_id = config.get(category.id)
            if variation_id is None:
                continue
            parts.append(category.variation(variation_id).prompt)
        return ", ".join(parts)


def _number(raw: dict, key: str, *, default: float | None = None) -> float:
    value = raw.get(key, default)
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise TaxonomyError(f"{key!r} must be a number, got {value!r}")
    if value < 0:
        raise TaxonomyError(f"{key!r} must not be negative, got {value!r}")
    return float(value)


def parse_taxonomy(raw: object) -> Taxonomy:
    if not isinstance(raw, dict):
        raise TaxonomyError("taxonomy root must be an object")
    raw_categories = raw.get("categories")
    if not isinstance(raw_categories, list) or not raw_categories:
        raise TaxonomyError("taxonomy must declare at least one category")

    categories: list[Category] = []
    seen_categories: set[str] = set()
    for entry in raw_categories:
        if not isinstance(entry, dict):
            raise TaxonomyError("each category must be an object")
        category_id = entry.get("id")
        if not isinstance(category_id, str) or not category_id:
            raise TaxonomyError("each category needs a non-empty string id")
        if category_id in seen_categories:
            raise TaxonomyError(f"duplicate category id: {category_id}")
        seen_categories.add(category_id)

        raw_variations = entry.get("variations")
        if not isinstance(raw_variations, list) or not raw_variations:
            raise TaxonomyError(f"category {category_id!r} needs at least one variation")
        variations: list[Variation] = []
        seen_variations: set[str] = set()
        for variation_entry in raw_variations:
            if not isinstance(variation_entry, dict):
                raise TaxonomyError(f"variation in {category_id!r} must be an object")
            variation_id = variation_entry.get("id")
            if not isinstance(variation_id, str) or not variation_id:
                raise TaxonomyError(f"variation in {category_id!r} needs a non-empty id")
            if variation_id in seen_variations:
                raise TaxonomyError(f"duplicate variation {category_id}:{variation_id}")
            seen_variations.add(variation_id)
            prompt = variation_entry.get("prompt")
            if not isinstance(prompt, str) or not prompt.strip():
                raise TaxonomyError(f"{category_id}:{variation_id} needs a prompt fragment")
            variations.append(
                Variation(
                    category=category_id,
                    id=variation_id,
                    prompt=prompt,
                    weight=_number(variation_entry, "weight", default=1.0),
                    min_share=_number(variation_entry, "min_share", default=0.0),
                )
            )
        if sum(variation.weight for variation in variations) <= 0:
            raise TaxonomyError(f"category {category_id!r} has zero total weight")
        if sum(variation.min_share for variation in variations) > 1.0:
            raise TaxonomyError(f"category {category_id!r} minimum shares exceed 100%")
        categories.append(
            Category(
                id=category_id,
                label=str(entry.get("label", category_id)),
                variations=tuple(variations),
            )
        )

    raw_rules = raw.get("incompatible", [])
    if not isinstance(raw_rules, list):
        raise TaxonomyError("`incompatible` must be a list")
    rules: list[Incompatibility] = []
    known = {variation.key for category in categories for variation in category.variations}
    for rule in raw_rules:
        if not isinstance(rule, dict):
            raise TaxonomyError("each incompatibility must be an object")
        rule_id = rule.get("id")
        when = rule.get("when")
        blocks = rule.get("blocks")
        if not isinstance(rule_id, str) or not rule_id:
            raise TaxonomyError("each incompatibility needs an id")
        if not isinstance(when, list) or not when or not isinstance(blocks, list) or not blocks:
            raise TaxonomyError(f"incompatibility {rule_id!r} needs non-empty when/blocks lists")
        for key in (*when, *blocks):
            if key not in known:
                raise TaxonomyError(
                    f"incompatibility {rule_id!r} references unknown variation {key!r}"
                )
        rules.append(Incompatibility(id=rule_id, when=tuple(when), blocks=tuple(blocks)))

    return Taxonomy(
        version=int(raw.get("version", 1)),
        categories=tuple(categories),
        incompatibilities=tuple(rules),
    )


def load_taxonomy(path: Path) -> Taxonomy:
    if not path.is_file():
        raise TaxonomyError(f"missing appearance taxonomy: {path}")
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        raise TaxonomyError(f"invalid JSON in {path}: {error}") from error
    return parse_taxonomy(raw)
