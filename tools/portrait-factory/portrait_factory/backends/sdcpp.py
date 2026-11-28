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
        """Render several prompts in one process.

        Reusing the process avoids reloading the 6.6 GB checkpoint and the LoRA
        for every image; measured cost is ~6.9 s for one image but ~1.6 s/image
        over a batch. Requests are grouped by identical prompt so the CLI can use
        its native `-b` batch flag.
        """
        if not requests:
            return []

        groups: dict[tuple[str, str, int], list[GenerationRequest]] = {}
        for request in requests:
            key = (request.prompt, request.negative_prompt, request.width)
            groups.setdefault(key, []).append(request)

        results: dict[int, Image.Image] = {}
        for (prompt, negative, width), members in groups.items():
            with tempfile.TemporaryDirectory(prefix="portrait-gen-") as workdir:
                template = str(Path(workdir) / "portrait_%d.png")
                command = [
                    self.binary,
                    "-m",
                    self.model_path,
                    "-p",
                    prompt,
                    "-n",
                    negative,
                    "--steps",
                    str(self.steps),
                    "--cfg-scale",
                    str(self.cfg_scale),
                    "--sampling-method",
                    self.sampler,
                    "--seed",
                    str(members[0].seed),
                    "-W",
                    str(width),
                    "-H",
                    str(members[0].height),
                    "-b",
                    str(len(members)),
                    "-o",
                    template,
                    *self.extra_args,
                ]
                result = subprocess.run(command, capture_output=True, text=True, check=False)
                if result.returncode != 0:
                    tail = (result.stderr or result.stdout or "").strip().splitlines()[-6:]
                    raise GenerationError(
                        f"stable-diffusion.cpp failed (exit {result.returncode}): {' | '.join(tail)}"
                    )
                for index, member in enumerate(members):
                    path = Path(workdir) / f"portrait_{index}.png"
                    if not path.is_file():
                        raise GenerationError(f"expected output missing: {path.name}")
                    with Image.open(path) as image:
                        results[id(member)] = image.convert("RGB").copy()
        return [results[id(request)] for request in requests]

    def close(self) -> None:
        return None
