"""Appearance taxonomy, sampling, and prompt rules."""

from __future__ import annotations

import random

from portrait_factory.appearance.prompt import (
    MAX_PROMPT_WORDS,
    NEGATIVE_PROMPT,
    SUBJECT_TEMPLATE,
    build_prompt,
)
from portrait_factory.appearance.sampling import (
    CoverageView,
    config_key,
    parse_config_key,
    sample_configuration,
    sample_configurations,
)
from portrait_factory.appearance.taxonomy import parse_taxonomy

from .support import FactoryTestCase


class TaxonomyTests(FactoryTestCase):
    def test_initial_categories_cover_the_specification(self) -> None:
        expected = {
            "skinTone": 12,
            "hairstyle": 30,
            "hairColor": 6,
            "faceShape": 8,
            "facialHair": 15,
            "nose": 6,
            "jawline": 5,
            "eyebrows": 5,
            "eyeShape": 5,
            "cheekbones": 5,
            "build": 5,
            "expression": 4,
        }
        actual = {category.id: len(category.variations) for category in self.taxonomy.categories}
        self.assertEqual(actual, expected)

    def test_rejects_unknown_incompatibility_reference(self) -> None:
        raw = {
            "version": 1,
            "categories": [
                {
                    "id": "skinTone",
                    "variations": [{"id": "fair", "prompt": "fair skin"}],
                }
            ],
            "incompatible": [
                {"id": "bad", "when": ["skinTone:fair"], "blocks": ["hairstyle:missing"]}
            ],
        }
        with self.assertRaises(ValueError):
            parse_taxonomy(raw)

    def test_rejects_duplicate_variation_ids(self) -> None:
        raw = {
            "categories": [
                {
                    "id": "skinTone",
                    "variations": [
                        {"id": "fair", "prompt": "a"},
                        {"id": "fair", "prompt": "b"},
                    ],
                }
            ]
        }
        with self.assertRaises(ValueError):
            parse_taxonomy(raw)

    def test_minimum_shares_cannot_exceed_one(self) -> None:
        raw = {
            "categories": [
                {
                    "id": "skinTone",
                    "variations": [
                        {"id": "a", "prompt": "a", "min_share": 0.6},
                        {"id": "b", "prompt": "b", "min_share": 0.6},
                    ],
                }
            ]
        }
        with self.assertRaises(ValueError):
            parse_taxonomy(raw)

    def test_blocked_by_applies_compatibility_rules(self) -> None:
        blocked = self.taxonomy.blocked_by({"faceShape": "heart"})
        self.assertIn("jawline:strong-square", blocked)
        self.assertNotIn("jawline:defined", blocked)


class SamplingTests(FactoryTestCase):
    def test_configurations_are_complete_and_reproducible(self) -> None:
        first = sample_configurations(
            self.taxonomy, random.Random(11), CoverageView(self.taxonomy), 25
        )
        second = sample_configurations(
            self.taxonomy, random.Random(11), CoverageView(self.taxonomy), 25
        )
        self.assertEqual([config.key for config in first], [config.key for config in second])
        self.assertEqual(len(first), 25)
        for config in first:
            self.assertEqual(set(config.values), set(self.taxonomy.keys))

    def test_configurations_are_distinct(self) -> None:
        configs = sample_configurations(
            self.taxonomy, random.Random(3), CoverageView(self.taxonomy), 80
        )
        self.assertEqual(len({config.key for config in configs}), len(configs))

    def test_compatibility_rules_are_respected(self) -> None:
        configs = sample_configurations(
            self.taxonomy, random.Random(9), CoverageView(self.taxonomy), 200
        )
        for config in configs:
            blocked = self.taxonomy.blocked_by(config.as_dict())
            chosen = {f"{name}:{value}" for name, value in config.values.items()}
            self.assertFalse(blocked & chosen, f"{config.key} violates {blocked & chosen}")

    def test_underrepresented_variations_get_boosted(self) -> None:
        category = self.taxonomy.category("skinTone")
        sparse = category.variations[-1]
        coverage = CoverageView(
            self.taxonomy,
            {"skinTone": {variation.id: 500 for variation in category.variations[:-1]}},
        )
        self.assertGreater(coverage.boost(sparse), 1.0)
        self.assertEqual(coverage.boost(category.variations[0]), 1.0)

    def test_boost_decreases_toward_minimum(self) -> None:
        category = self.taxonomy.category("skinTone")
        sparse = category.variations[-1]
        empty = CoverageView(self.taxonomy, {})
        partial_counts = {variation.id: 0 for variation in category.variations}
        partial_counts[sparse.id] = int(sparse.min_share * 100 * 0.5)
        partial_counts[category.variations[0].id] = 100
        partial = CoverageView(self.taxonomy, {"skinTone": partial_counts})
        self.assertGreater(empty.boost(sparse), partial.boost(sparse))

    def test_skips_configurations_already_planned(self) -> None:
        rng = random.Random(5)
        existing = sample_configurations(self.taxonomy, rng, CoverageView(self.taxonomy), 10)
        keys = {config.key for config in existing}
        more = sample_configurations(
            self.taxonomy,
            random.Random(6),
            CoverageView(self.taxonomy),
            10,
            existing=keys,
        )
        self.assertFalse(keys & {config.key for config in more})

    def test_config_key_round_trips(self) -> None:
        config = sample_configuration(self.taxonomy, random.Random(1), CoverageView(self.taxonomy))
        self.assertEqual(parse_config_key(self.taxonomy, config.key), config.as_dict())
        self.assertEqual(config_key(self.taxonomy, config.as_dict()), config.key)


class PromptTests(FactoryTestCase):
    def test_prompt_contains_standard_framing_and_appearance(self) -> None:
        config = sample_configuration(self.taxonomy, random.Random(2), CoverageView(self.taxonomy))
        prompt = build_prompt(self.taxonomy, config.as_dict())
        self.assertTrue(prompt.positive.startswith(SUBJECT_TEMPLATE))
        self.assertIn("plain white sleeveless basketball jersey", prompt.positive)
        self.assertIn(
            self.taxonomy.category("hairstyle").variation(config.values["hairstyle"]).prompt,
            prompt.positive,
        )
        self.assertEqual(prompt.negative, NEGATIVE_PROMPT)

    def test_negative_prompt_forbids_branding_and_crops(self) -> None:
        for term in ("jersey number", "lettering", "cropped head", "multiple people"):
            self.assertIn(term, NEGATIVE_PROMPT)

    def test_prompt_stays_within_clip_budget(self) -> None:
        # SDXL's CLIP encoders take 77 tokens each and words cost ~1.3 tokens.
        # Exceeding this silently truncates the appearance fragments and the
        # model renders collages instead of portraits (measured 0.015 coverage
        # at 68-76 words against 0.516 at 55).
        config = sample_configuration(
            self.taxonomy, random.Random(4), CoverageView(self.taxonomy)
        )
        prompt = build_prompt(self.taxonomy, config.as_dict())
        self.assertLessEqual(len(prompt.positive.split()), MAX_PROMPT_WORDS)
        self.assertIn("one man", prompt.positive)

    def test_dropped_fragments_prefer_least_visible_categories(self) -> None:
        # The budget must sacrifice low-impact attributes, never skin tone or
        # hairstyle, because those define the portrait's identity.
        config = sample_configuration(
            self.taxonomy, random.Random(8), CoverageView(self.taxonomy)
        )
        prompt = build_prompt(self.taxonomy, config.as_dict())
        skin = self.taxonomy.category("skinTone").variation(config.values["skinTone"]).prompt
        hair = self.taxonomy.category("hairstyle").variation(config.values["hairstyle"]).prompt
        self.assertIn(skin, prompt.positive)
        self.assertIn(hair, prompt.positive)
