# Module Map

Purpose: Route every common task to the exact directory/file that owns it, so agents edit the owner instead of duplicating logic.
Read when: Starting any task and unsure where code lives; adding a mode/feature/schema/transport; looking for tests, workers, or CLI commands.

`main` is **Hoop Rush: Universe** (`apps/universe`, `@hoop-rush/universe`). The
Legacy edition is preserved on the `legacy` branch; do not port its systems
(cap-budget draft mode, multiplayer rooms, fixed-five duels) into Universe.

## How to use this map

- Search the owning package with `rg` before expanding outward; read relevant code and tests before broader docs (root `AGENTS.md`).
- Scoped guides first: `apps/universe/AGENTS.md`, `packages/engine/AGENTS.md`, `packages/importer/AGENTS.md`, `packages/persistence/AGENTS.md`. There is no `packages/application/AGENTS.md` or `packages/data-contracts/AGENTS.md` — use this map + package `README.md` files.
- Package `README.md` files exist as entry-point maps (referenced by the app, persistence, and importer guides).

## Task → where code lives

| Task | Primary location | Supporting / also check |
| --- | --- | --- |
| Add/change a mode (mechanics) | Engine: `packages/engine/src/modes/` (havoc core, classic draft), `packages/engine/src/universe/` (edition arcade league), `packages/engine/src/franchise-universe/` (full-roster league); progression: `packages/application/src/universe/` (arcade session) or `src/franchise-universe/` (full-roster session) | Register in `apps/universe/src/lib/modes/catalog.ts`; route + features below; data-contracts schemas |
| Add/change a mode (web surface) | `apps/universe/src/lib/features/<mode>/` (views, presenters, controllers, transports); route `apps/universe/src/routes/<mode>/+page.svelte` | Catalog `apps/universe/src/lib/modes/catalog.ts`; shared UI `apps/universe/src/lib/components/` |
| Change simulation rules / accounting | `packages/engine/src/sim/` (`possession.ts`, `game.ts`, `constants.ts`, `invariants.ts`, `rng.ts`, `accounting-core.ts`, `digests.ts`); domain math `packages/engine/src/domain/` | Wasm kernels `packages/engine/src/sim/wasm/` (Rust sources + generated `*-wasm.gen.ts`); rebuild via `bun scripts/sim-wasm/build.ts` |
| Change league/bracket/projection math | `packages/engine/src/league/`, `src/bracket/`, `src/projection/` | `packages/engine/src/league-game/` (full-court game kernel), `src/challenge/seeds.ts` (seed derivation) |
| Change a screen/feature (UI) | `apps/universe/src/lib/features/<mode>/` + `apps/universe/src/lib/components/` (shared) | Inspect the closest shipped screen in `apps/universe/src/lib/features/` before adding UI |
| Change shared web helpers | `apps/universe/src/lib/` flat files (`format.ts`, `data.ts`, `edition.ts`, `persistence.ts`) | `apps/universe/src/lib/components/ui/` primitives |
| Change a schema / version constant | `packages/data-contracts/src/<domain>.ts` + `versions.ts` / `<domain>-versions.ts` / `schema-primitives.ts` | Record wrappers only in `packages/persistence/src/schemas/`; loaders in `packages/data-contracts/src/loaders/` |
| Change persistence (saves) | `packages/persistence/src/repositories/universe-edition.ts` (the one edition repository + `UniverseEditionDatabase`); schemas `src/schemas/universe-edition-record.ts`; shared helpers `repositories/support.ts`, `repositories/save-envelope.ts` | Wiring: `apps/universe/src/lib/persistence.ts` (`getUniversePersistence()`); fresh database `hoop-rush-universe-v1` |
| Change data import / derived artifacts | TS stages `packages/importer/src/<stage>/`; CLI `tools/cli/src/commands/import.ts` | Python acquisition `scripts/import-nba/`; curated packaged assets live in `apps/universe/assets/data/` (regenerate, never hand-edit) |
| Change player catalog data | Schemas `packages/data-contracts/src/season-draft-catalog.ts`, `player-season.ts` (face index); loaders `packages/data-contracts/src/loaders/` | Packaged output `apps/universe/assets/data/` (`draft-catalog.json`, `face-index.json`, `era-sim/`, `franchise-universe/catalog.json`) |
| Change CLI / tooling | `tools/cli/src/` (`commands/`, `registry/`, `fixtures/`); invoked as `bun run hoop-rush <cmd>` | Root scripts `scripts/` (`verify-agent.mjs`, `clean.mjs`, `sim-wasm/build.ts`) |
| Add/change workers | Entries `apps/universe/src/workers/arcade-worker.ts`, `franchise-worker.ts`; cores `apps/universe/src/lib/universe/arcade-worker-core.ts`, `apps/universe/src/lib/franchise/franchise-worker-core.ts`; transports in `lib/universe/`, `lib/franchise/` | Wire schemas `packages/data-contracts/src/universe-worker.ts`, `universe-edition-*.ts`; application ports |
| Add tests | Co-located `*.test.ts` beside the owner (engine, application, persistence, app all follow this) | Fixtures `packages/test-fixtures/src/` |

## Mode inventory (verified directories)

One shared Universe platform (`apps/universe`, mode registry in
`src/lib/modes/catalog.ts`), one league contract: 30 teams, 82-game season,
1 user team + 29 CPU (1,230 games = 82 user + 1,148 CPU precompute, 41H/41A,
82 rounds × 15). All four primary modes are playable end to end. Arcade
precompute runs during the draft off a serial queue (dedicated worker/token,
cancel/retry/reload, inline lock fallback); Franchise/Rebuild are
live-simulated full-roster state. `league.playoffTeamsPerConference` is
fixed/preset-locked at 8 (standard 16-team bracket) — generic sizes
unsupported. Rules: typed registry/presets/snapshots (stable IDs); nine
legacy settings map into effective full-roster snapshots, persisted and
reconciled on load; Rebuild locks enforced.

| Mode / area | Engine | Application | Web features | Web route | Worker |
| --- | --- | --- | --- | --- | --- |
| Franchise Universe (full-roster) | `packages/engine/src/franchise-universe/` + `league-game/` | `packages/application/src/franchise-universe/` | `apps/universe/src/lib/features/franchise/`, `lib/franchise/` | `franchise-universe/` | `apps/universe/src/workers/franchise-worker.ts` |
| Rebuild Rush (full-roster scenario) | franchise-universe `variants/rebuild-rush/` | `packages/application/src/franchise-universe/` | `apps/universe/src/lib/features/rebuild/` | `rebuild-rush/` | franchise worker |
| Classic (edition arcade) | `packages/engine/src/universe/` + `modes/classic/draft.ts` | `packages/application/src/universe/` | `apps/universe/src/lib/features/classic/`, `arcade/` | `classic/` | `apps/universe/src/workers/arcade-worker.ts` |
| Sandbox (edition arcade) | `packages/engine/src/universe/` | `packages/application/src/universe/` | `apps/universe/src/lib/features/sandbox/`, `arcade/` | `sandbox/` | arcade worker |
| Hoop Havoc (edition arcade) | `packages/engine/src/universe/havoc.ts` + `modes/havoc/` core | `packages/application/src/universe/` | `apps/universe/src/lib/features/havoc/`, `arcade/` | `havoc/` | arcade worker |

- Retired Legacy modes (cap-budget draft, fixed-five, multiplayer rooms,
  standalone Full Court/Rewrite, challenge runs) exist only on the `legacy`
  branch; their packages, schemas, sessions, and saves were pruned from
  `main`. The full-court *game kernel* (`league-game/`, `full-court-*.ts`
  schemas except achievements) is technical infrastructure the full-roster
  league game still runs on — keep it.
- Saves/history screens: `apps/universe/src/routes/saves/`, `history/`
  (read through the edition repository; never load full states to list).
  Persistence: stripped run header (~655 KB) + normalized `leagueGames` rows
  (CPU 1,148, user 82, playoff 82; Havoc baseline `hb-` rows, scope
  `havoc-baseline`); rule/game/precompute digests verified on
  load/create/save; duplicate storage IDs rejected; scenario records atomic
  in save transactions, surviving slot delete. Branch/duplicate saves
  unsupported.
- Playback: `apps/universe/src/lib/components/basketball/GamePlayback.svelte`
  + `game-playback.ts` pure adapters (recorded period timelines for
  Classic/Sandbox; transient recorded tape trips for Franchise replays;
  Havoc battle playback honestly unavailable; never resimulate/invent).
- Benchmarks: `bun scripts/bench-universe.mjs` (see
  [universe-edition.md](universe-edition.md) Performance).

## Package internals (quick reference)

### `packages/data-contracts/src/`
- Schemas by domain: `universe*.ts` (full-roster state/commands/worker),
  `universe-edition-*.ts` (edition arcade), `havoc-*.ts`, `full-court-*.ts`
  (game kernel: game/tape/health/league/season tapes), `classic.ts`,
  `franchise.ts`, `trade.ts`, `offseason.ts`, `league*.ts`, `simulation.ts`,
  `season-draft-catalog.ts`, `manifest.ts`, `player-season.ts` (face index).
- Versions: `versions.ts`, `season-versions.ts`, `havoc-versions.ts`,
  `universe-versions.ts` (internal).
- Loaders (packaged static data): `loaders/manifest.ts`, `players-index.ts`,
  `draft-catalog.ts`, `simulation.ts`, `verify-hash.ts`, `load-json.ts`.
- Public API: `src/index.ts` (generated barrel — run `bun run barrels`).

### `packages/engine/src/`
- `sim/` — possession/game kernels, `rng.ts`, `constants.ts`, `invariants.ts`, `accounting-core.ts`; Wasm `sim/wasm/` (Rust) + generated `*-wasm.gen.ts`.
- `domain/` — archetypes, lineup, positions, zones, math. `league/` — schedule, playoffs, standings, rotation, health, season. `bracket/` — generator/schedule. `projection/` — ratings projection/ledger. `challenge/seeds.ts` — seed derivation only.
- `modes/` — `havoc/` core (catalog, offers, draft commands, game, opponents, mutations, digests, aggregate), `classic/draft.ts`; `shared/salary.ts` (salary curve used by trade valuation).
- `universe/` — edition arcade league (rules, schedule, playoffs, game, havoc adapter, arcade run creation).
- `franchise-universe/` — full-roster league (phases, offseason, trade, progression); `league-game/` — full-court game runtime.

### `packages/application/src/`
- `franchise-universe/` — full-roster session (`UniverseSession`) + ports/contract.
- `universe/` — edition arcade session (`UniverseArcadeSession`), ports, and
  the full-roster rules-snapshot bridge helpers.
- `runtime/` — seeded RNG wrapper, coalesced tasks, lazy values, session events, playback progress, mode-kit.
- Root `index.ts` (generated barrel) plus subpath exports `./franchise-universe`, `./universe` (see package `exports` map).

### `packages/persistence/src/`
- `repositories/universe-edition.ts` — `DexieUniverseEditionRepository` +
  `UniverseEditionDatabase` (`hoop-rush-universe-v1`); `support.ts` (parse
  helpers), `save-envelope.ts` (save errors/classification).
- `schemas/universe-edition-record.ts` — edition record schemas (runs,
  summaries, history, scenario records, slot names).

### `packages/importer/src/`
- Stage folders: `era-profile/`, `freeze/`, `full-court-health/`, `manifest/`, `opponent/`, `pools/`, `positions/`, `ratings/`, `reconstruction/`, `shared/` (shared manifest/JSON helpers in `shared/manifest.ts`, `src/json.ts` — reuse, don't duplicate).

### `apps/universe/src/lib/`
- `features/<mode>/` — views, presenters, controllers (`*.svelte.ts`), transports, composition. `components/` — shared UI (`ui/`, basketball components).
- `universe/` — arcade worker protocol/core/transport; `franchise/` — full-roster repository adapter, session wiring, worker core/transport/queries.
- Flat helpers at `lib/` root: `persistence.ts` (edition DB singleton), `data.ts` (validated asset loaders), `edition.ts`, `format.ts`.

### `tools/cli/src/commands/`
- Command files: `import.ts`, `data-validate.ts` (curated Universe asset set), `data-derive.ts`, `data-coverage.ts`, `data-lineage-audit.ts`, `data-loader.ts`, `sim.ts`, `diagnose.ts`, `replay.ts`, `calibrate-overall.ts`, `calibrate-league.ts`, `havoc-simulate.ts`, `havoc-audit.ts`, `perf-universe.ts`, `perf-harness.ts`, and the `lab-*.ts` experiments (draft, franchise-universe + diagnostics/scenarios, free-agency, dynamics, trade, smoke, universe-stress).
- Run via root script: `bun run hoop-rush <command>` (e.g. `bun run hoop-rush data validate`).

## Search recipes (start here before creating anything new)

- Find the owner of a rule: `rg <symbol-or-term> packages/engine/src packages/application/src` first, then widen to the app.
- Find every caller of a schema: `rg <schemaName> packages apps/universe/src`.
- Find transport/runner wiring for a mode: `rg "Worker|transport" apps/universe/src/lib/features/<mode> apps/universe/src/workers`.
- Find save layout: `packages/persistence/src/repositories/universe-edition.ts` + `src/schemas/universe-edition-record.ts`.
- Find packaged-data loaders: `rg "<artifact>" packages/data-contracts/src/loaders apps/universe/src/lib/data.ts`.
- Find CLI entry for a data operation: list `tools/cli/src/commands/` and `rg "<verb>" tools/cli/src/registry`.

## Per-area entry points (verified files)

- Engine sim: `packages/engine/src/sim/possession.ts`, `game.ts`, `rng.ts`, `constants.ts`, `invariants.ts`; challenge seeds `packages/engine/src/challenge/seeds.ts`; havoc battle path `packages/engine/src/modes/havoc/game.ts` → shared `src/sim/wasm/possession.rs`.
- Application sessions: `packages/application/src/universe/arcade-session.ts`, `packages/application/src/franchise-universe/session.ts`; shared primitives in `packages/application/src/runtime/`.
- App bootstrap: `apps/universe/src/lib/persistence.ts` (`getUniversePersistence()`), `apps/universe/src/lib/modes/catalog.ts`, `apps/universe/src/lib/data.ts`.
- Persistence DB definition: `DexieUniverseEditionRepository` / `UniverseEditionDatabase` in `packages/persistence/src/repositories/universe-edition.ts`.
- Importer shared helpers: `packages/importer/src/shared/manifest.ts`, `packages/importer/src/json.ts`, `packages/importer/src/config.ts`, `data-version.ts`.
- CLI registry/commands: `tools/cli/src/commands/` + `tools/cli/src/registry/`.

## Conventions to preserve

- Extend the closest shipped flow in `apps/universe/src/lib/features/` before creating new components/helpers.
- Tests co-locate with owners; prefer extending an existing test at the owning layer (`bun test <path>`).
- Generated surfaces — NEVER hand-edit: `apps/universe/assets/data/**` (regenerate via importer/CLI), `packages/engine/src/sim/wasm/*-wasm.gen.ts`. Regenerate via CLI/build scripts instead.
- Root and scoped `AGENTS.md` files and this map belong in Git. Other `Docs/` and `spec/` files are optional local references (root `AGENTS.md`).

## Worked routing examples

- "Change how Franchise Universe advances a season" → application `packages/application/src/franchise-universe/` (progression/checkpoint rules), then persistence edition repository (`saveFullRosterRun` atomic commit, revision compare-and-swap), then app `apps/universe/src/lib/franchise/` + `apps/universe/src/workers/franchise-worker.ts` (transport/UI only). The standalone Full Court mode is retired; its game kernel serves this flow.
- "Change a possession outcome weight" → engine only: `packages/engine/src/sim/constants.ts` / `possession.ts` (+ Wasm kernel if mirrored there), then seeded accounting/determinism tests and calibration via CLI (`calibrate league`, `sim`, `replay` commands in `tools/cli/src/commands/`).
- "Add a new derived data artifact" → importer stage under `packages/importer/src/<stage>/`, CLI wiring in `tools/cli/src/commands/import.ts`, schema in `packages/data-contracts/src/`, loader in `packages/data-contracts/src/loaders/`, regenerate + `bun run hoop-rush data validate`.
- "Rename/change a saved field" → schema in `packages/data-contracts/src/`, version constant bump, record wrapper in `packages/persistence/src/schemas/universe-edition-record.ts`, repository read/write in `universe-edition.ts` (read the persistence guide first). Fresh saves only: no migrations from Legacy databases.

## Verify (real commands)

- Focused: `bun test <path>`; package suites: `bun run --filter @hoop-rush/engine test:run` (same `test:run` script exists on engine and cli; application/persistence/data-contracts tests run via `bun test <path>` / root `verify`).
- Cross-package: `bun run verify` (root). Typecheck app: `bun run --filter @hoop-rush/universe check`.
- After regenerating data artifacts: `bun run hoop-rush data validate`.
- Python acquisition (`scripts/import-nba/`): no dedicated test runner; validate by regenerating artifacts and running `bun run hoop-rush data validate`.
- Watch loops for manual dev: `bun run test:watch:engine`, `bun run check:watch:universe` (root scripts).
- Formatting/lint only: `bun run fix` once, then `bun run verify` (root `AGENTS.md` anti-loop rules — verify once, do not re-run passing checks).
- CI reference: `.github/workflows/verify.yml` runs `verify:ci` (21/21 PASS
  at final-docs time) + build on PRs/main, and no longer runs `test:slow`;
  the perf workflow runs perf universe (root `AGENTS.md`).
- If a check fails twice on the same issue, stop retrying variations: diagnose from code, make one clean fix, or report the exact blocker.
- Honest reporting: state only checks actually run, note gaps/blockers, and summarize proactive polish included.
- This map is a routing aid, not authority: code and version constants override it when they disagree.
