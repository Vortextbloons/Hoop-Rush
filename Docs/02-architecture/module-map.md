# Module Map

Purpose: Route every common task to the exact directory/file that owns it, so agents edit the owner instead of duplicating logic.
Read when: Starting any task and unsure where code lives; adding a mode/feature/schema/transport; looking for tests, workers, or CLI commands.

## How to use this map

- Search the owning package with `rg` before expanding outward; read relevant code and tests before broader docs (root `AGENTS.md`).
- Scoped guides first: `apps/web/AGENTS.md`, `packages/engine/AGENTS.md`, `packages/importer/AGENTS.md`, `packages/persistence/AGENTS.md`. There is no `packages/application/AGENTS.md` or `packages/data-contracts/AGENTS.md` (verified absent) — use this map + package `README.md` files.
- Package `README.md` files exist as entry-point maps (referenced by the web, persistence, and importer guides).

## Task → where code lives

| Task | Primary location | Supporting / also check |
| --- | --- | --- |
| Add/change a mode (mechanics) | Engine: `packages/engine/src/modes/`; progression: `packages/application/src/<mode>/` (`session.ts`, `ports.ts`, `index.ts` where present) | Register in `apps/web/src/lib/modes/catalog.ts`; route + features below; data-contracts `<mode>-*.ts` schemas |
| Add/change a mode (web surface) | `apps/web/src/lib/features/<mode>/` (views, presenters, controllers, transports, runners); route `apps/web/src/routes/<mode>/+page.svelte` | Catalog `apps/web/src/lib/modes/catalog.ts`; shared UI `apps/web/src/lib/components/` |
| Change simulation rules / accounting | `packages/engine/src/sim/` (`possession.ts`, `game.ts`, `constants.ts`, `invariants.ts`, `rng.ts`, `accounting-core.ts`, `digests.ts`); domain math `packages/engine/src/domain/` | Wasm kernels `packages/engine/src/sim/wasm/` (Rust sources + generated `*-wasm.gen.ts`); rebuild via `bun scripts/sim-wasm/build.ts`. Note: the engine guide cites an archived TS loop at `src/archive/code/sim/` — that directory does not exist on disk as of this writing; `rg resolveTripWithTypeScript packages` to locate any parity reference before relying on it |
| Change league/bracket/projection math | `packages/engine/src/league/`, `src/bracket/`, `src/projection/` | `packages/engine/src/achievements/`, `src/challenge/` |
| Change a screen/feature (UI) | `apps/web/src/lib/features/<mode>/` + `apps/web/src/lib/components/` (shared) + `apps/web/src/lib/gamecast/` (neutral playback) | Check `apps/web/src/lib/components/ui/README.md` and Cap Rush (`features/cap-rush/`) as the reference league flow before adding UI |
| Change shared web helpers | `apps/web/src/lib/` flat files (`format.ts`, `ids.ts`, `data.ts`, `draft-*.ts`, `player-refs.ts`, `players/source-player-profile.ts`, `persistence.ts`, `supabase-runtime.ts`) | `apps/web/src/lib/components/ui/` primitives; `apps/web/src/lib/styles/` |
| Change a schema / version constant | `packages/data-contracts/src/<mode>-*.ts` + `versions.ts` / `<mode>-versions.ts` / `schema-primitives.ts` | Record wrappers only in `packages/persistence/src/schemas/`; loaders in `packages/data-contracts/src/loaders/` |
| Change persistence (saves) | `packages/persistence/src/repositories/<mode>.ts`; DB + stores + versions in `repositories/dexie.ts`; shared helpers `repositories/support.ts`, `repositories/save-envelope.ts` | Wiring: `apps/web/src/lib/persistence.ts` (`getPersistence()`); record schemas `packages/persistence/src/schemas/*-record.ts` |
| Change multiplayer transport/protocol | Web: `apps/web/src/lib/supabase-runtime.ts`, `apps/web/src/lib/room-transport.ts`, `apps/web/src/lib/multiplayer-membership.ts`; application: `packages/application/src/multiplayer/` + `src/<mode>-multiplayer/` | Protocol schemas `packages/data-contracts/src/multiplayer-*.ts`; deployed RPCs `supabase/migrations/` (never edit to force green) |
| Change data import / derived artifacts | TS stages `packages/importer/src/<stage>/` (`ratings`, `pools`, `positions`, `era-profile`, `freeze`, `manifest`, `opponent`, `reconstruction`, `rewrite`, `shared`); CLI `tools/cli/src/commands/import.ts` | Python acquisition `scripts/import-nba/`; regenerate, never hand-edit `apps/web/static/data/**` |
| Change player catalog data | Schemas `packages/data-contracts/src/collection*.ts`; loader `packages/data-contracts/src/loaders/collection-catalog.ts` | Packaged output `apps/web/static/data/collection/` (generated) |
| Change CLI / tooling | `tools/cli/src/` (`commands/`, `registry/`, `fixtures/`); invoked as `bun run hoop-rush <cmd>` | Root scripts `scripts/` (`verify-agent.mjs`, `clean.mjs`, `sim-wasm/build.ts`); `tools/latency-harness/` |
| Add/change workers | Entries `apps/web/src/workers/<mode>-worker.ts`; transport helpers `apps/web/src/lib/workers/one-shot-worker.ts`, `streaming-worker.ts`, `worker-protocol.ts`; per-feature runners `apps/web/src/lib/features/<mode>/*-runner.ts` | Wire schemas `packages/data-contracts/src/worker.ts` + `<mode>-worker.ts`; application job ports |
| Add tests | Co-located `*.test.ts` beside the owner (engine, application, data-contracts, persistence, web all follow this) | Fixtures `packages/test-fixtures/src/`; web fakes `apps/web/src/lib/testing/`; Supabase checks `supabase/tests/` |

## Mode inventory (verified directories)

| Mode / area | Engine | Application | Web features | Web route | Worker |
| --- | --- | --- | --- | --- | --- |
| Challenge (Classic/Sandbox) | `packages/engine/src/challenge/` | `packages/application/src/challenge/` | `apps/web/src/lib/features/challenge/` | `classic/`, `sandbox/` | `apps/web/src/workers/challenge-worker.ts` |
| Cap Rush | `packages/engine/src/modes/` (+ `achievements/cap-rush.ts`) | `packages/application/src/cap-rush/` | `apps/web/src/lib/features/cap-rush/` | `cap-rush/` | `cap-rush-worker.ts`, `cap-rush-multiplayer-worker.ts`, `league-worker.ts` |
| Cap Rush Multiplayer | engine modes | `packages/application/src/cap-rush-multiplayer/` | `apps/web/src/lib/features/cap-rush-multiplayer/` | `multiplayer/` (rooms) | `cap-rush-multiplayer-worker.ts` |
| Fixed Five | `packages/engine/src/sim/game.ts` path | `packages/application/src/fixed-five/` | `apps/web/src/lib/features/fixed-five/` | `multiplayer/` (rooms) | `fixed-five-worker.ts` |
| Havoc | `packages/engine/src/modes/havoc/core/battle-wasm.ts` | `packages/application/src/havoc/` | `apps/web/src/lib/features/havoc/` | `havoc/` | `havoc-worker.ts` |
| Havoc Multiplayer | engine modes | `packages/application/src/havoc-multiplayer/` | `apps/web/src/lib/features/havoc-multiplayer/` | `multiplayer/` (rooms) | `havoc-multiplayer-worker.ts` |
| Full Court (retired) | — (flow lives in Franchise Universe Fantasy Draft) | — | — | `full-court/` redirects to `/franchise-universe?variant=fantasy-draft` | — |
| Rewrite (retired) | `packages/engine/src/modes/rewrite/` (historical catalog source only) | — | — | `rewrite/` redirects to `/franchise-universe?variant=historical` | — |
| Multiplayer lobby/shell | — | `packages/application/src/multiplayer/` | `apps/web/src/lib/features/multiplayer/` | `multiplayer/` | per-mode workers above |
| Profile | `packages/engine/src/profile.ts` | — | `apps/web/src/lib/features/profile/` | `profile/` | — |
| Franchise Universe | `packages/engine/src/franchise-universe/` (variants: `variants/hot-seat/`, `variants/franchise/`, `variants/fantasy-draft/`; shared systems `systems/`) | `packages/application/src/franchise-universe/` | `apps/web/src/lib/features/franchise-universe/` (+ `entry/`, `variants/`) | `franchise-universe/` (redirects: `mynba/`, `hot-seat/`) | `apps/web/src/workers/universe-worker.ts` |

- Routes also include `apps/web/src/routes/roster/` (roster browser) — see `apps/web/src/lib/roster-browser.ts`.
- Full Court and Rewrite are retired standalone modes: no application sessions, web features, or workers exist for them, and Dexie v36 dropped their save stores (`fullCourt*`, `rewriteRuns`/`rewriteActive`). Their routes are redirects into Franchise Universe (Fantasy Draft / historical challenges). Rewrite's catalog generation (`bun run hoop-rush import rewrite-catalog`) remains as the historical-catalog source for Franchise Universe scenarios.
- Removed modes: Season Run (`spec/2.0`, removed 2026-10-14) and Ultimate Run/Collection mode (removed 2026-10-22) are historical — do not resurrect their UI/saves; `collection*` schemas remain the active player catalog (root `AGENTS.md`).

## Package internals (quick reference)

### `packages/data-contracts/src/`
- Schemas by domain: `cap-rush-*.ts`, `full-court-*.ts`, `havoc-*.ts`, `fixed-five-*.ts`, `collection*.ts`, `rewrite*.ts`, `league.ts`, `classic.ts`, `run.ts`, `simulation.ts`, `multiplayer-*.ts`, `worker.ts`, `command-*.ts`.
- Versions: `versions.ts`, `cap-rush-versions.ts`, `collection-versions.ts`, `fixed-five-versions.ts`, `havoc-versions.ts`, `season-versions.ts`, `cap-rush-multiplayer-versions.ts`.
- Loaders (packaged static data): `loaders/manifest.ts`, `players-index.ts`, `pool.ts`, `collection-catalog.ts`, `draft-catalog.ts`, `rewrite-catalog.ts`, `simulation.ts`, `projection-model.ts`, `verify-hash.ts`.
- Public API: `src/index.ts`. Generated types: `supabase-types.gen.ts` (never hand-edit).

### `packages/engine/src/`
- `sim/` — possession/game kernels, `rng.ts`, `constants.ts`, `invariants.ts`, `accounting-core.ts`; Wasm `sim/wasm/` (Rust) + generated `*-wasm.gen.ts`.
- `domain/` — archetypes, lineup, positions, zones, math. `league/` — schedule, playoffs, player-stats. `bracket/` — generator/schedule. `projection/` — ratings projection/ledger. `challenge/` — aggregates/commands/digests/seeds. `achievements/` + `profile.ts` — achievement math (persistence repositories only record results idempotently).
- Entry points per engine guide: `src/sim/possession.ts`, `src/sim/game.ts`, `src/challenge/seeds.ts`; Havoc/Cap Rush battles via `src/modes/havoc/core/battle-wasm.ts` → shared `src/sim/wasm/possession.rs`.

### `packages/application/src/`
- One folder per session area: `challenge/`, `cap-rush/`, `cap-rush-multiplayer/`, `fixed-five/`, `full-court/`, `havoc/`, `havoc-multiplayer/`, `multiplayer/` (shared room machinery: `command-log.ts`, `command-admission.ts`, `command-execution.ts`, `game-execution.ts`, `deadline-recovery.ts`).
- `runtime/` — seeded RNG wrapper (`seeded-rng.ts`, delegates to engine `createRng`), coalesced tasks, lazy values, session events, playback progress.
- Root `index.ts` plus per-mode subpath exports (see package `exports` map and `architecture-and-boundaries.md`); prefer the mode subpaths.

### `packages/persistence/src/`
- `repositories/` — one `<mode>.ts` per save family (`cap-rush.ts`, `fixed-five.ts`, `havoc.ts`, `havoc-multiplayer.ts`, `cap-rush-multiplayer.ts`, `profile.ts`, `franchise-universe.ts`) + `dexie.ts`, `dexie-stores.ts`, `profile-awards.ts`, `support.ts`, `save-envelope.ts`. (No `full-court.ts`/`rewrite.ts`: retired, stores dropped at Dexie v36.)
- `schemas/` — record-level envelopes only (`*-record.ts`); domain schemas stay in data-contracts.
- `testing/` + `test-setup.ts` — fake-indexeddb test support.

### `packages/importer/src/`
- Stage folders: `era-profile/`, `freeze/`, `full-court-health/`, `manifest/`, `opponent/`, `pools/`, `positions/`, `ratings/`, `reconstruction/`, `rewrite/`, `shared/` (shared manifest/JSON helpers in `shared/manifest.ts`, `src/json.ts` — reuse, don't duplicate).

### `apps/web/src/lib/`
- `features/<mode>/` — views, presenters, controllers (`*.svelte.ts`), transports/runners, composition. `components/` — shared UI (`ui/`, basketball components); `components/ui/README.md` is the UI entry point.
- `gamecast/` — neutral playback (battle selectors, feed/box folding, `GamecastBattleBox.svelte`).
- `workers/` (lib) — `one-shot-worker.ts`, `streaming-worker.ts`, `worker-protocol.ts` transport mechanics; actual worker entries in `apps/web/src/workers/`.
- Flat helpers at `lib/` root: `persistence.ts`, `supabase-runtime.ts`, `room-transport.ts`, `data.ts`, `pool-cache.ts`, `format.ts`, `ids.ts`.

### `tools/cli/src/commands/`
- Verified command files: `import.ts`, `data-validate.ts`, `data-derive.ts`, `data-coverage.ts`, `data-lineage-audit.ts`, `data-loader.ts`, `sim.ts`, `replay.ts`, `calibrate.ts`, `calibrate-ratings.ts`, `calibrate-overall.ts`, `projection.ts`, `challenge.ts`, `havoc-simulate.ts`, `havoc-audit.ts`, `cap-rush-benchmark.ts`, `benchmark.ts`, `bracket-audit.ts`, `diagnose.ts`, `mode-audit.ts`, `wire.ts`, `perf.ts`, `perf-harness.ts`, `perf-universe.ts`, and the `lab-*.ts` experiments (draft, franchise-universe + diagnostics/scenarios, free-agency, portrait-deck, progression, prospect-gen, trade, smoke).
- Run via root script: `bun run hoop-rush <command>` (e.g. `bun run hoop-rush import manifest`, `bun run hoop-rush data validate`).

## Search recipes (start here before creating anything new)

- Find the owner of a rule: `rg <symbol-or-term> packages/engine/src packages/application/src` first, then widen to web.
- Find every caller of a schema: `rg <schemaName> packages apps/web/src`.
- Find transport/runner wiring for a mode: `rg "Worker|runner|transport" apps/web/src/lib/features/<mode> apps/web/src/workers`.
- Find save tables for a mode: `rg "<mode>" packages/persistence/src/repositories/dexie.ts`, then the mode repository file.
- Find multiplayer RPC/protocol surface: `rg "rpc\(|channel\(" apps/web/src/lib/supabase-runtime.ts apps/web/src/lib/features` plus `supabase/migrations/`.
- Find packaged-data loaders: `rg "<artifact>" packages/data-contracts/src/loaders apps/web/src/lib/data.ts`.
- Find CLI entry for a data operation: list `tools/cli/src/commands/` and `rg "<verb>" tools/cli/src/registry`.

## Per-area entry points (verified files)

- Engine sim: `packages/engine/src/sim/possession.ts`, `game.ts`, `rng.ts`, `constants.ts`, `invariants.ts`; challenge seeds `packages/engine/src/challenge/seeds.ts`; battle path `packages/engine/src/modes/havoc/core/battle-wasm.ts`.
- Application sessions: `packages/application/src/challenge/session.ts`, `cap-rush/session.ts`, `havoc/session.ts`, `fixed-five/session.ts` (check the folder for exact files); shared room machinery in `packages/application/src/multiplayer/`.
- Web bootstrap: `apps/web/src/lib/persistence.ts` (`getPersistence()`), `apps/web/src/lib/supabase-runtime.ts`, `apps/web/src/lib/modes/catalog.ts`, `apps/web/src/lib/data.ts`.
- Persistence DB definition: `packages/persistence/src/repositories/dexie.ts` (store sets per Dexie version in `dexie-stores.ts`, currently through v37).
- Importer shared helpers: `packages/importer/src/shared/manifest.ts`, `packages/importer/src/json.ts`, `packages/importer/src/config.ts`, `data-version.ts`.
- CLI registry/commands: `tools/cli/src/commands/` + `tools/cli/src/registry/`; benchmarks `tools/cli/benchmarks/cap-rush/`.

## Conventions to preserve

- Extend the closest shipped flow (start with Cap Rush for league-mode screens) before creating new components/helpers.
- Tests co-locate with owners; prefer extending an existing test at the owning layer (`bun test <path>`).
- Generated surfaces — NEVER hand-edit: `apps/web/static/data/**`, `packages/engine/src/sim/wasm/*-wasm.gen.ts`, `packages/data-contracts/src/supabase-types.gen.ts`, `supabase/migrations/**`. Regenerate via CLI/build scripts instead.
- Root and scoped `AGENTS.md` files and this map belong in Git. Other `Docs/` and `spec/` files are optional local references (root `AGENTS.md`).

## Worked routing examples

- "Change how Franchise Universe advances a season" → application `packages/application/src/franchise-universe/` (progression/checkpoint rules), then persistence `packages/persistence/src/repositories/franchise-universe.ts` (atomic slot commit, revision compare-and-swap), then web `apps/web/src/lib/features/franchise-universe/` + `apps/web/src/workers/universe-worker.ts` (transport/UI only). (Standalone Full Court is retired; do not route Full Court work here.)
- "Fix a Cap Rush multiplayer auction bug" → session/logic in `packages/application/src/cap-rush-multiplayer/`, shared room machinery in `packages/application/src/multiplayer/`, protocol schemas in `packages/data-contracts/src/cap-rush-multiplayer*.ts`, views/transport in `apps/web/src/lib/features/cap-rush-multiplayer/`. Do not change pinned RPC names in `*-transport.test.ts`.
- "Change a possession outcome weight" → engine only: `packages/engine/src/sim/constants.ts` / `possession.ts` (+ Wasm kernel if mirrored there), then seeded accounting/determinism tests and calibration via CLI (`bun run hoop-rush calibrate`, `sim`, `replay` commands in `tools/cli/src/commands/`).
- "Add a new derived data artifact" → importer stage under `packages/importer/src/<stage>/`, CLI wiring in `tools/cli/src/commands/import.ts`, schema in `packages/data-contracts/src/`, loader in `packages/data-contracts/src/loaders/`, regenerate + `bun run hoop-rush data validate`.
- "Rename/change a saved field" → schema in `packages/data-contracts/src/`, version constant bump (`versions.ts` or mode `*-versions.ts`), record wrapper in `packages/persistence/src/schemas/`, repository read/write in `packages/persistence/src/repositories/`, migration decision in `dexie.ts` (read the persistence guide first).

## Verify (real commands)

- Focused: `bun test <path>`; package suites: `bun run --filter @hoop-rush/engine test:run` (same `test:run` script exists on application, data-contracts, persistence, importer, test-fixtures, web, cli).
- Cross-package: `bun run verify` (root). Typecheck web: `bun run --filter @hoop-rush/web check`.
- After regenerating data artifacts: `bun run hoop-rush import manifest` then `bun run hoop-rush data validate` (importer guide).
- Python acquisition (`scripts/import-nba/`): no dedicated test runner and no `test:import-nba` root script; validate by regenerating artifacts and running `bun run hoop-rush data validate`.
- Watch loops for manual dev: `bun run test:watch:engine`, `bun run check:watch:web` (root scripts; there is no `test:watch:web`).
- Formatting/lint only: `bun run fix` once, then `bun run verify` (root `AGENTS.md` anti-loop rules — verify once, do not re-run passing checks).
- CI reference: `.github/workflows/verify.yml` runs `verify:ci` + build on PRs/main (root `AGENTS.md`); consult `Docs/09-testing-and-operations/ci-build-and-deploy.md` when changing CI itself (guides cite an older `Docs/operations/ci-cd.md` path, superseded locally by that file).
- If a check fails twice on the same issue, stop retrying variations: diagnose from code, make one clean fix, or report the exact blocker.
- Honest reporting: state only checks actually run, note gaps/blockers, and summarize proactive polish included.
- This map is a routing aid, not authority: code and version constants override it when they disagree.
