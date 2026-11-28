"""stable-diffusion.cpp CLI backend.

Selected only after A0/A2 measurement shows it meets the throughput and quality
target on the target hardware. It requires no Python ML stack: it shells out to
a local binary with a GGUF/safetensors model and reads the produced PNG.

The binary path and model path come from `config/factory.toml`; nothing here
downloads models or contacts a service.
"""

from __future__ import annotations

import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

from . import GenerationError, GenerationRequest

DEFAULT_STEPS = 4
DEFAULT_CFG = 1.0
DEFAULT_SAMPLER = "euler"


def _resolve_binary(binary: str) -> str:
    if not binary:
        raise GenerationError("backend 'sdcpp' needs `backend.sdcpp_binary` in factory.toml")
    candidate = Path(binary)
    if candidate.is_file():
        return str(candidate)
    found = shutil.which(binary)
    if found is None:
        raise GenerationError(f"stable-diffusion.cpp binary not found: {binary}")
    return found


class SdcppBackend:
    name = "sdcpp"

    def __init__(
        self,
        *,
        binary: str,
        model: str,
        model_id: str,
        extra_args: tuple[str, ...] = (),
        steps: int | None = None,
        cfg_scale: float | None = None,
        sampler: str = DEFAULT_SAMPLER,
    ) -> None:
        self.binary = _resolve_binary(binary)
        if not model:
            raise GenerationError("backend 'sdcpp' needs `backend.sdcpp_model` in factory.toml")
        self.model_path = str(Path(model))
        if not Path(self.model_path).is_file():
            raise GenerationError(f"model file not found: {self.model_path}")
        self.model_id = model_id or Path(self.model_path).stem
        self.extra_args = tuple(extra_args)
        self.steps = DEFAULT_STEPS if steps is None else steps
        self.cfg_scale = DEFAULT_CFG if cfg_scale is None else cfg_scale
        self.sampler = sampler

    def generate(self, request: GenerationRequest) -> Image.Image:
        return self.generate_batch([request])[0]

    def generate_batch(self, requests: list[GenerationRequest]) -> list[Image.Image]:
        """Render each request in its own process.

        `-b/--batch-count` is NOT a seed list: it renders N images from one
        `--seed`, deriving the extras internally. Mapping those back to planned
        seeds produced corrupted output (subject fractions of 0.0-0.13 instead of
        0.4-0.6), so batch count is deliberately not used here. Each request must
        keep its own explicit seed to stay reproducible and distinct.

        The cost of one process per image is real (~6.9 s against ~1.7 s when
        batched), but correctness wins; use the `sd-server` HTTP backend when
        throughput matters and per-seed control is preserved.
        """
        return [self._render(request) for request in requests]

    def _render(self, request: GenerationRequest) -> Image.Image:
        with tempfile.TemporaryDirectory(prefix="portrait-gen-") as workdir:
            output = Path(workdir) / "portrait.png"
            command = [
                self.binary,
                "-m",
                self.model_path,
                "-p",
                request.prompt,
                "-n",
                request.negative_prompt,
                "--steps",
                str(self.steps),
                "--cfg-scale",
                str(self.cfg_scale),
                "--sampling-method",
                self.sampler,
                "--seed",
                str(request.seed),
                "-W",
                str(request.width),
                "-H",
                str(request.height),
                "-o",
                str(output),
                *self.extra_args,
            ]
            result = subprocess.run(command, capture_output=True, text=True, check=False)
            if result.returncode != 0 or not output.is_file():
                tail = (result.stderr or result.stdout or "").strip().splitlines()[-6:]
                raise GenerationError(
                    f"stable-diffusion.cpp failed (exit {result.returncode}): {' | '.join(tail)}"
                )
            with Image.open(output) as image:
                return image.convert("RGB").copy()

    def close(self) -> None:
        return None
