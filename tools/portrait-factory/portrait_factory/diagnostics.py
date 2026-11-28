"""A0 environment verification: prove the GPU path and models work.

`doctor` is the first thing to run on a new machine. It reports, without
generating anything into production records:

* whether a Vulkan device is visible to the imaging stack
* whether the configured generation backend binary and model resolve
* whether the ONNX subject-matte model loads and on which provider
* which model presets are legal to ship
"""

from __future__ import annotations

import shutil
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

from .backends.presets import PRESETS, production_presets
from .imaging.subject_matte import DEFAULT_MODEL_PATH, SubjectMatteUnavailable, OnnxSubjectMatte
from .settings import FactorySettings


@dataclass
class DoctorReport:
    checks: list[dict[str, object]] = field(default_factory=list)

    def add(self, name: str, ok: bool, detail: str) -> None:
        self.checks.append({"check": name, "ok": ok, "detail": detail})

    @property
    def ok(self) -> bool:
        return all(bool(check["ok"]) for check in self.checks)

    def as_dict(self) -> dict[str, object]:
        return {"ok": self.ok, "checks": self.checks}


def _vulkan_device() -> tuple[bool, str]:
    binary = shutil.which("vulkaninfo")
    if binary is None:
        return False, "vulkaninfo not on PATH"
    try:
        result = subprocess.run(
            [binary, "--summary"], capture_output=True, text=True, timeout=45, check=False
        )
    except (OSError, subprocess.TimeoutExpired) as error:
        return False, f"vulkaninfo failed: {error}"
    lines = [
        line.strip()
        for line in result.stdout.splitlines()
        if "deviceName" in line or "apiVersion" in line
    ]
    discrete = [line for line in lines if "Radeon" in line or "NVIDIA" in line or "Intel Arc" in line]
    if not discrete:
        return False, "no discrete GPU reported"
    return True, "; ".join(discrete[:4])


def _backend_check(settings: FactorySettings) -> tuple[bool, str]:
    backend = settings.backend
    if backend.backend == "fake":
        return True, "backend 'fake' (deterministic; never published)"
    if backend.backend != "sdcpp":
        return False, f"unknown backend {backend.backend!r}"
    binary = shutil.which(backend.sdcpp_binary) or (
        backend.sdcpp_binary if Path(backend.sdcpp_binary).is_file() else None
    )
    if binary is None:
        return False, f"stable-diffusion.cpp binary not found: {backend.sdcpp_binary or '<unset>'}"
    if not backend.sdcpp_model:
        return False, "backend.sdcpp_model is unset"
    if not Path(backend.sdcpp_model).is_file():
        return False, f"model file not found: {backend.sdcpp_model}"
    return True, f"{Path(binary).name} + {Path(backend.sdcpp_model).name}"


def _matte_check(model_path: Path | str | None) -> tuple[bool, str]:
    try:
        matte = OnnxSubjectMatte(model_path)
    except SubjectMatteUnavailable as error:
        return False, f"{error} (colour matte will be used)"
    return True, f"{matte.name} on {matte.provider}"


def run_doctor(settings: FactorySettings, *, matte_model: Path | str | None = None) -> DoctorReport:
    report = DoctorReport()

    ok, detail = _vulkan_device()
    report.add("vulkan_device", ok, detail)

    ok, detail = _backend_check(settings)
    report.add("generation_backend", ok, detail)

    ok, detail = _matte_check(matte_model or DEFAULT_MODEL_PATH)
    report.add("subject_matte", ok, detail)

    shippable = ", ".join(preset.id for preset in production_presets())
    blocked = [preset.id for preset in PRESETS if not preset.redistribution_ok]
    report.add(
        "licenses",
        True,
        f"shippable: {shippable}" + (f"; blocked: {', '.join(blocked)}" if blocked else ""),
    )
    return report
