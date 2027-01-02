# Repo scripts (root tooling)

Root-level harnesses and generators, invoked through the root `package.json` scripts. This file is the index; each script's header comment is the detailed reference.

## Shared agent work

See [coordination and recovery](agent/README.md) for `bun run agent`, assignment checks
(`bun run verify --task=RUN/TASK`) and independent acceptance (`bun run verify --integration=RUN`).
Run `bun run test:agent` for the tooling tests.

## Verify harness — `verify-agent.mjs`

The agent/CI gate. Default run scopes format and tests to packages changed versus `--base=<ref>` (default `origin/main`, falling back to `HEAD`); `--all` runs everything.

```bash
bun run verify            # changed-package scoped check + lint + tests (agent gate)
bun run verify:fast       # --fast: reduced set for quick passes
bun run verify:ci         # --all --json: full static + full test suite (what CI runs)
bun run verify --plan     # read-only plan: affected packages, agent tests, check/test scopes; runs nothing
bun run clean             # wipe stale caches, then re-run verify
```

Flags (see header of `verify-agent.mjs`): `--all`, `--fast`, `--plan`, `--fresh`, `--fix` (write formatting instead of checking), `--type-lint` / `--full`, `--pkg=<name,...>`, `--base=<ref>`, `--json [path]` (default report at repo-root `.verify-report.json`), `--build` (opt-in `apps/universe` production build; CI has a separate build job). `--plan` reuses selection with `--all` / `--fast` / `--pkg` / `--base` / `--build`, prints direct vs dependent packages and the exact commands without running checks or writing files, and rejects `--fix`, `--fresh`, `--json`, `--task` and `--integration`. The harness also check-fails stale generated barrels. Audit the harness itself with `bun run hoop-rush perf harness`.

## Generators and maintenance

| Script | Run via | What it does |
| --- | --- | --- |
| `generate-barrels.mjs` | `bun run barrels` / `barrels:check` | Regenerates package barrel `index.ts` files from the exports map; `--check` fails if stale. Regenerate instead of hand-editing barrels. |
| `clean.mjs` | `bun run clean` | Removes stale workspace caches/reports so a fresh `verify` is trustworthy. |
| `annotate-markers.mjs` | `bun scripts/annotate-markers.mjs` (`--recheck` to re-probe) | Refreshes packaged-pool headshot availability markers from `.raw_nba_cache/nba_headshot_status.json`; transient failures never overwrite an existing flag. See `scripts/import-nba/README.md`. |
| `perf-dashboard.mjs` | `bun scripts/perf-dashboard.mjs` | Renders `perf-dashboard.html` from the committed `perf-baseline*.json` / `perf-universe-baseline.json` files at the repo root. Legacy Cap Rush and multiplayer-latency sections are retired with the Legacy edition. |
| `bench-universe.mjs` | `bun scripts/bench-universe.mjs` (`--samples N` for warm samples, default 3) | Reproducible performance benchmark for Hoop Rush Universe (five-player arcade) on the real packaged catalog + `2010s` era profile with fixed seeds: league creation, sandbox draft, 1148-game CPU precompute, lock, time to first result, 82-round season, playoffs, summary/projection, sequential 1230-game comparison, state/row sizes, Dexie persistence over fake-indexeddb, and a structured-clone worker proxy. Prints one JSON report; see the script header for caveats. |
| `import-fictional-faces.py` | `bun scripts/import-fictional-faces.py` | Legacy-only tooling: builds the fictional portrait deck under the old `apps/web/static/portraits/` (deleted from `main`, preserved on `legacy`). Do not run it for the Universe edition, which stages portraits from `apps/universe/assets/`. |
| `sim-wasm/` | see its README | Rust/Wasm kernel build (`build.ts`) and possession-layout generation. Own README: [`sim-wasm/README.md`](sim-wasm/README.md). |

## Rules

- Root scripts are the shared entry points; package code should call these (via the root `package.json` scripts) instead of re-implementing harness logic per package.
- Generated outputs are committed where the script header says so (barrels, Wasm modules, perf baselines); never hand-edit their output.
- Python acquisition scripts live separately in [`scripts/import-nba/`](import-nba/README.md) — fetching stays there, derivation stays in `@hoop-rush/importer`.
