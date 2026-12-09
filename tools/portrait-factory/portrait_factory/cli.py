"""Command-line entry point: `python -m portrait_factory ...`.

Thin argument parsing over the package's layers. Long-running commands accept
SIGINT/CTRL-C for a graceful pause that leaves the plan intact.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .appearance.sampling import CoverageView
from .appearance.taxonomy import load_taxonomy
from .backends import GenerationError, create_backend, create_backends
from .production.benchmark import run_benchmark
from .production.cleanup import cleanup
from .production.planner import Planner
from .production.preview import ensure_server
from .production.publish import publish_library
from .production.reindex import reindex_library
from .production.remask import remask_library
from .production.repository import ProductionRepository
from .production.runner import ProductionRunner
from .reports.contact_sheet import render_contact_sheet
from .reports.coverage_tree import build_coverage_tree, coverage_counts
from .reports.gallery import build_gallery
from .reports.manifest import export_manifest
from .reports.status import status_report, validate_library
from .diagnostics import run_doctor
from .imaging.subject_matte import build_subject_matte
from .settings import FactorySettings, SettingsError, load_settings
from .store import Database


def _context(args) -> tuple[FactorySettings, Database, ProductionRepository, object]:
    settings = load_settings(Path(args.config) if args.config else None)
    settings = settings.with_overrides(
        target_portraits=getattr(args, "target", None),
        published_resolution=getattr(args, "resolution", None),
        backend=getattr(args, "backend", None),
        model_id=getattr(args, "model", None),
        preset=getattr(args, "preset", None),
    )
    database = Database(settings.database_path)
    database.initialize()
    taxonomy = load_taxonomy(settings.appearance_path)
    repository = ProductionRepository(database)
    return settings, database, repository, taxonomy


def _print(value: object) -> None:
    print(json.dumps(value, indent=2, default=str))


def _cmd_plan(args) -> int:
    settings, database, repository, taxonomy = _context(args)
    planner = Planner(database, repository, taxonomy, settings)
    _print(planner.plan().__dict__)
    return 0


def _cmd_produce(args) -> int:
    settings, database, repository, taxonomy = _context(args)
    planner = Planner(database, repository, taxonomy, settings)
    plan = planner.plan()
    print(
        f"plan: {plan.total_candidates} candidates, {plan.total_configs} configs, "
        f"target {plan.target} (accepted {plan.accepted_before})"
    )

    backends = create_backends(settings)
    print(f"generation workers: {len(backends)}")
    matte = build_subject_matte(settings.backend.matte_model or None)
    runner = ProductionRunner(
        database=database,
        repository=repository,
        taxonomy=taxonomy,
        settings=settings,
        backends=backends,
        matte=matte,
    )
    try:
        stats = runner.run(limit=args.limit)
    except GenerationError as error:
        print(f"generation stopped: {error}", file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        print("interrupted; in-flight candidates returned to pending", file=sys.stderr)
        return 130

    if runner.error is not None:
        print(f"generation stopped: {runner.error}", file=sys.stderr)
    _print(stats.snapshot())
    if not args.no_publish:
        result = publish_library(database, repository, settings)
        print(
            f"published {result.entries} portraits to {result.destination} "
            f"({result.copied} files written, {result.unchanged} unchanged)"
        )
    return 0


def _cmd_benchmark(args) -> int:
    settings, database, repository, taxonomy = _context(args)
    from .appearance.sampling import sample_configurations
    import random

    rng = random.Random(args.seed)
    appearances = [
        config.as_dict()
        for config in sample_configurations(
            taxonomy, rng, CoverageView(taxonomy), max(1, args.appearances)
        )
    ]
    backend = create_backend(settings)
    try:
        rows = run_benchmark(
            backend=backend,
            taxonomy=taxonomy,
            settings=settings,
            appearances=appearances,
            images=args.images,
            resolutions=args.resolutions,
        )
    finally:
        backend.close()
    _print([row.as_dict() for row in rows])
    return 0


def _cmd_status(args) -> int:
    settings, database, repository, taxonomy = _context(args)
    _print(status_report(database, repository, settings, taxonomy))
    return 0


def _cmd_coverage(args) -> int:
    settings, database, repository, taxonomy = _context(args)
    report = status_report(database, repository, settings, taxonomy)
    _print(report["diversity"])
    return 0


def _cmd_validate(args) -> int:
    settings, database, repository, _taxonomy = _context(args)
    report = validate_library(database, repository, settings)
    _print(report)
    return 0 if report["ok"] else 1


def _cmd_preview(args) -> int:
    """Produce a few portraits and open a gallery, in one command."""
    settings, database, repository, taxonomy = _context(args)
    status = ensure_server(settings, start=not args.no_start_server)
    print(f"server: {'ok' if status.reachable else 'unavailable'} ({status.detail})")
    if not status.reachable:
        return 2

    planner = Planner(database, repository, taxonomy, settings)
    plan = planner.plan()
    print(f"plan: {plan.total_candidates} candidates planned, target {plan.target}")

    backends = create_backends(settings)
    matte = build_subject_matte(settings.backend.matte_model or None)
    runner = ProductionRunner(
        database=database,
        repository=repository,
        taxonomy=taxonomy,
        settings=settings,
        backends=backends,
        matte=matte,
    )
    try:
        stats = runner.run(limit=args.count)
    except GenerationError as error:
        print(f"generation stopped: {error}", file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        print("interrupted", file=sys.stderr)
        return 130
    snapshot = stats.snapshot()
    print(
        f"generated {snapshot['generated']}, accepted {snapshot['accepted']} "
        f"({round(snapshot['accepted'] / max(1, snapshot['generated']) * 100)}%)"
    )

    gallery_path = build_gallery(
        database, repository, settings, settings.reports_dir / "gallery.html", limit=args.limit
    )
    print(f"gallery: {gallery_path}")
    try:
        sheet_path = render_contact_sheet(
            database, repository, settings, output=settings.reports_dir / "contact-sheet.png",
            limit=args.limit, columns=6, with_masks=True,
        )
        print(f"contact sheet: {sheet_path}")
    except ValueError as error:
        print(f"contact sheet skipped: {error}")
    return 0


def _cmd_gallery(args) -> int:
    settings, database, repository, _taxonomy = _context(args)
    output = Path(args.output) if args.output else settings.reports_dir / "gallery.html"
    try:
        path = build_gallery(database, repository, settings, output, limit=args.limit)
    except Exception as error:  # noqa: BLE001 - surface a readable message
        print(f"gallery failed: {error}", file=sys.stderr)
        return 1
    print(path)
    return 0


def _cmd_publish(args) -> int:
    """Mirror published assets into the served directory."""
    settings, database, repository, _taxonomy = _context(args)
    destination = Path(args.dest) if args.dest else None
    result = publish_library(database, repository, settings, destination)
    _print(result.as_dict())
    return 0


def _cmd_remask(args) -> int:
    """Rebuild published jersey masks without regenerating the portraits."""
    settings, database, repository, _taxonomy = _context(args)
    result = remask_library(database, repository, settings)
    _print(result.as_dict())
    return 0 if not result.skipped else 1


def _cmd_reindex(args) -> int:
    """Re-derive duplicate-detection descriptors without regenerating portraits."""
    settings, database, repository, _taxonomy = _context(args)
    result = reindex_library(database, repository, settings)
    _print(result.as_dict())
    return 0 if not result.skipped else 1


def _cmd_sheet(args) -> int:
    settings, database, repository, _taxonomy = _context(args)
    output = Path(args.output) if args.output else settings.reports_dir / "contact-sheet.png"
    try:
        path = render_contact_sheet(
            database,
            repository,
            settings,
            output=output,
            limit=args.limit,
            columns=args.columns,
            with_masks=args.masks,
        )
    except ValueError as error:
        print(str(error), file=sys.stderr)
        return 1
    print(path)
    return 0


def _cmd_export(args) -> int:
    settings, database, repository, _taxonomy = _context(args)
    output = (
        Path(args.output) if args.output else settings.library_dir / "portraits-manifest.json"
    )
    path = export_manifest(database, repository, settings, output)
    print(path)
    return 0


def _cmd_clean(args) -> int:
    settings, database, repository, _taxonomy = _context(args)
    result = cleanup(database, repository, settings)
    _print(result.__dict__)
    return 0


def _cmd_doctor(args) -> int:
    settings, _database, _repository, _taxonomy = _context(args)
    report = run_doctor(settings)
    _print(report.as_dict())
    return 0 if report.ok else 1


def _cmd_models(args) -> int:
    from .backends.presets import DEFAULT_RECOMMENDATION, PRESETS

    _print(
        {
            "recommended": DEFAULT_RECOMMENDATION,
            "presets": [
                {
                    "id": preset.id,
                    "label": preset.label,
                    "family": preset.family,
                    "steps": preset.steps,
                    "cfg_scale": preset.cfg_scale,
                    "generation_resolution": preset.recommended_resolution,
                    "speed": preset.speed,
                    "realism": preset.realism,
                    "license": preset.license,
                    "shippable": preset.redistribution_ok,
                    "notes": preset.notes,
                }
                for preset in PRESETS
            ],
        }
    )
    return 0


def _cmd_coverage_tree(args) -> int:
    settings, database, repository, taxonomy = _context(args)
    result = build_coverage_tree(database, repository, settings, taxonomy)
    payload = result.as_dict()
    payload["counts"] = coverage_counts(settings)
    _print(payload)
    return 0


def _cmd_review(args) -> int:
    """Set a portrait's validation status from the review workflow."""
    settings, database, repository, _taxonomy = _context(args)
    if args.status not in {"accepted", "flagged", "rejected"}:
        print("status must be accepted, flagged, or rejected", file=sys.stderr)
        return 2
    with database.open() as connection:
        row = connection.execute(
            "SELECT portrait_id FROM portraits WHERE portrait_id = ?", (args.portrait_id,)
        ).fetchone()
        if row is None:
            print(f"unknown portrait: {args.portrait_id}", file=sys.stderr)
            return 1
        repository.set_review(connection, args.portrait_id, args.status, args.note)
    print(f"{args.portrait_id} -> {args.status}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="portrait-factory", description=__doc__)
    parser.add_argument("--config", help="path to factory.toml")
    subparsers = parser.add_subparsers(dest="command", required=True)

    plan = subparsers.add_parser("plan", help="plan production work for the target")
    plan.add_argument("--target", type=int)
    plan.set_defaults(func=_cmd_plan)

    produce = subparsers.add_parser("produce", help="generate, process, and publish")
    produce.add_argument("--target", type=int)
    produce.add_argument("--limit", type=int, help="candidates to generate this run")
    produce.add_argument("--backend")
    produce.add_argument("--model")
    produce.add_argument("--preset", help="model preset id; see `models`")
    produce.add_argument("--resolution", type=int)
    produce.add_argument(
        "--no-publish",
        action="store_true",
        help="skip mirroring the library into the served directory after the run",
    )
    produce.set_defaults(func=_cmd_produce)

    benchmark = subparsers.add_parser("benchmark", help="A2 throughput and quality benchmark")
    benchmark.add_argument("--images", type=int, default=32)
    benchmark.add_argument("--appearances", type=int, default=8)
    benchmark.add_argument("--seed", type=int, default=7)
    benchmark.add_argument("--backend")
    benchmark.add_argument("--model")
    benchmark.add_argument(
        "--resolutions",
        type=int,
        nargs="+",
        default=[384, 512],
        help="generation resolutions to compare",
    )
    benchmark.set_defaults(func=_cmd_benchmark)

    status = subparsers.add_parser("status", help="library, diversity, and storage summary")
    status.add_argument("--target", type=int)
    status.set_defaults(func=_cmd_status)

    coverage = subparsers.add_parser("coverage", help="diversity coverage per category")
    coverage.set_defaults(func=_cmd_coverage)

    validate = subparsers.add_parser("validate", help="validate published assets")
    validate.set_defaults(func=_cmd_validate)

    remask = subparsers.add_parser(
        "remask", help="rebuild published jersey masks from the published portraits"
    )
    remask.set_defaults(func=_cmd_remask)

    reindex = subparsers.add_parser(
        "reindex",
        help="rebuild duplicate-detection descriptors from the published portraits",
    )
    reindex.set_defaults(func=_cmd_reindex)

    publish = subparsers.add_parser(
        "publish", help="mirror published assets into the directory the game serves"
    )
    publish.add_argument("--dest", help="override the configured destination")
    publish.set_defaults(func=_cmd_publish)

    sheet = subparsers.add_parser("sheet", help="render a contact sheet for review")
    sheet.add_argument("--output")
    sheet.add_argument("--limit", type=int, default=60)
    sheet.add_argument("--columns", type=int, default=6)
    sheet.add_argument("--masks", action="store_true", help="include jersey masks")
    sheet.set_defaults(func=_cmd_sheet)

    gallery = subparsers.add_parser(
        "gallery", help="write a browsable HTML gallery with jersey recolour"
    )
    gallery.add_argument("--output")
    gallery.add_argument("--limit", type=int, default=120)
    gallery.set_defaults(func=_cmd_gallery)

    preview = subparsers.add_parser(
        "preview", help="start the server, produce a few portraits, open a gallery"
    )
    preview.add_argument("--count", type=int, default=12, help="portraits to generate")
    preview.add_argument("--limit", type=int, default=60, help="portraits to show in the gallery")
    preview.add_argument(
        "--no-start-server",
        action="store_true",
        help="fail instead of launching sd-server when it is not running",
    )
    preview.add_argument("--backend")
    preview.add_argument("--preset")
    preview.set_defaults(func=_cmd_preview)

    export = subparsers.add_parser("export", help="write the runtime portrait manifest")
    export.add_argument("--output")
    export.set_defaults(func=_cmd_export)

    clean = subparsers.add_parser("clean", help="delete raw files and trim references")
    clean.set_defaults(func=_cmd_clean)

    doctor = subparsers.add_parser("doctor", help="verify GPU, backend, and matte availability")
    doctor.set_defaults(func=_cmd_doctor)

    models = subparsers.add_parser("models", help="list model presets with speed and licensing")
    models.set_defaults(func=_cmd_models)

    coverage_tree = subparsers.add_parser(
        "coverage-tree", help="mirror published portraits into per-variation folders"
    )
    coverage_tree.set_defaults(func=_cmd_coverage_tree)

    review = subparsers.add_parser("review", help="record a manual review decision")
    review.add_argument("portrait_id")
    review.add_argument("--status", default="flagged")
    review.add_argument("--note")
    review.set_defaults(func=_cmd_review)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        return int(args.func(args))
    except SettingsError as error:
        print(str(error), file=sys.stderr)
        return 2


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
