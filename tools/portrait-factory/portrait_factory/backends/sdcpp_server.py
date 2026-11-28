"""stable-diffusion.cpp server backend.

Talks to a running `sd-server` over its A1111-compatible `/sdapi/v1/txt2img`
endpoint. This is the fastest correct path: the CLI backend must launch a
process per image, which reloads the 6.6 GB checkpoint every time (~5.3 s/image),
whereas the server keeps weights resident and answers in ~1.2 s/image while
still honouring an explicit seed per request.

The server is a separate local process. Start it once, for example:

    sd-server.exe -m sd_xl_base_1.0.safetensors \
        --lora-model-dir models --listen-port 1234 --model-dir models

Licensing and model selection are unchanged; this only changes how inference is
reached.
"""

from __future__ import annotations

import base64
import json
import urllib.error
import urllib.request
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path

from PIL import Image

from . import GenerationError, GenerationRequest

DEFAULT_ENDPOINT = "http://127.0.0.1:1234"
DEFAULT_TIMEOUT = 300.0


@dataclass(frozen=True)
class ServerHealth:
    reachable: bool
    detail: str


class SdcppServerBackend:
    name = "sdcpp-server"

    def __init__(
        self,
        *,
        endpoint: str = DEFAULT_ENDPOINT,
        model_id: str,
        steps: int,
        cfg_scale: float,
        timeout: float = DEFAULT_TIMEOUT,
    ) -> None:
        self.endpoint = endpoint.rstrip("/")
        self.model_id = model_id
        self.steps = steps
        self.cfg_scale = cfg_scale
        self.timeout = timeout

    # ---- transport ------------------------------------------------------

    def _post(self, path: str, payload: dict) -> dict:
        body = json.dumps(payload).encode("utf-8")
        request = urllib.request.Request(
            f"{self.endpoint}{path}",
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                return json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as error:
            detail = error.read().decode("utf-8", errors="replace")[:400]
            raise GenerationError(f"sd-server HTTP {error.code}: {detail}") from error
        except (urllib.error.URLError, TimeoutError, OSError) as error:
            raise GenerationError(
                f"sd-server unreachable at {self.endpoint}: {error}"
            ) from error

    def health(self) -> ServerHealth:
        """Report whether the server answers, without generating anything."""
        try:
            with urllib.request.urlopen(f"{self.endpoint}/v1/models", timeout=5) as response:
                payload = json.loads(response.read().decode("utf-8"))
        except Exception as error:  # noqa: BLE001 - diagnostics must not raise
            return ServerHealth(reachable=False, detail=str(error))
        models = [entry.get("id", "?") for entry in payload.get("data", [])]
        return ServerHealth(reachable=True, detail=f"models: {', '.join(models) or 'none'}")

    # ---- generation -----------------------------------------------------

    def warmup(self) -> None:
        """Force the model to load before the first real request.

        sd-server returns HTTP 500 ("prompt encoding failed") if it is asked to
        generate while still loading weights. The runner calls this once so a
        cold server cannot cost a candidate.
        """
        self._post(
            "/sdapi/v1/txt2img",
            {
                "prompt": "warmup",
                "negative_prompt": "",
                "steps": 1,
                "cfg_scale": 1.0,
                "width": 64,
                "height": 64,
                "seed": 1,
                "batch_size": 1,
                "n_iter": 1,
            },
        )

    def generate(self, request: GenerationRequest) -> Image.Image:
        payload = {
            "prompt": request.prompt,
            "negative_prompt": request.negative_prompt,
            "steps": self.steps,
            "cfg_scale": self.cfg_scale,
            "width": request.width,
            "height": request.height,
            "seed": request.seed,
            "batch_size": 1,
            "n_iter": 1,
        }
        response = self._post("/sdapi/v1/txt2img", payload)
        images = response.get("images") or []
        if not images:
            raise GenerationError("sd-server returned no images")
        try:
            raw = base64.b64decode(images[0])
        except (ValueError, TypeError) as error:
            raise GenerationError(f"sd-server returned undecodable image: {error}") from error
        with Image.open(BytesIO(raw)) as image:
            return image.convert("RGB").copy()

    def generate_batch(self, requests: list[GenerationRequest]) -> list[Image.Image]:
        """Sequential requests, one explicit seed each.

        The server keeps weights resident between calls, so this is already the
        fast path. Concurrency is deliberately avoided: a single GPU serialises
        the work anyway, and interleaving requests would make timing and seed
        reproducibility harder to reason about.
        """
        return [self.generate(request) for request in requests]

    def close(self) -> None:
        return None


def probe_server(endpoint: str = DEFAULT_ENDPOINT) -> ServerHealth:
    try:
        with urllib.request.urlopen(f"{endpoint.rstrip('/')}/v1/models", timeout=5) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except Exception as error:  # noqa: BLE001
        return ServerHealth(reachable=False, detail=str(error))
    models = [entry.get("id", "?") for entry in payload.get("data", [])]
    return ServerHealth(reachable=True, detail=f"models: {', '.join(models) or 'none'}")


def server_command_hint(binary: str, model: str, port: int = 1234) -> str:
    """The command a developer should run to start the server."""
    binary_path = Path(binary) if binary else Path("sd-server.exe")
    return (
        f"{binary_path.name} -m {Path(model).name} --lora-model-dir models "
        f"--listen-port {port} --model-dir models"
    )
