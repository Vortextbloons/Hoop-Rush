"""One-command preview: server, a few portraits, and a browsable gallery.

`preview` exists so inspecting output does not require remembering the order of
`produce`, `gallery`, and `sheet`, or starting the backend by hand. It:

1. ensures the configured backend is reachable (starting `sd-server` if the
   binary sits next to the configured CLI binary),
2. produces a small number of accepted portraits,
3. writes the gallery and contact sheet,
4. prints the paths to open.

It is deliberately non-destructive: it plans and publishes into the normal build
directory, so preview output counts toward the library exactly like production.
"""

from __future__ import annotations

import shutil
import socket
import subprocess
import time
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse

from ..backends.sdcpp_server import probe_server, server_endpoints
from ..settings import FactorySettings


@dataclass(frozen=True)
class ServerStatus:
    reachable: bool
    started: bool
    detail: str


def _endpoint_port(endpoint: str) -> int:
    parsed = urlparse(endpoint)
    return parsed.port or 1234


def _port_open(host: str, port: int, timeout: float = 0.4) -> bool:
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def _ensure_endpoint(
    settings: FactorySettings,
    endpoint: str,
    *,
    start: bool,
    wait_seconds: float,
    log_name: str,
) -> ServerStatus:
    parsed = urlparse(endpoint)
    host = parsed.hostname or "127.0.0.1"
    port = _endpoint_port(endpoint)

    health = probe_server(endpoint)
    if health.reachable:
        return ServerStatus(reachable=True, started=False, detail=health.detail)

    if not start:
        return ServerStatus(
            reachable=False,
            started=False,
            detail=f"no server at {endpoint}; start sd-server or pass --start-server",
        )

    # sd-server ships beside sd-cli; derive it when the configured binary is the CLI.
    cli_binary = Path(settings.backend.sdcpp_binary) if settings.backend.sdcpp_binary else None
    server_binary: Path | None = None
    if cli_binary is not None and cli_binary.is_file():
        for name in ("sd-server.exe", "sd-server"):
            candidate = cli_binary.with_name(name)
            if candidate.is_file():
                server_binary = candidate
                break
    if server_binary is None:
        found = shutil.which("sd-server")
        server_binary = Path(found) if found else None
    if server_binary is None:
        return ServerStatus(
            reachable=False,
            started=False,
            detail="sd-server binary not found next to backend.sdcpp_binary",
        )

    if _port_open(host, port):
        # Something holds the port but did not answer /v1/models yet; let it settle.
        deadline = time.monotonic() + wait_seconds
        while time.monotonic() < deadline:
            probe = probe_server(endpoint)
            if probe.reachable:
                return ServerStatus(reachable=True, started=False, detail=probe.detail)
            time.sleep(1.0)
        return ServerStatus(
            reachable=False, started=False, detail=f"port {port} busy but not responding"
        )

    model = Path(settings.backend.sdcpp_model) if settings.backend.sdcpp_model else None
    if model is None or not model.is_file():
        return ServerStatus(
            reachable=False,
            started=False,
            detail=f"backend.sdcpp_model not found: {settings.backend.sdcpp_model or '<unset>'}",
        )

    command = [
        str(server_binary),
        "-m",
        str(model),
        "--listen-port",
        str(port),
        "--model-dir",
        str(model.parent),
    ]
    log_dir = settings.reports_dir
    log_dir.mkdir(parents=True, exist_ok=True)
    with (log_dir / log_name).open("wb") as out, (
        log_dir / log_name.replace(".log", ".err")
    ).open("wb") as err:
        subprocess.Popen(  # noqa: S603 - local binary from config
            command,
            stdout=out,
            stderr=err,
            start_new_session=True,
            cwd=str(model.parent),
        )

    deadline = time.monotonic() + wait_seconds
    while time.monotonic() < deadline:
        probe = probe_server(endpoint)
        if probe.reachable:
            return ServerStatus(reachable=True, started=True, detail=probe.detail)
        time.sleep(1.0)
    return ServerStatus(
        reachable=False,
        started=True,
        detail=f"started {server_binary.name} but it did not answer within {wait_seconds:.0f}s; "
        "see reports/server.err",
    )


def ensure_server(
    settings: FactorySettings,
    *,
    start: bool,
    wait_seconds: float = 120.0,
) -> ServerStatus:
    """Make sure every configured sd-server instance is answering.

    A missing server is the most common reason a first preview fails, and the
    error is otherwise a bare connection refusal, so this starts any missing
    instance and waits for the model to load rather than making the caller
    work it out. Instance count follows `runner.generation_workers` for the
    `sdcpp-server` backend (consecutive ports from the base endpoint) and is
    one otherwise.
    """
    count = (
        max(1, settings.runner.generation_workers)
        if settings.backend.backend == "sdcpp-server"
        else 1
    )
    endpoints = server_endpoints(settings.backend.server_endpoint, count)
    statuses = [
        _ensure_endpoint(
            settings,
            endpoint,
            start=start,
            wait_seconds=wait_seconds,
            log_name=(
                "server.log"
                if len(endpoints) == 1
                else f"server-{_endpoint_port(endpoint)}.log"
            ),
        )
        for endpoint in endpoints
    ]
    return ServerStatus(
        reachable=all(status.reachable for status in statuses),
        started=any(status.started for status in statuses),
        detail="; ".join(
            f"{endpoint}: {status.detail}" for endpoint, status in zip(endpoints, statuses)
        ),
    )
