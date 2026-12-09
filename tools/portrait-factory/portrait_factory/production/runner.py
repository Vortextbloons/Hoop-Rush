"""Bounded, concurrent production runner.

GPU generation and CPU processing overlap through a fixed-size in-memory
queue. Raw images stay in RAM between generation and processing and are
dropped as soon as the candidate is accepted or rejected; the queue bound is
what keeps that memory bounded.

Pause/resume is durable: pausing stops claiming new work and returns in-flight
candidates to `pending`, so an interrupted run restarts from the same plan.
"""

from __future__ import annotations

import io
import json
import queue
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image

from ..appearance.prompt import build_prompt
from ..backends import Backend, GenerationError, GenerationRequest
from ..settings import FactorySettings
from . import assets
from .pipeline import DuplicatePortrait, ProcessedPortrait, process_candidate
from .repository import PlannedCandidate, ProductionRepository


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@dataclass
class RunnerStats:
    started_at: str = field(default_factory=_now)
    generated: int = 0
    accepted: int = 0
    rejected: int = 0
    generation_seconds: float = 0.0
    processing_seconds: float = 0.0
    stage_seconds: dict[str, float] = field(default_factory=dict)
    rejections: dict[str, int] = field(default_factory=dict)

    def record_rejection(self, reason: str) -> None:
        self.rejections[reason] = self.rejections.get(reason, 0) + 1

    def snapshot(self) -> dict[str, object]:
        generated = max(1, self.generated)
        return {
            "started_at": self.started_at,
            "generated": self.generated,
            "accepted": self.accepted,
            "rejected": self.rejected,
            "generation_seconds": round(self.generation_seconds, 2),
            "processing_seconds": round(self.processing_seconds, 2),
            # Summed across processing workers (worker-seconds, not wall time):
            # divide by the processing worker count to compare against generation.
            "stage_seconds": {
                name: round(seconds, 2) for name, seconds in sorted(self.stage_seconds.items())
            },
            "seconds_per_image": round(self.generation_seconds / generated, 3),
            "rejections": dict(self.rejections),
        }


class ProductionRunner:
    def __init__(
        self,
        *,
        database,
        repository: ProductionRepository,
        taxonomy,
        settings: FactorySettings,
        backend: Backend | None = None,
        backends: list[Backend] | None = None,
        matte=None,
    ) -> None:
        self.database = database
        self.repository = repository
        self.taxonomy = taxonomy
        self.settings = settings
        resolved = list(backends) if backends else ([backend] if backend is not None else [])
        if not resolved:
            raise ValueError("ProductionRunner needs at least one backend")
        self.backends = resolved
        self.backend = resolved[0]
        self.matte = matte
        self.stats = RunnerStats()

        self._stop = threading.Event()
        self._paused = threading.Event()
        self._queue: queue.Queue = queue.Queue(maxsize=max(1, settings.runner.queue_limit))
        self._lock = threading.Lock()
        # Publishing reserve-read-write must be atomic: portrait ids are
        # monotonic and contiguous, so two workers must never see the same
        # "next" id or write the same files.
        self._publish_lock = threading.Lock()
        self._error: Exception | None = None
        self._index = None

    # ---- control --------------------------------------------------------

    def stop(self) -> None:
        self._stop.set()

    def pause(self) -> None:
        self._paused.set()

    def resume(self) -> None:
        self._paused.clear()

    @property
    def error(self) -> Exception | None:
        with self._lock:
            return self._error

    # ---- lifecycle ------------------------------------------------------

    def run(self, *, limit: int | None = None) -> RunnerStats:
        """Consume planned candidates until `limit` are finished or work runs out."""
        from ..imaging.dedupe import DuplicateIndex

        self._index = DuplicateIndex(
            max_phash_distance=self.settings.quality.max_phash_distance,
            max_face_similarity=self.settings.quality.max_face_similarity,
        )
        self.settings.ensure_directories()
        with self.database.open() as connection:
            self._index.replace_all(self.repository.hashes(connection))
            # Requeue anything a previous crash or interruption left mid-flight.
            connection.execute(
                "UPDATE candidates SET status = 'pending' WHERE status = 'processing'"
            )

        processing_threads = [
            threading.Thread(target=self._worker, name=f"process-{i}", daemon=True)
            for i in range(max(1, self.settings.runner.processing_workers))
        ]
        for thread in processing_threads:
            thread.start()

        # A server backend needs its weights loaded before real requests; a cold
        # first call fails and would waste a candidate.
        for backend in self.backends:
            warmup = getattr(backend, "warmup", None)
            if callable(warmup):
                try:
                    warmup()
                except GenerationError:
                    # Not fatal: the first real request will surface the error.
                    pass

        finished = 0
        try:
            while not self._stop.is_set():
                if limit is not None and finished >= limit:
                    break
                if self.error is not None:
                    break
                if self._paused.is_set():
                    time.sleep(0.05)
                    continue

                # Claim no more than one generation batch at a time. Passing the
                # remaining --limit straight through claimed the whole run as a
                # single batch, which the backend then rendered sequentially while
                # holding every image in RAM, so nothing was written for minutes.
                remaining = None if limit is None else max(0, limit - finished)
                claim = self._batch_size() if remaining is None else min(self._batch_size(), remaining)
                jobs = self._claim_batch(claim)
                if not jobs:
                    break

                requests = []
                for candidate, appearance in jobs:
                    prompt = build_prompt(self.taxonomy, appearance)
                    requests.append(
                        GenerationRequest(
                            prompt=prompt.positive,
                            negative_prompt=prompt.negative,
                            seed=candidate.seed,
                            width=self.settings.image.working_resolution,
                            height=self.settings.image.working_resolution,
                        )
                    )

                started = time.perf_counter()
                try:
                    images = self._generate(requests)
                except GenerationError as error:
                    with self._lock:
                        self._error = error
                    for candidate, _appearance in jobs:
                        self._release_to_pending(candidate.candidate_id)
                    break
                with self._lock:
                    self.stats.generation_seconds += time.perf_counter() - started
                    self.stats.generated += len(images)

                for (candidate, appearance), image in zip(jobs, images):
                    self._queue.put((candidate.candidate_id, appearance, image))
                    finished += 1
        finally:
            self._queue.join()
            for _ in processing_threads:
                self._queue.put(None)
            for thread in processing_threads:
                thread.join(timeout=60)
            for backend in self.backends:
                backend.close()

        return self.stats

    def _batch_size(self) -> int:
        return max(1, self.settings.runner.generation_batch)

    def _generate(self, requests: list[GenerationRequest]) -> list[Image.Image]:
        """Render one claimed batch, spreading it across parallel backends.

        With a single backend this is exactly the old sequential path. With
        several (one per sd-server instance), requests are dealt round-robin
        so concurrent requests land on different instances; each instance
        still renders its sub-batch sequentially with explicit seeds.
        """
        if len(self.backends) == 1 or len(requests) <= 1:
            return self.backends[0].generate_batch(requests)

        indexed: list[list[tuple[int, GenerationRequest]]] = [
            [] for _ in self.backends
        ]
        for position, request in enumerate(requests):
            indexed[position % len(self.backends)].append((position, request))

        results: list[Image.Image] = [None] * len(requests)  # type: ignore[list-item]
        with ThreadPoolExecutor(max_workers=len(self.backends)) as executor:
            futures = {
                executor.submit(
                    backend.generate_batch, [request for _, request in group]
                ): group
                for backend, group in zip(self.backends, indexed)
                if group
            }
            for future in as_completed(futures):
                group = futures[future]
                images = future.result()
                if len(images) != len(group):
                    raise GenerationError(
                        f"backend returned {len(images)} images for {len(group)} requests"
                    )
                for (position, _request), image in zip(group, images):
                    results[position] = image
        return results

    def _record_stage(self, name: str, seconds: float) -> None:
        with self._lock:
            self.stats.stage_seconds[name] = self.stats.stage_seconds.get(name, 0.0) + seconds

    def _claim_batch(self, count: int) -> list[tuple[object, dict[str, str]]]:
        """Claim pending candidates from several configurations.

        A prompt spans one configuration's seeds, so claiming a whole
        configuration looks like the natural batch. But with 8 seeds per
        configuration that means a short run produces eight faces of the same
        person, which is exactly what a preview must not do. Candidates are taken
        one per configuration in id order, so a batch of N covers N different
        appearances. The checkpoint is resident either way, so the grouping
        bought nothing once the server backend became the default.
        """
        limit = max(1, count)
        with self.database.open() as connection:
            rows = connection.execute(
                """
                SELECT c.config_id, MIN(c.id) AS first_id
                FROM candidates c
                WHERE c.status = 'pending'
                GROUP BY c.config_id
                ORDER BY first_id
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
            if not rows:
                return []

            claimed_ids: list[int] = []
            for row in rows:
                for candidate in self.repository.claim_pending_for_config(
                    connection, int(row["config_id"]), 1
                ):
                    claimed_ids.append(candidate.candidate_id)

            if not claimed_ids:
                return []
            placeholders = ",".join("?" for _ in claimed_ids)
            detail = connection.execute(
                f"""
                SELECT c.id, c.config_id, c.seed, c.batch_position, a.values_json
                FROM candidates c
                JOIN appearance_configs a ON a.id = c.config_id
                WHERE c.id IN ({placeholders})
                ORDER BY c.id
                """,
                claimed_ids,
            ).fetchall()

        return [
            (
                PlannedCandidate(
                    candidate_id=int(row["id"]),
                    config_id=int(row["config_id"]),
                    seed=int(row["seed"]),
                    batch_position=int(row["batch_position"]),
                ),
                json.loads(str(row["values_json"])),
            )
            for row in detail
        ]
        if config_row is None:  # pragma: no cover - foreign key guarantees the row
            return []
        appearance = json.loads(str(config_row["values_json"]))
        return [(candidate, appearance) for candidate in claimed]

    def _claim_next(self):
        jobs = self._claim_batch(1)
        return jobs[0] if jobs else None

    def _release_to_pending(self, candidate_id: int) -> None:
        with self.database.open() as connection:
            self.repository.mark_pending(connection, candidate_id)

    def _worker(self) -> None:
        while True:
            item = self._queue.get()
            try:
                if item is None:
                    return
                candidate_id, appearance, image = item
                self._process(candidate_id, appearance, image)
            finally:
                self._queue.task_done()

    def _process(self, candidate_id: int, appearance: dict[str, str], image: Image.Image) -> None:
        outcome = None
        timings: dict[str, float] = {}
        started = time.perf_counter()
        try:
            outcome = process_candidate(
                image, self.settings, index=self._index, matte=self.matte, timings=timings
            )
        except Exception as error:  # noqa: BLE001 - one bad image must not kill the run
            self._reject(candidate_id, "processing_error", str(error))
            return
        finally:
            with self._lock:
                self.stats.processing_seconds += time.perf_counter() - started
                for name, seconds in timings.items():
                    self.stats.stage_seconds[name] = (
                        self.stats.stage_seconds.get(name, 0.0) + seconds
                    )

        if outcome.rejection is not None or outcome.result is None:
            reason = outcome.rejection.reason if outcome.rejection is not None else "unknown"
            detail = outcome.rejection.detail if outcome.rejection is not None else None
            self._reject(candidate_id, reason or "unknown", detail)
            return

        publish_started = time.perf_counter()
        try:
            self._publish(candidate_id, appearance, outcome.result)
        except DuplicatePortrait as error:
            self._reject(candidate_id, "duplicate", str(error))
        except Exception as error:  # noqa: BLE001 - keep the run alive, record honestly
            self._reject(candidate_id, "publish_error", str(error))
        finally:
            self._record_stage("publish", time.perf_counter() - publish_started)

    def _reject(self, candidate_id: int, reason: str, detail: str | None) -> None:
        with self.database.open() as connection:
            self.repository.record_rejection(
                connection, candidate_id=candidate_id, reason=reason, detail=detail
            )
        with self._lock:
            self.stats.rejected += 1
            self.stats.record_rejection(reason)

    def _publish(self, candidate_id: int, appearance: dict[str, str], result: ProcessedPortrait) -> None:
        with self._publish_lock:
            # Duplicate detection happens inside the publish lock as well as in
            # processing: two workers finishing similar faces concurrently would
            # otherwise both pass a pre-check against a stale index.
            if self._index is not None:
                hit = self._index.find(result.phash, result.face_descriptor)
                if hit is not None:
                    raise DuplicatePortrait(hit)

            # Reserve the identity before touching the filesystem so two workers
            # can never claim the same portrait id.
            with self.database.open() as connection:
                portrait_id = self.repository.next_portrait_id(connection)

            portrait_file = assets.portrait_path(self.settings, portrait_id)
            mask_file = assets.mask_path(self.settings, portrait_id)
            portrait_file.parent.mkdir(parents=True, exist_ok=True)
            mask_file.parent.mkdir(parents=True, exist_ok=True)
            portrait_file.write_bytes(result.portrait_bytes)
            mask_file.write_bytes(result.mask_bytes)

            reference_file: Path | None = None
            try:
                with self.database.open() as connection:
                    keep_reference = (
                        self.repository.reference_count(connection)
                        < self.settings.production.reference_retention
                    )
                if keep_reference:
                    reference_file = assets.reference_path(self.settings, portrait_id)
                    reference_file.parent.mkdir(parents=True, exist_ok=True)
                    # Encode in memory: PIL keeps the file handle open otherwise,
                    # and Windows refuses to delete an open file.
                    buffer = io.BytesIO()
                    result.reference_image.save(buffer, format="WEBP", quality=88, method=4)
                    reference_file.write_bytes(buffer.getvalue())

                with self.database.open() as connection:
                    self.repository.record_acceptance(
                        connection,
                        taxonomy=self.taxonomy,
                        candidate_id=candidate_id,
                        appearance=appearance,
                        model_id=self.settings.backend.model_id,
                        prompt_version=self.settings.versions.prompt_template,
                        workflow_version=self.settings.versions.workflow,
                        processing_version=self.settings.versions.processing,
                        portrait_path=assets.published_relative(portrait_file, self.settings),
                        mask_path=assets.published_relative(mask_file, self.settings),
                        width=result.width,
                        height=result.height,
                        portrait_bytes=len(result.portrait_bytes),
                        mask_bytes=len(result.mask_bytes),
                        phash=result.phash,
                        face_descriptor=result.face_descriptor,
                        reference_path=(
                            assets.build_relative(reference_file, self.settings)
                            if reference_file is not None
                            else None
                        ),
                    )
            except Exception:
                portrait_file.unlink(missing_ok=True)
                mask_file.unlink(missing_ok=True)
                if reference_file is not None:
                    reference_file.unlink(missing_ok=True)
                raise

            if self._index is not None:
                self._index.add(portrait_id, result.phash, result.face_descriptor)
        with self._lock:
            self.stats.accepted += 1

