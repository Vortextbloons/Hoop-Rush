"""Generation backends.
A backend turns (prompt, seed, resolution) into one RGB image. Everything about
which model or runtime produced the image stays behind this interface so the
pipeline, planner, and records never depend on a specific tool.

`fake` is a deterministic procedural backend used for development, tests, and
plumbing validation without a GPU. `sdcpp` shells out to a local
stable-diffusion.cpp binary and is selected only after A2 benchmarking.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from PIL import Image


class GenerationError(RuntimeError):
    """Raised when a backend cannot produce an image."""


@dataclass(frozen=True)
class GenerationRequest:
    prompt: str
    negative_prompt: str
    seed: int
    width: int
    height: int


class Backend(Protocol):
    name: str
    model_id: str

    def generate(self, request: GenerationRequest) -> Image.Image: ...

    def generate_batch(self, requests: list[GenerationRequest]) -> list[Image.Image]: ...

    def close(self) -> None: ...


def create_backend(settings, endpoint: str | None = None) -> Backend:
    """Construct the configured backend, importing heavy deps only when used."""
    name = settings.backend.backend
    if name == "fake":
        from .fake import FakeBackend

        return FakeBackend(model_id=settings.backend.model_id)
    if name == "sdcpp":
        from .presets import preset as load_preset
        from .sdcpp import SdcppBackend

        steps = None
        cfg_scale = None
        if settings.backend.preset:
            chosen = load_preset(settings.backend.preset)
            steps = chosen.steps
            cfg_scale = chosen.cfg_scale
        return SdcppBackend(
            binary=settings.backend.sdcpp_binary,
            model=settings.backend.sdcpp_model,
            model_id=settings.backend.model_id
            if settings.backend.model_id != "synthetic-v1"
            else (settings.backend.preset or Path(settings.backend.sdcpp_model).stem),
            extra_args=settings.backend.sdcpp_extra_args,
            steps=steps,
            cfg_scale=cfg_scale,
        )
    if name == "sdcpp-server":
        from .presets import preset as load_preset
        from .sdcpp_server import SdcppServerBackend

        steps = 4
        cfg_scale = 1.0
        model_id = settings.backend.model_id
        if settings.backend.preset:
            chosen = load_preset(settings.backend.preset)
            steps = chosen.steps
            cfg_scale = chosen.cfg_scale
            if model_id == "synthetic-v1":
                model_id = chosen.id
        return SdcppServerBackend(
            endpoint=endpoint or settings.backend.server_endpoint,
            model_id=model_id,
            steps=steps,
            cfg_scale=cfg_scale,
            timeout=settings.backend.server_timeout,
        )
    raise GenerationError(f"unknown backend: {name!r}")


def create_backends(settings) -> list[Backend]:
    """Backends for a production run, honouring `runner.generation_workers`.

    Only the server backend parallelises: each worker is its own sd-server
    instance on a consecutive port, because one instance renders requests
    sequentially. Every other backend is stateless per call but has a single
    process/endpoint behind it, so it stays a single worker.
    """
    if settings.backend.backend == "sdcpp-server":
        from .sdcpp_server import server_endpoints

        count = max(1, settings.runner.generation_workers)
        return [
            create_backend(settings, endpoint=endpoint)
            for endpoint in server_endpoints(settings.backend.server_endpoint, count)
        ]
    return [create_backend(settings)]
