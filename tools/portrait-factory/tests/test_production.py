"""Production rules: id permanence, appending, resume, dedupe, cleanup, manifest."""

from __future__ import annotations

import json
from dataclasses import replace

from portrait_factory.backends.fake import FakeBackend
from portrait_factory.imaging.align import HeadBox
from portrait_factory.imaging.dedupe import DuplicateIndex
from portrait_factory.imaging.hashing import face_descriptor
from portrait_factory.production.cleanup import cleanup
from portrait_factory.production.pipeline import descriptor_box, process_candidate
from portrait_factory.production.planner import Planner
from portrait_factory.production.publish import publish_library
from portrait_factory.production.reindex import reindex_library
from portrait_factory.production.runner import ProductionRunner
from portrait_factory.reports.manifest import build_manifest
from portrait_factory.reports.status import validate_library
from portrait_factory.store import portrait_id_for, portrait_sequence

from .support import FactoryTestCase
from .test_imaging import portrait_fixture


class PortraitIdTests(FactoryTestCase):
    def test_ids_are_zero_padded_and_stable(self) -> None:
        self.assertEqual(portrait_id_for(1), "portrait_000001")
        self.assertEqual(portrait_id_for(20_000), "portrait_020000")
        self.assertEqual(portrait_sequence("portrait_020000"), 20_000)

    def test_sequence_zero_is_invalid(self) -> None:
        with self.assertRaises(ValueError):
            portrait_id_for(0)


class PlannerTests(FactoryTestCase):
    def _planner(self, **production) -> Planner:
        settings = self.settings
        if production:
            settings = replace(settings, production=replace(settings.production, **production))
        return Planner(self.database, self.repository, self.taxonomy, settings)

    def test_plan_matches_target_via_seeds_per_config(self) -> None:
        # A fresh plan has no observed yield, so it budgets for the documented
        # 75% acceptance assumption, rounded up to whole seed groups.
        planner = self._planner(target_portraits=24, seeds_per_config=8)
        result = planner.plan()
        self.assertEqual(result.planned_candidates, 32)
        self.assertEqual(result.planned_configs, 4)

    def test_raising_target_appends_without_resetting(self) -> None:
        planner = self._planner(target_portraits=16, seeds_per_config=8)
        planner.plan()
        with self.database.open() as connection:
            first = self.repository.candidate_count(connection)
            first_configs = self.repository.config_keys(connection)

        raised = self._planner(target_portraits=40, seeds_per_config=8).plan()
        self.assertGreater(raised.planned_candidates, 0)
        with self.database.open() as connection:
            after = self.repository.candidate_count(connection)
            after_configs = self.repository.config_keys(connection)
            pending_before = first
        self.assertEqual(after, first + raised.planned_candidates)
        self.assertTrue(first_configs.issubset(after_configs))
        self.assertGreater(pending_before, 0)

    def test_replanning_the_same_target_adds_nothing(self) -> None:
        planner = self._planner(target_portraits=16, seeds_per_config=8)
        planner.plan()
        again = planner.plan()
        self.assertEqual(again.planned_candidates, 0)
        self.assertEqual(again.planned_configs, 0)

    def test_planning_is_reproducible(self) -> None:
        first = self._planner(target_portraits=16, seeds_per_config=8)
        with self.database.open() as connection:
            first.plan()
            a = self.repository.candidate_count(connection)
            keys_a = sorted(self.repository.config_keys(connection))
        self.tearDown()
        self.setUp()
        second = self._planner(target_portraits=16, seeds_per_config=8)
        with self.database.open() as connection:
            second.plan()
            b = self.repository.candidate_count(connection)
            keys_b = sorted(self.repository.config_keys(connection))
        self.assertEqual(a, b)
        self.assertEqual(keys_a, keys_b)


class PipelineTests(FactoryTestCase):
    def test_published_portrait_carries_alpha_and_mask(self) -> None:
        outcome = process_candidate(portrait_fixture(), self.settings)
        self.assertIsNone(outcome.rejection)
        result = outcome.result
        assert result is not None
        self.assertEqual(result.portrait_image.mode, "RGBA")
        self.assertEqual(result.reference_image.mode, "RGBA")
        self.assertEqual(result.mask_image.mode, "L")
        self.assertEqual(result.width, self.settings.image.published_resolution)
        self.assertLessEqual(len(result.portrait_bytes), self.settings.image.average_portrait_bytes)

    def test_stage_timings_are_recorded_for_accepted_candidates(self) -> None:
        timings: dict[str, float] = {}
        outcome = process_candidate(portrait_fixture(), self.settings, timings=timings)
        self.assertIsNone(outcome.rejection)
        for stage in ("matte", "detect", "dedupe", "encode"):
            self.assertIn(stage, timings)
            self.assertGreaterEqual(timings[stage], 0.0)

    def test_flat_image_is_rejected_before_processing(self) -> None:
        from PIL import Image

        outcome = process_candidate(Image.new("RGB", (512, 512), (128, 128, 128)), self.settings)
        self.assertIsNotNone(outcome.rejection)
        self.assertEqual(outcome.rejection.reason, "blurry")

    def test_near_duplicate_is_rejected_against_index(self) -> None:
        from portrait_factory.imaging.dedupe import DuplicateIndex

        first = process_candidate(portrait_fixture(), self.settings)
        assert first.result is not None
        index = DuplicateIndex(max_phash_distance=8, max_face_similarity=0.965)
        index.add("portrait_000001", first.result.phash, first.result.face_descriptor)
        second = process_candidate(portrait_fixture(), self.settings, index=index)
        self.assertIsNotNone(second.rejection)
        self.assertEqual(second.rejection.reason, "duplicate")
        self.assertIsNotNone(second.duplicate)


class DuplicateSignalTests(FactoryTestCase):
    def test_descriptor_box_scales_the_head_onto_the_published_portrait(self) -> None:
        head = HeadBox(x=200, y=80, width=160, height=200)
        self.assertEqual(descriptor_box(head, 512, 192), (75, 30, 60, 75))

    def test_descriptor_describes_the_head_not_the_whole_frame(self) -> None:
        outcome = process_candidate(portrait_fixture(), self.settings)
        assert outcome.result is not None
        result = outcome.result
        whole_frame = face_descriptor(result.portrait_image, (0, 0, result.width, result.height))
        self.assertNotEqual(result.face_descriptor, whole_frame)

    def test_structural_similarity_alone_does_not_make_a_duplicate(self) -> None:
        # Six differing bits was a duplicate under the retired 8-bit gate; these
        # descriptors belong to different faces, so the candidate is not a repeat.
        index = DuplicateIndex(
            max_phash_distance=self.settings.quality.max_phash_distance,
            max_face_similarity=self.settings.quality.max_face_similarity,
        )
        index.add("portrait_000001", "00" * 8, bytes([1] * 256).hex())
        self.assertIsNone(index.find("00" * 7 + "3f", bytes([255] * 256).hex()))

    def test_an_exact_copy_is_still_rejected(self) -> None:
        index = DuplicateIndex(
            max_phash_distance=self.settings.quality.max_phash_distance,
            max_face_similarity=self.settings.quality.max_face_similarity,
        )
        index.add("portrait_000001", "00" * 8, bytes([1] * 256).hex())
        hit = index.find("00" * 8, bytes([255] * 256).hex())
        self.assertIsNotNone(hit)
        self.assertEqual(hit.kind, "phash")
        self.assertEqual(hit.distance, 0)


class ReindexTests(FactoryTestCase):
    def _produce(self, limit: int = 4) -> None:
        Planner(self.database, self.repository, self.taxonomy, self.settings).plan()
        ProductionRunner(
            database=self.database,
            repository=self.repository,
            taxonomy=self.taxonomy,
            settings=self.settings,
            backend=FakeBackend(),
        ).run(limit=limit)

    def test_reindex_rebuilds_descriptors_and_keeps_hashes(self) -> None:
        self._produce()
        with self.database.open() as connection:
            rows = self.repository.all_published(connection)
            self.assertTrue(rows)
            before = {str(row["portrait_id"]): str(row["phash"]) for row in rows}
            connection.execute("UPDATE portraits SET face_descriptor = 'stale'")

        result = reindex_library(self.database, self.repository, self.settings)

        self.assertEqual(result.rebuilt, len(before))
        self.assertEqual(result.changed, len(before))
        self.assertEqual(result.skipped, [])
        with self.database.open() as connection:
            after = {
                str(row["portrait_id"]): (str(row["face_descriptor"]), str(row["phash"]))
                for row in self.repository.all_published(connection)
            }
        for portrait_id, phash in before.items():
            descriptor, after_hash = after[portrait_id]
            self.assertNotEqual(descriptor, "stale")
            self.assertEqual(len(descriptor), 512)
            self.assertEqual(after_hash, phash)

    def test_reindex_reports_missing_assets(self) -> None:
        self._produce()
        with self.database.open() as connection:
            rows = self.repository.all_published(connection)
            self.assertGreater(len(rows), 0)
            missing_id = str(rows[0]["portrait_id"])
            total = len(rows)
        (self.settings.library_dir / str(rows[0]["portrait_path"])).unlink()

        result = reindex_library(self.database, self.repository, self.settings)

        self.assertEqual(result.rebuilt, total - 1)
        self.assertEqual(result.skipped, [(missing_id, "portrait file missing")])


class RunnerTests(FactoryTestCase):
    def _runner(self) -> ProductionRunner:
        return ProductionRunner(
            database=self.database,
            repository=self.repository,
            taxonomy=self.taxonomy,
            settings=self.settings,
            backend=FakeBackend(),
        )

    def test_production_publishes_assets_and_records_metadata(self) -> None:
        Planner(self.database, self.repository, self.taxonomy, self.settings).plan()
        stats = self._runner().run(limit=6)
        self.assertGreater(stats.accepted, 0)
        snapshot = stats.snapshot()
        for stage in ("matte", "detect", "dedupe", "encode", "publish"):
            self.assertIn(stage, snapshot["stage_seconds"])
        with self.database.open() as connection:
            rows = self.repository.all_published(connection)
        self.assertEqual(len(rows), stats.accepted)
        for row in rows:
            portrait = self.settings.library_dir / str(row["portrait_path"])
            mask = self.settings.library_dir / str(row["mask_path"])
            self.assertTrue(portrait.is_file())
            self.assertTrue(mask.is_file())
            self.assertTrue(str(row["portrait_id"]).startswith("portrait_"))
            self.assertGreater(int(row["seed"]), 0)
            self.assertEqual(str(row["model_id"]), self.settings.backend.model_id)
            self.assertEqual(str(row["validation_status"]), "accepted")

    def test_raw_images_are_not_retained(self) -> None:
        Planner(self.database, self.repository, self.taxonomy, self.settings).plan()
        self._runner().run(limit=6)
        leftover = list(self.settings.raw_dir.glob("candidate_*.png"))
        self.assertEqual(leftover, [])

    def test_a_large_limit_still_claims_one_generation_batch_at_a_time(self) -> None:
        # Passing --limit straight through claimed the whole run as one batch,
        # which rendered sequentially while holding every image in memory.
        class RecordingBackend(FakeBackend):
            def __init__(self) -> None:
                self.batch_sizes: list[int] = []

            def generate_batch(self, requests):
                self.batch_sizes.append(len(requests))
                return super().generate_batch(requests)

        settings = replace(
            self.settings,
            runner=replace(self.settings.runner, generation_batch=3),
        )
        Planner(self.database, self.repository, self.taxonomy, settings).plan()
        backend = RecordingBackend()
        ProductionRunner(
            database=self.database,
            repository=self.repository,
            taxonomy=self.taxonomy,
            settings=settings,
            backend=backend,
        ).run(limit=12)

        self.assertTrue(backend.batch_sizes)
        self.assertLessEqual(max(backend.batch_sizes), 3)

    def test_parallel_backends_generate_the_same_run(self) -> None:
        Planner(self.database, self.repository, self.taxonomy, self.settings).plan()
        stats = ProductionRunner(
            database=self.database,
            repository=self.repository,
            taxonomy=self.taxonomy,
            settings=self.settings,
            backends=[FakeBackend(), FakeBackend()],
        ).run(limit=6)

        self.assertEqual(stats.generated, 6)
        self.assertEqual(stats.accepted + stats.rejected, 6)
        with self.database.open() as connection:
            rows = self.repository.all_published(connection)
        self.assertEqual(len(rows), stats.accepted)
        self.assertEqual(len({str(row["portrait_id"]) for row in rows}), len(rows))

    def test_rejections_record_a_reason(self) -> None:
        Planner(self.database, self.repository, self.taxonomy, self.settings).plan()
        stats = self._runner().run(limit=8)
        with self.database.open() as connection:
            reasons = self.repository.rejection_reasons(connection)
        self.assertEqual(sum(reasons.values()), stats.rejected)
        for reason in reasons:
            self.assertTrue(reason)

    def test_interrupted_run_resumes_without_reissuing_ids(self) -> None:
        Planner(self.database, self.repository, self.taxonomy, self.settings).plan()
        first = self._runner().run(limit=6)
        with self.database.open() as connection:
            ids_before = [str(row["portrait_id"]) for row in self.repository.all_published(connection)]
            # Simulate a crash mid-processing: rows left in `processing`.
            connection.execute(
                "UPDATE candidates SET status = 'processing' WHERE id IN "
                "(SELECT id FROM candidates WHERE status = 'pending' ORDER BY id LIMIT 2)"
            )

        second = self._runner().run(limit=6)
        with self.database.open() as connection:
            ids_after = [str(row["portrait_id"]) for row in self.repository.all_published(connection)]

        # The behaviour under test is identity stability across a resume, not the
        # acceptance rate: the procedural backend yields near-identical faces, so
        # the duplicate check legitimately rejects most repeats. Earlier runs
        # never re-key or renumber published portraits, and never duplicate an id.
        self.assertEqual(ids_after[: len(ids_before)], ids_before)
        self.assertEqual(len(set(ids_after)), len(ids_after))
        self.assertEqual(second.accepted + second.rejected, 6)
        self.assertGreater(first.accepted + second.accepted, 0)

    def test_references_are_capped(self) -> None:
        settings = replace(
            self.settings, production=replace(self.settings.production, reference_retention=2)
        )
        runner = ProductionRunner(
            database=self.database,
            repository=self.repository,
            taxonomy=self.taxonomy,
            settings=settings,
            backend=FakeBackend(),
        )
        Planner(self.database, self.repository, self.taxonomy, settings).plan()
        runner.run(limit=6)
        with self.database.open() as connection:
            self.assertLessEqual(self.repository.reference_count(connection), 2)


class ValidationAndManifestTests(FactoryTestCase):
    def _produce(self, limit: int = 6) -> None:
        Planner(self.database, self.repository, self.taxonomy, self.settings).plan()
        ProductionRunner(
            database=self.database,
            repository=self.repository,
            taxonomy=self.taxonomy,
            settings=self.settings,
            backend=FakeBackend(),
        ).run(limit=limit)

    def test_validation_passes_for_freshly_published_assets(self) -> None:
        self._produce()
        report = validate_library(self.database, self.repository, self.settings)
        self.assertTrue(report["ok"], report["problems"])
        self.assertGreater(report["portraits"], 0)

    def test_validation_detects_missing_asset(self) -> None:
        self._produce()
        with self.database.open() as connection:
            row = self.repository.all_published(connection)[0]
        (self.settings.library_dir / str(row["mask_path"])).unlink()
        report = validate_library(self.database, self.repository, self.settings)
        self.assertFalse(report["ok"])
        self.assertEqual(report["problems"][0]["problem"], "missing_mask_file")

    def test_manifest_lists_every_published_asset(self) -> None:
        self._produce()
        manifest = build_manifest(self.database, self.repository, self.settings)
        with self.database.open() as connection:
            count = self.repository.accepted_count(connection)
        self.assertEqual(manifest["count"], count)
        self.assertEqual(manifest["namespace"], self.settings.versions.library_namespace)
        self.assertEqual(manifest["schemaVersion"], self.settings.versions.manifest)
        for entry in manifest["portraits"]:
            self.assertEqual(set(entry), {"id", "portrait", "mask", "width", "height", "bytes", "maskBytes", "appearance"})
            self.assertEqual(set(entry["appearance"]), set(self.taxonomy.keys))
            self.assertNotIn("seed", entry)
            self.assertNotIn("model", entry)

    def test_manifest_is_compact_json(self) -> None:
        from portrait_factory.reports.manifest import export_manifest

        self._produce()
        output = self.settings.build_dir / "portraits-manifest.json"
        export_manifest(self.database, self.repository, self.settings, output)
        raw = output.read_text(encoding="utf-8")
        self.assertNotIn("\n", raw)
        self.assertEqual(json.loads(raw)["namespace"], self.settings.versions.library_namespace)


class PublishTests(FactoryTestCase):
    def _produce(self, limit: int = 4) -> None:
        Planner(self.database, self.repository, self.taxonomy, self.settings).plan()
        ProductionRunner(
            database=self.database,
            repository=self.repository,
            taxonomy=self.taxonomy,
            settings=self.settings,
            backend=FakeBackend(),
        ).run(limit=limit)

    def test_publish_mirrors_assets_and_manifest_where_the_game_reads_them(self) -> None:
        self._produce()
        destination = self.temp_dir / "served" / self.settings.versions.library_version

        result = publish_library(
            self.database, self.repository, self.settings, destination
        )

        with self.database.open() as connection:
            rows = self.repository.all_published(connection)
        self.assertEqual(result.entries, len(rows))
        for row in rows:
            for key in ("portrait_path", "mask_path"):
                self.assertTrue((destination / str(row[key])).is_file(), str(row[key]))

        manifest = json.loads((destination / "portraits-manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["count"], len(rows))
        # Entries resolve relative to the manifest, which sits beside the folders.
        for entry in manifest["portraits"]:
            self.assertTrue((destination / entry["portrait"]).is_file())

    def test_republishing_writes_only_new_files(self) -> None:
        self._produce()
        destination = self.temp_dir / "served"
        first = publish_library(self.database, self.repository, self.settings, destination)
        second = publish_library(self.database, self.repository, self.settings, destination)
        self.assertGreater(first.copied, 0)
        self.assertEqual(second.copied, 0)
        self.assertEqual(second.unchanged, first.copied)


class CleanupTests(FactoryTestCase):
    def test_cleanup_removes_raw_and_orphans_only(self) -> None:
        Planner(self.database, self.repository, self.taxonomy, self.settings).plan()
        ProductionRunner(
            database=self.database,
            repository=self.repository,
            taxonomy=self.taxonomy,
            settings=self.settings,
            backend=FakeBackend(),
        ).run(limit=4)

        stray = self.settings.raw_dir / "candidate_deadbeef.png"
        stray.write_bytes(b"stale")
        orphan = self.settings.portraits_dir / "0000" / "portrait_999999.webp"
        orphan.parent.mkdir(parents=True, exist_ok=True)
        orphan.write_bytes(b"orphan")
        outside = self.settings.build_dir.parent / "outside.webp"
        outside.write_bytes(b"keep me")

        result = cleanup(self.database, self.repository, self.settings)
        self.assertGreaterEqual(result.raw_deleted, 1)
        self.assertFalse(stray.exists())
        self.assertFalse(orphan.exists())
        self.assertTrue(outside.is_file())
        with self.database.open() as connection:
            published = self.repository.all_published(connection)
        for row in published:
            self.assertTrue((self.settings.library_dir / str(row["portrait_path"])).is_file())
        outside.unlink()
