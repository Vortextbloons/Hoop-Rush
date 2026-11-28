"""Generation model presets: speed, quality, and licensing.

`portrait_factory.appearance` never sees these; the preset only chooses what a
backend is asked to run. Presets exist because the spec requires the licensing
and throughput decision to be recorded rather than rediscovered per experiment.

Licensing is a hard gate: a preset marked `redistribution_ok = False` cannot be
used for a library that ships in the game, no matter how fast it is.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

Family = Literal["sdxl", "sd15"]


@dataclass(frozen=True)
class ModelPreset:
    id: str
    label: str
    family: Family
    steps: int
    cfg_scale: float
    native_resolution: int
    speed: Literal["fastest", "fast", "balanced", "quality"]
    realism: Literal["low", "medium", "high", "highest"]
    license: str
    redistribution_ok: bool
    notes: str

    @property
    def recommended_resolution(self) -> int:
        """Smallest published-resolution multiple worth generating at."""
        if self.family == "sd15":
            return 512
        return self.native_resolution


# Ordered roughly fastest-first. Speeds are relative expectations for a 16 GB
# discrete AMD GPU through the Vulkan backend, not measured guarantees; `doctor`
# and `benchmark` produce the real numbers on the target machine.
PRESETS: tuple[ModelPreset, ...] = (
    ModelPreset(
        id="sdxs-512-dreamshaper",
        label="SDXS 512 DreamShaper",
        family="sd15",
        steps=1,
        cfg_scale=1.0,
        native_resolution=512,
        speed="fastest",
        realism="medium",
        license="Apache-2.0",
        redistribution_ok=True,
        notes=(
            "Adversarial distillation of DreamShaper; one step. Fastest option and "
            "the only permissive-license preset, but the least photographic. Use for "
            "A2 throughput measurement and silhouette/mask validation."
        ),
    ),
    ModelPreset(
        id="sdxl-lightning-2step",
        label="SDXL-Lightning 2-step",
        family="sdxl",
        steps=2,
        cfg_scale=1.0,
        native_resolution=1024,
        speed="fast",
        realism="high",
        license="openrail++",
        redistribution_ok=True,
        notes=(
            "Best speed-to-realism trade at 512. Two steps with no CFG, so it keeps "
            "the throughput target while producing believable skin and hair detail. "
            "The default recommendation for the shipped library."
        ),
    ),
    ModelPreset(
        id="sdxl-lightning-4step",
        label="SDXL-Lightning 4-step",
        family="sdxl",
        steps=4,
        cfg_scale=1.0,
        native_resolution=1024,
        speed="balanced",
        realism="high",
        license="openrail++",
        redistribution_ok=True,
        notes=(
            "Same weights as the 2-step variant at twice the sampler cost. Choose it "
            "only if A1 review rejects 2-step faces; it does not change composition."
        ),
    ),
    ModelPreset(
        id="realvisxl-lightning-4step",
        label="RealVisXL V5.0 Lightning 4-step",
        family="sdxl",
        steps=4,
        cfg_scale=1.0,
        native_resolution=1024,
        speed="fast",
        realism="highest",
        license="CreativeML OpenRAIL++-M",
        redistribution_ok=True,
        notes=(
            "MEASURED BEST. Photoreal-tuned SDXL distilled with SDXL-Lightning. "
            "90% acceptance at 1.4 s/image against SDXL-Lightning's 52%, i.e. the "
            "same throughput with far fewer rejects. Use Euler at 4 steps and CFG "
            "1.0; the author's DPM++ SDE Karras recommendation is much slower and "
            "not needed for portraits. Single fp16 checkpoint, no separate encoder."
        ),
    ),
    ModelPreset(
        id="sdxl-turbo",
        label="SDXL-Turbo 1-step",
        family="sdxl",
        steps=1,
        cfg_scale=0.0,
        native_resolution=512,
        speed="fastest",
        realism="medium",
        license="Stability AI Non-Commercial Research",
        redistribution_ok=False,
        notes=(
            "Fast and good-looking, but the license forbids commercial use and does "
            "not permit redistributing derived assets in a shipped product. Blocked "
            "for production; keep only as a local speed reference."
        ),
    ),
)

PRESETS_BY_ID = {preset.id: preset for preset in PRESETS}

# Only the 512 class is needed: 384 loses facial detail after WebP compression at
# 192 published, and 768 costs roughly 2x without surviving the downscale.
#
# RealVisXL V5.0 Lightning wins on measured acceptance: 90% against
# SDXL-Lightning's 52% at the same 1.4 s/image through the server path. Both are
# SDXL-architecture single checkpoints, so this is a straight swap.
DEFAULT_RECOMMENDATION = "realvisxl-lightning-4step"


def preset(preset_id: str) -> ModelPreset:
    try:
        return PRESETS_BY_ID[preset_id]
    except KeyError:
        known = ", ".join(PRESETS_BY_ID)
        raise KeyError(f"unknown model preset {preset_id!r}; known: {known}") from None


def production_presets() -> tuple[ModelPreset, ...]:
    """Presets that may legally ship in the game."""
    return tuple(item for item in PRESETS if item.redistribution_ok)
