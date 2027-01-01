"""Acquire Shufinskiy's bulk shot-detail archive and aggregate shot types.

Source: https://github.com/shufinskiy/nba_data (per-season tarballs under
datasets/shotdetail_{year}.tar.xz, indexed by list_data.txt in that repo).
One download per season covers every shot attempt since 1996-97.

Outputs land in raw-data/nba/{season}/ (gitignored, never shipped):
- shufinsky/shotdetail_{year}.tar.xz  raw archive, kept for re-aggregation
- shot-types.json                      per-player corner-3 / dunk /
                                       driving-layup attempts and makes,
                                       merged by the ratings compute step

Licensing caveat: bulk download access does not by itself grant commercial
redistribution rights. Keep raw files outside the distributed game, ship
only derived ratings, and review upstream terms before any commercial
release.
"""

from __future__ import annotations

import csv
import io
import json
import sys
import tarfile
import types
import urllib.request
from pathlib import Path
from typing import Any

PACKAGE_DIR = Path(__file__).resolve().parent
PACKAGE_NAME = "_hoop_rush_import"
if PACKAGE_NAME not in sys.modules:
    package = types.ModuleType(PACKAGE_NAME)
    package.__path__ = [str(PACKAGE_DIR)]
    package.__package__ = PACKAGE_NAME
    sys.modules[PACKAGE_NAME] = package

if __package__ in (None, ''):
    sys.path.insert(0, str(PACKAGE_DIR.parents[2]))
    from _hoop_rush_import.config import ensure_output_dir
    from _hoop_rush_import.util import with_retry
else:
    from .config import ensure_output_dir
    from .util import with_retry

DATASET_BASE = "https://github.com/shufinskiy/nba_data/raw/main/datasets"


def season_year_and_label(raw: str) -> tuple[int, str]:
    if len(raw) == 4 and raw.isdigit():
        year = int(raw)
        return year, f"{year}-{str(year + 1)[2:]}"
    year = int(raw[:4])
    return year, raw


def download_archive(year: int, dest: Path) -> Path:
    if dest.exists() and dest.stat().st_size > 0:
        return dest
    url = f"{DATASET_BASE}/shotdetail_{year}.tar.xz"
    dest.parent.mkdir(parents=True, exist_ok=True)

    def _fetch() -> None:
        request = urllib.request.Request(url, headers={"User-Agent": "hoop-rush-importer"})
        with urllib.request.urlopen(request, timeout=120) as response:
            data = response.read()
        dest.write_bytes(data)

    with_retry(_fetch, paced=False)
    return dest


def aggregate(csv_stream: io.TextIOBase) -> tuple[dict[str, dict[str, int]], int, int]:
    reader = csv.DictReader(csv_stream)
    fields = {name.upper(): name for name in (reader.fieldnames or [])}

    def col(row: dict[str, Any], *names: str) -> str:
        for name in names:
            key = fields.get(name.upper())
            if key is not None:
                return str(row.get(key) or "")
        return ""

    aggregates: dict[str, dict[str, int]] = {}
    threes_att = 0
    threes_made = 0
    for row in reader:
        pid = col(row, "PLAYER_ID")
        if not pid:
            continue
        made = col(row, "SHOT_MADE_FLAG") == "1" or col(row, "EVENT_TYPE").lower().startswith("made")
        zone = col(row, "SHOT_ZONE_BASIC")
        action = col(row, "ACTION_TYPE")
        slot = aggregates.setdefault(
            pid,
            {
                "cornerThreeAtt": 0,
                "cornerThreeMade": 0,
                "dunkAtt": 0,
                "dunkMade": 0,
                "drivingLayupAtt": 0,
                "drivingLayupMade": 0,
            },
        )
        if "corner" in zone.lower():
            slot["cornerThreeAtt"] += 1
            slot["cornerThreeMade"] += 1 if made else 0
        if "dunk" in action.lower():
            slot["dunkAtt"] += 1
            slot["dunkMade"] += 1 if made else 0
        if "driving layup" in action.lower():
            slot["drivingLayupAtt"] += 1
            slot["drivingLayupMade"] += 1 if made else 0
        # Total 3PA cross-check uses SHOT_TYPE, not zone labels: historical
        # zone classifications (e.g. the shortened-line 1996-97 season)
        # label many actual threes as mid-range, which previously halved
        # the apparent archive total for that season.
        if col(row, "SHOT_TYPE").lower().startswith("3"):
            threes_att += 1
            threes_made += 1 if made else 0
    return aggregates, threes_att, threes_made


def process_season(raw: str) -> bool:
    year, label = season_year_and_label(raw)
    out_dir = ensure_output_dir(label)
    archive = download_archive(year, out_dir / "shufinsky" / f"shotdetail_{year}.tar.xz")
    aggregates: dict[str, dict[str, int]] = {}
    threes_att = threes_made = 0
    with tarfile.open(archive, "r:xz") as tar:
        member = next((m for m in tar.getmembers() if m.isfile() and m.name.endswith(".csv")), None)
        if member is None:
            print(f"  ! {label}: no CSV inside {archive.name}")
            return False
        extracted = tar.extractfile(member)
        if extracted is None:
            print(f"  ! {label}: could not read CSV inside {archive.name}")
            return False
        text = io.TextIOWrapper(extracted, encoding="utf-8", newline="")
        aggregates, threes_att, threes_made = aggregate(text)
    (out_dir / "shot-types.json").write_text(json.dumps(aggregates, indent=1, sort_keys=True), encoding="utf-8")
    # Cross-check against the local season totals when present.
    note = ""
    stats_path = out_dir / "season-stats.json"
    if stats_path.exists():
        try:
            local = json.loads(stats_path.read_text(encoding="utf-8"))
            local_att = sum(int(r.get("tpa") or r.get("threesAttempted") or 0) for r in local)
            local_made = sum(int(r.get("tpm") or r.get("threesMade") or 0) for r in local)
            note = f" | local 3PA {local_att} (archive {threes_att}), 3PM {local_made} (archive {threes_made})"
        except Exception:
            note = ""
    corner = sum(v["cornerThreeAtt"] for v in aggregates.values())
    print(f"  [OK] {label}: {len(aggregates)} players, {corner} corner-3 attempts{note}")
    return True


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if not args:
        print("usage: fetch_shufinsky_shots.py <season-or-year> [season-or-year ...]")
        raise SystemExit(2)
    failures = 0
    for raw in args:
        try:
            if not process_season(raw):
                failures += 1
        except Exception as exc:
            failures += 1
            print(f"  ! {raw}: failed ({exc})")
    raise SystemExit(1 if failures else 0)


if __name__ == "__main__":
    main()
