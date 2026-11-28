"""Report builders.

Each function returns a plain dict so the CLI can print it, write it as JSON, or
render it as HTML without these modules knowing about output formats.
"""

from __future__ import annotations

from ..appearance.taxonomy import Taxonomy
from ..production.repository import ProductionRepository
from ..settings import FactorySettings
from ..store import Database


def status_report(
    database: Database,
    repository: ProductionRepository,
    settings: FactorySettings,
    taxonomy: Taxonomy,
) -> dict[str, object]:
    with database.open() as connection:
        accepted = repository.accepted_count(connection)
        rejected = repository.rejected_count(connection)
        pending = repository.pending_count(connection)
        portraits, portrait_bytes, mask_bytes = repository.storage_totals(connection)
        coverage = repository.coverage(connection)
        reasons = repository.rejection_reasons(connection)

    target = settings.production.target_portraits
    total_bytes = portrait_bytes + mask_bytes
    per_player = total_bytes / portraits if portraits else 0.0
    return {
        "target": target,
        "accepted": accepted,
        "remaining": max(0, target - accepted),
        "progress": round(min(1.0, accepted / target), 4) if target else 0.0,
        "rejected": rejected,
        "pending": pending,
        "acceptance_rate": round(accepted / (accepted + rejected), 3)
        if (accepted + rejected)
        else None,
        "storage": {
            "portrait_bytes": portrait_bytes,
            "mask_bytes": mask_bytes,
            "total_bytes": total_bytes,
            "total_megabytes": round(total_bytes / 1_000_000, 2),
            "bytes_per_portrait": round(portrait_bytes / portraits) if portraits else 0,
            "bytes_per_mask": round(mask_bytes / portraits) if portraits else 0,
            "bytes_per_player": round(per_player),
            "budget_bytes_per_player": settings.image.average_portrait_bytes
            + settings.image.average_mask_bytes,
        },
        "rejection_reasons": reasons,
        "diversity": diversity_report(taxonomy, coverage),
    }


def diversity_report(
    taxonomy: Taxonomy,
    coverage: dict[str, dict[str, int]],
) -> list[dict[str, object]]:
    """Coverage per category with each variation's share against its minimum."""
    result: list[dict[str, object]] = []
    for category in taxonomy.categories:
        counts = coverage.get(category.id, {})
        total = sum(counts.values())
        variations = []
        for variation in category.variations:
            count = counts.get(variation.id, 0)
            share = count / total if total else 0.0
            variations.append(
                {
                    "id": variation.id,
                    "count": count,
                    "share": round(share, 4),
                    "min_share": variation.min_share,
                    "meets_minimum": share >= variation.min_share if total else False,
                    "expected_share": round(
                        variation.weight / category.total_weight, 4
                    ),
                }
            )
        shortfalls = [variation for variation in variations if not variation["meets_minimum"]]
        result.append(
            {
                "category": category.id,
                "label": category.label,
                "sampled": total if total else 0,
                "variations": variations,
                "below_minimum": len(shortfalls) if total else len(variations),
            }
        )
    return result


def validate_library(
    database: Database,
    repository: ProductionRepository,
    settings: FactorySettings,
) -> dict[str, object]:
    """Structural validation of every published asset and manifest row."""
    from ..production import assets
    from PIL import Image

    problems: list[dict[str, str]] = []
    ids: set[str] = set()
    phashes: dict[str, str] = {}
    with database.open() as connection:
        rows = repository.all_published(connection)

    for row in rows:
        portrait_id = str(row["portrait_id"])
        if portrait_id in ids:
            problems.append({"portrait_id": portrait_id, "problem": "duplicate_portrait_id"})
            continue
        ids.add(portrait_id)

        portrait_file = assets.resolve_published(settings, str(row["portrait_path"]))
        mask_file = assets.resolve_published(settings, str(row["mask_path"]))
        if not portrait_file.is_file():
            problems.append({"portrait_id": portrait_id, "problem": "missing_portrait_file"})
            continue
        if not mask_file.is_file():
            problems.append({"portrait_id": portrait_id, "problem": "missing_mask_file"})
            continue
        if portrait_file.stat().st_size != int(row["portrait_bytes"]):
            problems.append({"portrait_id": portrait_id, "problem": "portrait_size_mismatch"})

        try:
            with Image.open(portrait_file) as image:
                if image.size != (int(row["width"]), int(row["height"])):
                    problems.append(
                        {"portrait_id": portrait_id, "problem": "portrait_dimension_mismatch"}
                    )
                if image.mode not in {"RGBA", "LA"}:
                    problems.append(
                        {"portrait_id": portrait_id, "problem": "portrait_missing_alpha"}
                    )
        except Exception:
            problems.append({"portrait_id": portrait_id, "problem": "portrait_unreadable"})

        try:
            with Image.open(mask_file) as mask:
                if mask.size != (int(row["width"]), int(row["height"])):
                    problems.append(
                        {"portrait_id": portrait_id, "problem": "mask_dimension_mismatch"}
                    )
        except Exception:
            problems.append({"portrait_id": portrait_id, "problem": "mask_unreadable"})

        known = phashes.get(str(row["phash"]))
        if known is not None:
            problems.append(
                {
                    "portrait_id": portrait_id,
                    "problem": f"duplicate_phash_with:{known}",
                }
            )
        else:
            phashes[str(row["phash"])] = portrait_id

    with database.open() as connection:
        count, portrait_bytes, mask_bytes = repository.storage_totals(connection)
    average = (portrait_bytes + mask_bytes) / count if count else 0
    budget = settings.image.average_portrait_bytes + settings.image.average_mask_bytes

    return {
        "portraits": len(rows),
        "problems": problems,
        "problem_count": len(problems),
        "average_bytes_per_player": round(average),
        "budget_bytes_per_player": budget,
        "within_budget": average <= budget if count else True,
        "ok": not problems and (average <= budget if count else True),
    }
