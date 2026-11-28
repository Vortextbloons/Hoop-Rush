"""Deterministic, diversity-aware appearance configuration sampling.

Sampling is weighted by the taxonomy's natural population weights, then
boosted for variations that sit below their configured minimum representation.
Compatibility rules are enforced by rejecting blocked choices as each category
is filled in.

Every function takes an explicit `random.Random` so plans are reproducible from
a stored seed.
"""

from __future__ import annotations

import random
from dataclasses import dataclass
from typing import Mapping

from .taxonomy import Category, Taxonomy, Variation

# Ceiling on the diversity boost so an uncovered variation cannot dominate a
# category for the whole run.
MAX_BOOST = 8.0


@dataclass(frozen=True)
class AppearanceConfig:
    """One full appearance assignment, one variation per category."""

    values: Mapping[str, str]
    key: str

    @classmethod
    def of(cls, taxonomy: Taxonomy, values: Mapping[str, str]) -> "AppearanceConfig":
        ordered = {category.id: values[category.id] for category in taxonomy.categories}
        return cls(values=ordered, key=config_key(taxonomy, ordered))

    def as_dict(self) -> dict[str, str]:
        return dict(self.values)


def config_key(taxonomy: Taxonomy, values: Mapping[str, str]) -> str:
    """Stable identity for a configuration; order follows the taxonomy."""
    return "|".join(f"{category.id}={values[category.id]}" for category in taxonomy.categories)


def parse_config_key(taxonomy: Taxonomy, key: str) -> dict[str, str]:
    values: dict[str, str] = {}
    for part in key.split("|"):
        name, _, value = part.partition("=")
        values[name] = value
    missing = [category.id for category in taxonomy.categories if category.id not in values]
    if missing:
        raise ValueError(f"configuration is missing categories: {', '.join(missing)}")
    return {category.id: values[category.id] for category in taxonomy.categories}


class CoverageView:
    """Read-only coverage lookup used to shape sampling."""

    def __init__(
        self,
        taxonomy: Taxonomy,
        counts: Mapping[str, Mapping[str, int]] | None = None,
    ) -> None:
        self.taxonomy = taxonomy
        self._counts = {category.id: dict(counts.get(category.id, {}) if counts else {}) for category in taxonomy.categories}  # noqa: E501
        self._totals = {
            category.id: sum(self._counts[category.id].values()) for category in taxonomy.categories
        }

    def count(self, category_id: str, variation_id: str) -> int:
        return self._counts.get(category_id, {}).get(variation_id, 0)

    def total(self, category_id: str) -> int:
        return self._totals.get(category_id, 0)

    def share(self, category_id: str, variation_id: str) -> float:
        total = self.total(category_id)
        if total <= 0:
            return 0.0
        return self.count(category_id, variation_id) / total

    def boost(self, variation: Variation) -> float:
        """Weight multiplier that pulls a variation back toward its minimum."""
        if variation.min_share <= 0:
            return 1.0
        observed = self.share(variation.category, variation.id)
        if observed >= variation.min_share:
            return 1.0
        deficit = (variation.min_share - observed) / variation.min_share
        return min(MAX_BOOST, 1.0 + MAX_BOOST * deficit)


def weighted_choice(candidates: list[tuple[Variation, float]], rng: random.Random) -> Variation:
    total = sum(weight for _, weight in candidates)
    if total <= 0:
        raise ValueError("cannot choose from zero total weight")
    roll = rng.random() * total
    running = 0.0
    for variation, weight in candidates:
        running += weight
        if roll < running:
            return variation
    return candidates[-1][0]


def _category_candidates(
    taxonomy: Taxonomy,
    category: Category,
    chosen: Mapping[str, str],
    coverage: CoverageView,
) -> list[tuple[Variation, float]]:
    blocked = taxonomy.blocked_by(dict(chosen))
    candidates: list[tuple[Variation, float]] = []
    for variation in category.variations:
        if variation.key in blocked:
            continue
        candidates.append((variation, variation.weight * coverage.boost(variation)))
    return candidates


def sample_configuration(
    taxonomy: Taxonomy,
    rng: random.Random,
    coverage: CoverageView,
) -> AppearanceConfig:
    """Sample one compatible configuration, weighted and coverage-aware."""
    chosen: dict[str, str] = {}
    for category in taxonomy.categories:
        candidates = _category_candidates(taxonomy, category, chosen, coverage)
        if not candidates:
            # Every variation is blocked: fall back to the category's heaviest
            # unblocked-by-nothing option so a plan can still make progress.
            candidates = [(variation, variation.weight) for variation in category.variations]
        chosen[category.id] = weighted_choice(candidates, rng).id
    return AppearanceConfig.of(taxonomy, chosen)


def sample_configurations(
    taxonomy: Taxonomy,
    rng: random.Random,
    coverage: CoverageView,
    count: int,
    existing: set[str] | None = None,
    *,
    max_attempts_per_config: int = 40,
) -> list[AppearanceConfig]:
    """Sample `count` distinct configurations, tracking coverage as it goes.

    The local coverage view is advanced with each accepted configuration so a
    single planning pass spreads across underrepresented variations instead of
    drawing the same shape repeatedly.
    """
    taken = set(existing or ())
    counts = {category.id: dict() for category in taxonomy.categories}
    for category in taxonomy.categories:
        for variation in category.variations:
            counts[category.id][variation.id] = coverage.count(category.id, variation.id)
    working = CoverageView(taxonomy, counts)

    produced: list[AppearanceConfig] = []
    attempts = 0
    max_attempts = max(1, count) * max(1, max_attempts_per_config)
    while len(produced) < count and attempts < max_attempts:
        attempts += 1
        candidate = sample_configuration(taxonomy, rng, working)
        if candidate.key in taken:
            continue
        taken.add(candidate.key)
        produced.append(candidate)
        for category_id, variation_id in candidate.values.items():
            bucket = counts[category_id]
            bucket[variation_id] = bucket.get(variation_id, 0) + 1
        working = CoverageView(taxonomy, counts)
    return produced
