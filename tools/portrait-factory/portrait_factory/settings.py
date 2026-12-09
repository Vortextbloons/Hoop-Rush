"""Factory settings loaded from `config/factory.toml`."""

from __future__ import annotations

import tomllib
from dataclasses import dataclass, replace
from pathlib import Path

FACTORY_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG = FACTORY_ROOT / "config" / "factory.toml"


class SettingsError(RuntimeError):
    """Raised when the factory configuration is missing or invalid."""


@dataclass(frozen=True)
class PathSettings:
    build: str = ".build"


@dataclass(frozen=True)
class ProductionSettings:
    target_portraits: int = 20_000
    seeds_per_config: int = 8
    configs_per_target: int = 2_500
    reference_retention: int = 50
    plan_seed: int = 20_261_028


@dataclass(frozen=True)
class ImageSettings:
    working_resolution: int = 1024
    published_resolution: int = 192
    webp_quality: int = 58
    webp_method: int = 4
    mask_format: str = "webp"
    mask_quality: int = 62
    average_portrait_bytes: int = 4_600
    average_mask_bytes: int = 1_400


@dataclass(frozen=True)
class QualitySettings:
    min_sharpness: float = 45.0
    min_subject_fraction: float = 0.18
    max_subject_fraction: float = 0.92
    max_phash_distance: int = 4
    max_face_similarity: float = 0.965


@dataclass(frozen=True)
class RunnerSettings:
    queue_limit: int = 32
    generation_workers: int = 2
    processing_workers: int = 8
    # Images rendered per GPU process launch. Reloading the checkpoint costs far
    # more than one image, so batching is the difference between ~25 s and
    # ~1.6 s per image on the measured hardware.
    generation_batch: int = 8


@dataclass(frozen=True)
class BackendSettings:
    backend: str = "fake"
    model_id: str = "synthetic-v1"
    sdcpp_binary: str = ""
    sdcpp_model: str = ""
    sdcpp_extra_args: tuple[str, ...] = ("--diffusion-fa",)
    preset: str = ""
    matte_model: str = ""
    # Used by the `sdcpp-server` backend.
    server_endpoint: str = "http://127.0.0.1:1234"
    server_timeout: float = 300.0


@dataclass(frozen=True)
class PublishSettings:
    # Where `publish` mirrors the library for the game to serve, relative to the
    # factory root. `library_version` is appended, so a version bump starts a
    # clean directory instead of mixing generations.
    destination: str = ""


@dataclass(frozen=True)
class VersionSettings:
    prompt_template: str = "portrait-prompt-v1"
    workflow: str = "portrait-workflow-v1"
    processing: str = "portrait-processing-v1"
    manifest: int = 1
    library_namespace: str = "hoop-rush-portraits"
    library_version: str = "v1"


@dataclass(frozen=True)
class FactorySettings:
    root: Path
    config_path: Path
    paths: PathSettings
    production: ProductionSettings
    image: ImageSettings
    quality: QualitySettings
    runner: RunnerSettings
    backend: BackendSettings
    versions: VersionSettings
    publish: PublishSettings = PublishSettings()
    data_dir: Path = FACTORY_ROOT / "data"

    @property
    def build_dir(self) -> Path:
        return self.root / self.paths.build

    @property
    def database_path(self) -> Path:
        return self.build_dir / "factory.db"

    @property
    def raw_dir(self) -> Path:
        return self.build_dir / "raw"

    @property
    def library_dir(self) -> Path:
        return self.build_dir / "library"

    @property
    def portraits_dir(self) -> Path:
        return self.library_dir / "portraits"

    @property
    def masks_dir(self) -> Path:
        return self.library_dir / "masks"

    @property
    def references_dir(self) -> Path:
        return self.build_dir / "references"

    @property
    def reports_dir(self) -> Path:
        return self.build_dir / "reports"

    @property
    def appearance_path(self) -> Path:
        return self.data_dir / "appearance.json"

    @property
    def publish_dir(self) -> Path:
        """Versioned directory the game serves, or the library itself if unset."""
        if not self.publish.destination:
            return self.library_dir
        return (self.root / self.publish.destination / self.versions.library_version).resolve()

    def ensure_directories(self) -> None:
        for directory in (
            self.build_dir,
            self.raw_dir,
            self.portraits_dir,
            self.masks_dir,
            self.references_dir,
            self.reports_dir,
        ):
            directory.mkdir(parents=True, exist_ok=True)

    def with_overrides(self, **overrides: object) -> "FactorySettings":
        """Return a copy with per-command overrides applied.

        Only the handful of settings a command may legitimately override are
        accepted; anything else is a caller bug.
        """
        updates: dict[str, object] = {}
        image = self.image
        production = self.production
        backend = self.backend
        for key, value in overrides.items():
            if value is None:
                continue
            if key in {"published_resolution", "webp_quality"}:
                image = replace(image, **{key: int(value)})
            elif key in {"target_portraits", "seeds_per_config", "configs_per_target"}:
                production = replace(production, **{key: int(value)})
            elif key in {
                "backend",
                "model_id",
                "sdcpp_binary",
                "sdcpp_model",
                "sdcpp_extra_args",
                "preset",
            }:
                backend = replace(backend, **{key: value})
            else:
                raise SettingsError(f"unsupported override: {key}")
        updates["image"] = image
        updates["production"] = production
        updates["backend"] = backend
        return replace(self, **updates)


def _require(table: dict, key: str, expected: type, default: object) -> object:
    value = table.get(key, default)
    if expected is tuple:
        if isinstance(value, list):
            return tuple(str(item) for item in value)
        return tuple(value)  # type: ignore[arg-type]
    if expected is int and (isinstance(value, bool) or not isinstance(value, int)):
        raise SettingsError(f"expected an integer for {key!r}, got {value!r}")
    if expected is float and not isinstance(value, (int, float)):
        raise SettingsError(f"expected a number for {key!r}, got {value!r}")
    if expected is str and not isinstance(value, str):
        raise SettingsError(f"expected a string for {key!r}, got {value!r}")
    return value


def load_settings(path: Path | None = None) -> FactorySettings:
    config_path = (path or DEFAULT_CONFIG).resolve()
    if not config_path.is_file():
        raise SettingsError(f"missing factory config: {config_path}")
    with config_path.open("rb") as handle:
        raw = tomllib.load(handle)
    root = config_path.parent.parent

    paths = raw.get("paths", {})
    production = raw.get("production", {})
    image = raw.get("image", {})
    quality = raw.get("quality", {})
    runner = raw.get("runner", {})
    backend = raw.get("backend", {})
    versions = raw.get("versions", {})
    publish = raw.get("publish", {})

    return FactorySettings(
        root=root,
        config_path=config_path,
        paths=PathSettings(build=str(_require(paths, "build", str, ".build"))),
        production=ProductionSettings(
            target_portraits=int(_require(production, "target_portraits", int, 20_000)),
            seeds_per_config=int(_require(production, "seeds_per_config", int, 8)),
            configs_per_target=int(_require(production, "configs_per_target", int, 2_500)),
            reference_retention=int(_require(production, "reference_retention", int, 50)),
            plan_seed=int(_require(production, "plan_seed", int, 20_261_028)),
        ),
        image=ImageSettings(
            working_resolution=int(_require(image, "working_resolution", int, 1024)),
            published_resolution=int(_require(image, "published_resolution", int, 192)),
            webp_quality=int(_require(image, "webp_quality", int, 58)),
            webp_method=int(_require(image, "webp_method", int, 4)),
            mask_format=str(_require(image, "mask_format", str, "webp")),
            mask_quality=int(_require(image, "mask_quality", int, 62)),
            average_portrait_bytes=int(_require(image, "average_portrait_bytes", int, 4_600)),
            average_mask_bytes=int(_require(image, "average_mask_bytes", int, 1_400)),
        ),
        quality=QualitySettings(
            min_sharpness=float(_require(quality, "min_sharpness", float, 45.0)),
            min_subject_fraction=float(_require(quality, "min_subject_fraction", float, 0.18)),
            max_subject_fraction=float(_require(quality, "max_subject_fraction", float, 0.92)),
            max_phash_distance=int(_require(quality, "max_phash_distance", int, 4)),
            max_face_similarity=float(_require(quality, "max_face_similarity", float, 0.965)),
        ),
        runner=RunnerSettings(
            queue_limit=int(_require(runner, "queue_limit", int, 32)),
            generation_workers=int(_require(runner, "generation_workers", int, 2)),
            processing_workers=int(_require(runner, "processing_workers", int, 8)),
            generation_batch=int(_require(runner, "generation_batch", int, 8)),
        ),
        backend=BackendSettings(
            backend=str(_require(backend, "backend", str, "fake")),
            model_id=str(_require(backend, "model_id", str, "synthetic-v1")),
            sdcpp_binary=str(_require(backend, "sdcpp_binary", str, "")),
            sdcpp_model=str(_require(backend, "sdcpp_model", str, "")),
            sdcpp_extra_args=_require(backend, "sdcpp_extra_args", tuple, ("--diffusion-fa",)),  # type: ignore[arg-type]
            preset=str(_require(backend, "preset", str, "")),
            matte_model=str(_require(backend, "matte_model", str, "")),
            server_endpoint=str(
                _require(backend, "server_endpoint", str, "http://127.0.0.1:1234")
            ),
            server_timeout=float(_require(backend, "server_timeout", float, 300.0)),
        ),
        versions=VersionSettings(
            prompt_template=str(_require(versions, "prompt_template", str, "portrait-prompt-v1")),
            workflow=str(_require(versions, "workflow", str, "portrait-workflow-v1")),
            processing=str(_require(versions, "processing", str, "portrait-processing-v1")),
            manifest=int(_require(versions, "manifest", int, 1)),
            library_namespace=str(
                _require(versions, "library_namespace", str, "hoop-rush-portraits")
            ),
            library_version=str(_require(versions, "library_version", str, "v1")),
        ),
        publish=PublishSettings(
            destination=str(_require(publish, "destination", str, "")),
        ),
    )
