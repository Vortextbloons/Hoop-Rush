# Hot Seat historical scenarios

Pure, browser/worker-consumable scenario data and initialization for Hot Seat.
No file or network access here: callers inject a parsed historical catalog.

## Scenario ids (header.scenarioId contract)

`okc-2012`, `bkn-2013`, `sas-2023`, `det-2023` — these strings are the
`header.scenarioId` values. The header schema carries the field as
optional; `withHeaderScenarioId` attaches it after creation and
revalidates (see `initialize.ts`). `phi-2013` (The Process) is retired:
it remains in the save-carried id union, mandate alignment, scenario
rules, and era-economics map so existing saves keep validating and
scoring, but it is no longer startable (Rebuild Rush ids are the startable
catalog; legacy ids remain for replay/save compatibility). Historical Hot
Seat scenarios are retired from new-game selection. (`UNIVERSE_STARTABLE_SCENARIO_IDS`
in data-contracts gates setup validation; the engine list
`HOT_SEAT_SCENARIO_IDS` in `types.ts` is the startable list).

| id | season | user team | mandate | binding goal |
| --- | --- | --- | --- | --- |
| `okc-2012` | 2012-13 | thunder | win-titles x2 | 2 championships |
| `bkn-2013` | 2013-14 | nets | reach-finals | NBA Finals |
| `sas-2023` | 2023-24 | spurs | win-playoff-series x1 | 1 playoff series win |
| `det-2023` | 2023-24 | pistons | win-playoff-series x1 | 1 playoff series win (custom roster) |

Mandate labels state the binding goal (keep the trio and win two
titles, reach the Finals, keep Wemby and win a series, win a series
from a 40-overall roster) — these are mandatory objectives, not optional
extras. Scoring ownership sits with the schema/rules layer
(`scenario-rules.ts`), which supplies the runtime labels and
requirements; these definition mandates are the initialization
defaults and carry the same intent. The retired `phi-2013` rule and
mandate alignment are retained for legacy saves only.

## APIs

```ts
import {
  HOT_SEAT_SCENARIOS, hotSeatScenarioDefinition, createHotSeatScenarioState,
  buildHistoricalDraftClass, historicalCatalogFromRewrite,
  historicalCatalogFromDraftCatalog, withHeaderScenarioId,
} from './scenarios/index.ts'; // re-exported by the hot-seat barrel (../index.ts)
```

- `hotSeatScenarioDefinition(id)` — definition or throw.
- `createHotSeatScenarioState({ scenarioId, runId, catalog, runSeed, nowIso })`
  — builds `UniverseState` via existing `createUniverseState`, applies roster
  moves (Harden-to-OKC divergence, Turner/Hawes/Terry opening-night fixes),
  trims rosters to the Hot Seat 12-player max while force-keeping featured
  and contract-spec players, applies pick obligations/swaps to
  `draftAssets`, attaches `header.scenarioId` when the schema allows, and
  schema-validates the result. Throws listing available seasons when the
  catalog lacks the scenario season. When a definition carries
  `customUserRoster`, initialization instead discards the user franchise's
  catalog roster after the league build and installs
  `buildScenarioCustomUserRoster` output (below); the rest of the league
  stays historical.
- `buildHistoricalDraftClass({ catalog, draftYear, runSeed, excludePlayerIds?, classSize? })`
  — pure adapter returning `{ draftYear, classSeed, prospects, realCount,
  syntheticCount }`. Real members are players in the rookie season whose
  `draftYear` matches, ordered by real `draftPick`, with seeded alternate
  development (overall ±3, per-rating ±3, seeded floor/ceiling). Shortfall
  to 60 fills with `createUniverseProspect` under the draft phase's existing
  class/profile seeds. Prospect ids are normalized to the existing
  `hs-<year>-pNNN` scheme in board order. The draft phase
  (`phases/draft.ts`) calls this from `generateUniverseProspects` when a
  historical catalog is supplied, keyed by the existing draft class seed
  and passing `state.players` ids as `excludePlayerIds`; runs without a
  catalog keep the synthetic generator.
- `buildScenarioCustomUserRoster({ definition, runSeed, takenNames? })`
  — the custom-scenario lever behind `det-2023`: seeded synthetic
  veterans at `customUserRoster.overallTarget` (~±3 summary) filling
  `rosterSize` slots across all five positions on one-year
  veteran-minimum contracts. Featured names lead the roster when they
  clear the league's taken names; the rest draw from the shared
  synthetic name pools probing clear of `takenNames`. A custom scenario
  is therefore a definition plus this builder — no new catalog data,
  because the rest of the league still comes from the season catalog.
- Catalog adapters: `historicalCatalogFromRewrite(RewriteCatalog)` (exact
  for 2023-24 Spurs, nearest league otherwise; draftYear only for rookies)
  and `historicalCatalogFromDraftCatalog(SeasonDraftCatalog)` (fallback
  only: no ages/draftYears, pool subsets).
- Boundary parser: `parseUniverseHistoricalCatalog(value: unknown)` —
  use for CLI/worker/fetched JSON. Validates structure with the shared
  season-draft-candidate schema, season/franchise ownership, and
  duplicate seasons/players, with path-tagged errors.
- Economics: `universeSimulationDollars(amount, scenarioId?)` and
  `historicalDisplayDollars(amount, scenarioId?)` (reversible to $100k
  rounding), plus `hotSeatScenarioDollarsScale` and opening-cap helpers.

## Data sources and approximations (disclosed)

- Ratings/tendencies/ages/draft years: generated
  `apps/universe/assets/data/franchise-universe/catalog.json` via
  `packages/importer/src/franchise-universe/catalog.ts` from local raw NBA data
  (`raw-data/nba/<season>`), mirroring the Rewrite candidate derivation.
  Seasons: 1960-61..2026-27 (every packaged raw season). Never hand-edited.
- Raw salaries in source data are overall-band placeholders (e.g. every
  star shows $55M), so they are ignored. Core contracts are researched
  figures per scenario (star deals, rookie-scale years, expirings);
  remaining players use the deterministic cap-share estimator in
  `historical-contract.ts` (steeper rating curve, age/role/minutes,
  max tiers, pick-based rookie scale, varied lengths/options) and are
  marked `contractSource: 'estimated'`. Researched deals are marked
  `'researched'`.
- Raw draft years are absent before 1999-00. For that era the importer
  infers `draftYear` from a player's first catalog appearance (picks stay
  null), so older saves get real future draft-class members instead of
  entirely synthetic classes.
- Raw rosters assign traded players to their final team. User-team
  opening-night corrections are explicit roster moves (Harden to OKC and
  Martin/Brewer out; Turner/Hawes to PHI; Terry to BKN and Thornton out).
  Other teams keep final-assignment rosters.
- Historical names corrected where raw metadata is anachronistic:
  2012-13 New Orleans Hornets and Charlotte Bobcats.
- Late-debut rookies are corrected, not dropped: Noel (2013 #6), Embiid
  (2014 #3) and Simmons (2016 #1) carry `draftYear = 0` in their redshirt
  raw seasons and are fixed in the importer; Saric (2014 #12) debuts two
  years late with a correct field. The engine adapter also applies the
  same overrides by name and searches every catalog season, using the
  earliest version with age regressed to draft age. Synthetic fill names
  are kept clear of every real catalog identity.
- Pick obligations are the modeled subset in force at opening night for
  the user franchise and its famous counterparties; protections collapse
  to the schema bands (`unprotected`/`top-3`/`lottery`). There is no
  randomized debt in historical scenarios: initialization resets every
  baseline pick to its original team unprotected, then applies only the
  modeled obligations. The 2027 class (SAS year 4) has no raw season and
  is fully synthetic-seeded.
- Rosters trim to Hot Seat max 12 by minutes (featured/spec players
  protected), matching existing draft-graduation roster behavior.
- `det-2023` (Start With Nothing) is fully custom on the user side: the
  real 2023-24 Pistons are discarded for twelve seeded synthetic
  veterans at ~40 overall (featured: Eddie Brickman, Tommy Vance, Ray
  Kowalski, Hank Delaney) on expiring veteran minimums, with every own
  pick unprotected and no modeled debts. The mandate (win a playoff
  series in four years, two-season rebuilding grace) mirrors the
  retired Process ramp, hardened for a worse starting roster.

### Regenerating and verifying the packaged catalog

Regenerate from the repo root (writes only
`apps/universe/assets/data/franchise-universe/catalog.json`; identical bytes are left
untouched, and the summary prints seasons, players, byte length, sha256,
and the source provenance):

```text
bun run --filter @hoop-rush/importer gen-franchise-universe-catalog
```

This runs `packages/importer/src/franchise-universe/catalog.ts` directly. It is
deliberately a dedicated importer script rather than part of the shared
import pipeline: the catalog is not registered in `manifest.json`, so no
`import manifest` step is needed for this file alone. Regeneration
requires every source and aborts listing all missing files instead of
emitting a partial catalog:

- packaged `manifest.json` and `draft-catalog.json` under
  `apps/universe/assets/data` (override with `HOOP_RUSH_PUBLIC_DATA`);
- `raw-data/nba/<season>/{roster,teams}.json` for each catalog season
  plus the prior season's `roster.json` where it exists (rookie detection
  compares against it; the earliest season has no prior file; override
  with `HOOP_RUSH_NBA_ROOT`).
- Historical team names/abbreviations come from `franchiseLineage` in
  the packaged manifest, so old seasons use their era identities (for
  example St. Louis Hawks, Washington Bullets).

The build returns provenance — the manifest `dataVersion` plus sha256
hashes of the manifest, the draft catalog, and each season's roster,
teams, and prior-roster files — so a regenerated catalog can be tied to
the exact inputs that produced it. The catalog's `dataVersion` is copied
from the packaged manifest, never invented locally.

Verifying the packaged catalog does not need the raw sources:

```text
bun test packages/importer/src/hot-seat/catalog.test.ts
```

The packaged catalog checks the committed JSON directly (schema and
catalog versions, `dataVersion` against the packaged manifest, the 67
seasons, unique well-formed rosters, era-specific team names, and the
rookie-class corrections above). When
the raw sources are present, the same suite additionally rebuilds the
catalog and requires byte-for-byte equality with the packaged file and
matching provenance hashes; without them, only that deterministic
rebuild block is skipped.

## Simplified modern rule set (economics)

All historical scenarios simulate in one shared economy:
`OFFSEASON_CAP_LINE_DOLLARS` ($125M) units. Researched scenario specs
convert from actual opening-year dollars by `capLine / realOpeningCap`
(2012-13: $58.044M -> x2.153; 2013-14: $58.679M -> x2.130;
2023-24: $136.021M -> x0.919), rounded to
$100k, preserving payroll/cap ratios (2013 Nets ~1.83x cap in both
units). Estimated contracts apply cap-share directly to the same $125M
opening cap, so all eras share one modernized economy. Source specs in definitions stay in actual dollars;
`historicalDisplayDollars` converts back for presentation throughout, and
`universeSimulationDollars` is its inverse. Without a scenarioId both
helpers are identity (amounts already in simulation units).
Rookie-scale derivations from the offseason engine are already in
simulation units and are not re-scaled. Era-specific rules (2012 luxury
tax repeaters, pre-apron exceptions, differing rookie-scale percentages)
are intentionally not modeled — modern apron tiers, tools, and max
rules apply as-is, so historically over-cap cores (2013 Nets) sit above
modern aprons by design.

## Current integration

1. Exports: `modes/hot-seat/index.ts` re-exports `./scenarios/index.ts`,
   so scenario APIs are available from the hot-seat barrel.
2. Worker: the web worker (`hot-seat-worker-core`) fetches
   `static/data/franchise-universe/catalog.json`, parses it with
   `parseUniverseHistoricalCatalog`, and passes it as `catalog` to
   `createUniverseState` for `hot-seat-create-my-nba-run`. The created
   state is schema-validated and its `header.scenarioId` (values above)
   is checked against the request; `withHeaderScenarioId` post-attaches
   the id during initialization because the schema field is optional.
3. Draft flow: `generateUniverseProspects` (`phases/draft.ts`) uses
   `buildHistoricalDraftClass` when a historical catalog is supplied,
   behind the same class-seed contract; runs without one keep the
   synthetic generator.
4. Money: state contracts are in simulation units. Presentation
   surfaces (seat, history, web presenter) format salary/payroll
   figures with `historicalDisplayDollars(amount, scenarioId)`.
5. Mandate: `definition.goal` states the binding goal, and scenario
   mandate alignment in data-contracts derives the runtime
   `header.ownerMandate` from `header.scenarioId`; the overview renders
   that mandate. Both describe the same mandatory objective.

