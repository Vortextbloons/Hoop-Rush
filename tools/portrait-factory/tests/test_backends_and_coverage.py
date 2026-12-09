"""Model presets, coverage tree, and subject matte integration."""

from __future__ import annotations

import json
from dataclasses import replace

from PIL import Image

from portrait_factory.backends.presets import (
    DEFAULT_RECOMMENDATION,
    PRESETS,
    preset,
    production_presets,
)
from portrait_factory.backends import create_backends
from portrait_factory.backends.sdcpp_server import server_endpoints
from portrait_factory.imaging.matte import BorderColorMatte, subject_fraction
from portrait_factory.imaging.subject_matte import (
    DEFAULT_MODEL_PATH,
    OnnxSubjectMatte,
    SubjectMatteUnavailable,
    build_subject_matte,
)
from portrait_factory.production import assets
from portrait_factory.production.pipeline import process_candidate
from portrait_factory.production.planner import Planner
from portrait_factory.production.runner import ProductionRunner
from portrait_factory.reports.coverage_tree import build_coverage_tree, coverage_counts

from .support import FactoryTestCase
from .test_imaging import portrait_fixture


class PresetTests(FactoryTestCase):
    def test_every_preset_declares_a_license(self) -> None:
        for item in PRESETS:
            self.assertTrue(item.license)
            self.assertGreaterEqual(item.steps, 1)

    def test_noncommercial_preset_is_not_shippable(self) -> None:
        blocked = [item for item in PRESETS if not item.redistribution_ok]
        self.assertTrue(blocked)
        shippable_ids = {item.id for item in production_presets()}
        for item in blocked:
            self.assertNotIn(item.id, shippable_ids)

    def test_recommended_preset_ships_and_avoids_two_steps(self) -> None:
        # 2-step Lightning produces scanline artifacts on the measured GPU, so the
        # shipped recommendation is the 4-step variant despite the spec naming
        # 2-step as the primary candidate.
        chosen = preset(DEFAULT_RECOMMENDATION)
        self.assertTrue(chosen.redistribution_ok)
        self.assertGreaterEqual(chosen.steps, 4)

    def test_fastest_shippable_preset_exists(self) -> None:
        fastest = [item for item in production_presets() if item.speed == "fastest"]
        self.assertTrue(fastest)

    def test_unknown_preset_is_rejected(self) -> None:
        with self.assertRaises(KeyError):
            preset("does-not-exist")


class CoverageTreeTests(FactoryTestCase):
    def _produce(self, limit: int = 8) -> None:
        Planner(self.database, self.repository, self.taxonomy, self.settings).plan()
        ProductionRunner(
            database=self.database,
            repository=self.repository,
            taxonomy=self.taxonomy,
            settings=self.settings,
            backend=__import__(
                "portrait_factory.backends.fake", fromlist=["FakeBackend"]
            ).FakeBackend(),
        ).run(limit=limit)

    def test_tree_groups_portraits_by_variation(self) -> None:
        self._produce()
        build_coverage_tree(
            self.database, self.repository, self.settings, self.taxonomy
        )
        counts = coverage_counts(self.settings)
        self.assertTrue(counts)
        with self.database.open() as connection:
            rows = self.repository.all_published(connection)

        total_links = sum(int(row["portraits"]) for row in counts)
        expected = 0
        for row in rows:
            if str(row["validation_status"]) == "rejected":
                continue
            expected += len(json.loads(str(row["appearance_json"])))
        self.assertEqual(total_links, expected)

    def test_tree_paths_match_appearance_attributes(self) -> None:
        self._produce()
        build_coverage_tree(
            self.database, self.repository, self.settings, self.taxonomy
        )
        with self.database.open() as connection:
            row = self.repository.all_published(connection)[0]
        portrait_id = str(row["portrait_id"])
        appearance = json.loads(str(row["appearance_json"]))
        for category, variation in appearance.items():
            path = assets.coverage_path(self.settings, category, variation, portrait_id)
            self.assertTrue(path.is_file(), path)

    def test_rebuilding_is_idempotent_and_prunes_orphans(self) -> None:
        self._produce()
        build_coverage_tree(self.database, self.repository, self.settings, self.taxonomy)
        stray = self.settings.library_dir / "coverage" / "skinTone" / "fair" / "portrait_999999.webp"
        stray.parent.mkdir(parents=True, exist_ok=True)
        stray.write_bytes(b"orphan")

        build_coverage_tree(self.database, self.repository, self.settings, self.taxonomy)
        self.assertFalse(stray.exists())

    def test_manifest_does_not_reference_coverage_tree(self) -> None:
        from portrait_factory.reports.manifest import build_manifest

        self._produce()
        build_coverage_tree(self.database, self.repository, self.settings, self.taxonomy)
        manifest = build_manifest(self.database, self.repository, self.settings)
        for entry in manifest["portraits"]:
            self.assertNotIn("coverage/", entry["portrait"])
            self.assertNotIn("coverage/", entry["mask"])


class ParallelGenerationTests(FactoryTestCase):
    def test_server_endpoints_use_consecutive_ports(self) -> None:
        self.assertEqual(
            server_endpoints("http://127.0.0.1:1234", 3),
            ["http://127.0.0.1:1234", "http://127.0.0.1:1235", "http://127.0.0.1:1236"],
        )
        self.assertEqual(
            server_endpoints("http://127.0.0.1:1234", 1), ["http://127.0.0.1:1234"]
        )

    def test_non_server_backend_stays_single_worker(self) -> None:
        # The loaded test settings ask for parallel generation, but only the
        # sd-server backend has parallel instances behind it.
        self.assertGreaterEqual(self.settings.runner.generation_workers, 1)
        settings = replace(
            self.settings, backend=replace(self.settings.backend, backend="fake")
        )
        self.assertEqual(len(create_backends(settings)), 1)


class SubjectMatteTests(FactoryTestCase):
    def test_build_falls_back_when_model_missing(self) -> None:
        matte = build_subject_matte(self.temp_dir / "absent.onnx")
        self.assertIsInstance(matte, BorderColorMatte)

    def test_missing_model_raises_from_direct_construction(self) -> None:
        with self.assertRaises(SubjectMatteUnavailable):
            OnnxSubjectMatte(self.temp_dir / "absent.onnx")

    def test_pipeline_uses_injected_matte(self) -> None:
        calls: list[int] = []

        class CountingMatte:
            name = "counting"

            def alpha(self, image: Image.Image):
                calls.append(image.width)
                return BorderColorMatte().alpha(image)

        outcome = process_candidate(portrait_fixture(), self.settings, matte=CountingMatte())
        self.assertIsNone(outcome.rejection)
        # One matte pass per candidate: the reference image reuses the alpha
        # instead of running the matte a second time.
        self.assertEqual(len(calls), 1)

    def test_onnx_matte_matches_colour_contract_when_available(self) -> None:
        if not DEFAULT_MODEL_PATH.is_file():
            self.skipTest("u2net model not installed")
        matte = OnnxSubjectMatte(DEFAULT_MODEL_PATH)
        alpha = matte.alpha(portrait_fixture())
        self.assertEqual(alpha.shape, (512, 512))
        self.assertGreaterEqual(float(alpha.min()), 0.0)
        self.assertLessEqual(float(alpha.max()), 1.0)
        self.assertLess(float(alpha[0, 0]), 0.05)
        self.assertGreater(float(alpha[150, 256]), 0.5)
        self.assertLess(subject_fraction(alpha), 0.95)
