"""Production planning: turn a target into a durable, appendable work list.

Raising the target appends work. It never clears existing configurations,
candidates, or published identities.
"""

from __future__ import annotations

import hashlib
import random
import sqlite3
from dataclasses import dataclass

from ..appearance.sampling import CoverageView, sample_configurations
from ..appearance.taxonomy import Taxonomy
from ..settings import FactorySettings
from ..store import Database
from .repository import ProductionRepository


@dataclass(frozen=True)
class PlanResult:
    target: int
    accepted_before: int
    planned_configs: int
    planned_candidates: int
    total_configs: int
    total_candidates: int


class Planner:
    def __init__(
        self,
        database: Database,
        repository: ProductionRepository,
        taxonomy: Taxonomy,
        settings: FactorySettings,
    ) -> None:
        self.database = database
        self.repository = repository
        self.taxonomy = taxonomy
        self.settings = settings

    def _seed(self, connection: sqlite3.Connection, target: int) -> int:
        """Stable planning seed per target so a re-run plans the same work.

        The base seed comes from configuration rather than randomness so two
        checkouts with the same settings produce the same plan; once recorded in
        the database it is never replaced, so later config edits cannot
        retroactively change an existing plan.
        """
        raw = self.database.meta(connection, "plan_seed")
        if raw is None:
            raw = str(self.settings.production.plan_seed)
            self.database.set_meta(connection, "plan_seed", raw)
        return int(raw) ^ (target * 2_654_435_761)

    def plan(self, target: int | None = None) -> PlanResult:
        """Ensure enough planned candidates exist to reach `target` accepted."""
        production = self.settings.production
        target = production.target_portraits if target is None else target
        if target < 1:
            raise ValueError("target must be at least 1")

        with self.database.open() as connection:
            accepted_before = self.repository.accepted_count(connection)
            existing_keys = self.repository.config_keys(connection)
            existing_candidates = self._candidate_count(connection)

            # Estimate yield from observed acceptance so the plan covers
            # rejections rather than landing short of the target.
            expected_yield = self._observed_yield()
            required_accepted = max(0, target - accepted_before)
            required_candidates = int(required_accepted / expected_yield)
            required_candidates = self._round_up_to_seeds(required_candidates)
            shortfall = max(0, required_candidates - existing_candidates)
            if shortfall == 0:
                return PlanResult(
                    target=target,
                    accepted_before=accepted_before,
                    planned_configs=0,
                    planned_candidates=0,
                    total_configs=len(existing_keys),
                    total_candidates=existing_candidates,
                )

            coverage = self.repository.coverage(connection)
            rng = random.Random(self._seed(connection, target))
            configs = sample_configurations(
                self.taxonomy,
                rng,
                CoverageView(self.taxonomy, coverage),
                self._configs_needed(shortfall),
                existing_keys,
            )

            planned_configs = 0
            planned_candidates = 0
            prepared: list[tuple[int, object]] = []
            for config in configs:
                remaining = shortfall - planned_candidates
                if remaining <= 0:
                    break
                config_id = self.repository.insert_configuration(connection, config)
                prepared.append((config_id, config))
                planned_configs += 1

            # Seeds are interleaved across configurations rather than grouped:
            # all 8 seeds of config 1, then config 2, and so on. Grouping meant a
            # small run (a preview, or the last batch of a session) drew entirely
            # from one configuration and produced eight near-identical faces.
            # Interleaving guarantees the first N candidates span N configs.
            for position in range(production.seeds_per_config):
                for config_id, config in prepared:
                    if planned_candidates >= shortfall:
                        break
                    seed = self._seed_for(connection, config.key, position)
                    self.repository.insert_candidate(
                        connection,
                        config_id=config_id,
                        seed=seed,
                        batch_position=position,
                        model_id=self.settings.backend.model_id,
                        prompt_version=self.settings.versions.prompt_template,
                        workflow_version=self.settings.versions.workflow,
                    )
                    planned_candidates += 1
                if planned_candidates >= shortfall:
                    break

            self.database.set_meta(connection, "target", str(target))
            return PlanResult(
                target=target,
                accepted_before=accepted_before,
                planned_configs=planned_configs,
                planned_candidates=planned_candidates,
                total_configs=len(existing_keys) + planned_configs,
                total_candidates=existing_candidates + planned_candidates,
            )

    def _candidate_count(self, connection: sqlite3.Connection) -> int:
        row = connection.execute("SELECT COUNT(*) AS n FROM candidates").fetchone()
        return int(row["n"])

    def _observed_yield(self) -> float:
        with self.database.open() as connection:
            row = connection.execute(
                "SELECT COUNT(*) AS n, "
                "SUM(CASE WHEN status = 'accepted' THEN 1 ELSE 0 END) AS ok "
                "FROM candidates WHERE status IN ('accepted', 'rejected')"
            ).fetchone()
        finished = int(row["n"] or 0)
        accepted = int(row["ok"] or 0)
        if finished < 8:
            return 0.75
        return max(0.25, accepted / finished)

    def _round_up_to_seeds(self, candidates: int) -> int:
        per_config = max(1, self.settings.production.seeds_per_config)
        return ((candidates + per_config - 1) // per_config) * per_config

    def _configs_needed(self, candidates: int) -> int:
        per_config = max(1, self.settings.production.seeds_per_config)
        return max(1, (candidates + per_config - 1) // per_config)

    def _seed_for(self, connection: sqlite3.Connection, config_key: str, position: int) -> int:
        """Deterministic seed from the config identity so replays reproduce.

        A cryptographic digest is used deliberately: a polynomial hash over
        near-identical strings ("...:0", "...:1") yields consecutive outputs, and
        adjacent seeds make the model produce near-identical faces. That silently
        destroyed the eight-seeds-per-configuration premise.
        """
        base = self.database.meta(connection, "plan_seed") or "1"
        digest = hashlib.sha256(f"{base}:{config_key}:{position}".encode("utf-8")).digest()
        # Non-zero, within SDXL's accepted seed range, decorrelated from position.
        return int.from_bytes(digest[:4], "big") % (2**31 - 1) + 1
