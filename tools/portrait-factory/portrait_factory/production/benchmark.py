"""A2 benchmarking: throughput, memory, and rejection mix for a backend.

Writes candidates into the normal plan so benchmark images that pass the
standard count as production, per the spec's cumulative milestone rule.
"""

from __future__ import annotations

import time
from dataclasses import dataclass

from ..appearance.prompt import build_prompt
from ..backends import Backend, GenerationRequest
from ..imaging.dedupe import DuplicateIndex
from ..settings import FactorySettings
from .pipeline import process_candidate


@dataclass(frozen=True)
class BenchmarkRow:
    width: int
    height: int
    images: int
    seconds: float
    accept_rate: float
    bytes_per_image: float

    @property
    def seconds_per_image(self) -> float:
        return self.seconds / self.images if self.images else 0.0

    def as_dict(self) -> dict[str, object]:
        return {
            "resolution": f"{self.width}x{self.height}",
            "images": self.images,
            "total_seconds": round(self.seconds, 2),
            "seconds_per_image": round(self.seconds_per_image, 3),
            "images_per_minute": round(60.0 / self.seconds_per_image, 2)
            if self.seconds_per_image
            else None,
            "accept_rate": round(self.accept_rate, 3),
            "published_kilobytes": round(self.bytes_per_image / 1024, 2),
        }


def run_benchmark(
    *,
    backend: Backend,
    taxonomy,
    settings: FactorySettings,
    appearances: list[dict[str, str]],
    images: int,
    resolutions: list[int],
) -> list[BenchmarkRow]:
    rows: list[BenchmarkRow] = []
    index = DuplicateIndex(
        max_phash_distance=settings.quality.max_phash_distance,
        max_face_similarity=settings.quality.max_face_similarity,
    )
    settings.ensure_directories()
    for resolution in resolutions:
        started = time.perf_counter()
        accepted = 0
        encoded_bytes = 0
        for position in range(images):
            appearance = appearances[position % len(appearances)]
            prompt = build_prompt(taxonomy, appearance)
            seed = 1_000_000 + position + resolution
            image = backend.generate(
                GenerationRequest(
                    prompt=prompt.positive,
                    negative_prompt=prompt.negative,
                    seed=seed,
                    width=resolution,
                    height=resolution,
                )
            )
            outcome = process_candidate(image, settings, index=index)
            if outcome.result is not None:
                accepted += 1
                encoded_bytes += len(outcome.result.portrait_bytes) + len(
                    outcome.result.mask_bytes
                )
        elapsed = time.perf_counter() - started
        rows.append(
            BenchmarkRow(
                width=resolution,
                height=resolution,
                images=images,
                seconds=elapsed,
                accept_rate=accepted / images if images else 0.0,
                bytes_per_image=encoded_bytes / accepted if accepted else 0.0,
            )
        )
    return rows
