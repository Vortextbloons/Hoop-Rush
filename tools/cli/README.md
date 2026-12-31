# @hoop-rush/cli

The developer CLI (`bun run hoop-rush <command>`) for simulation, audits,
calibration, data tools, and artifact generation. It calls the same engine,
contracts, and importer packages the web app uses. There is no second
simulation implementation.

## Structure

- `src/index.ts`: dispatch and reporting only. It resolves the command key,
  parses args through the registry, validates `--format`, and renders text or
  JSON (`report.ts`, exit codes 0/1/2).
- `src/registry/`: the typed command registry. `core.ts` owns option kinds,
  common options (`--format`, `--verbose`), arg accessors, usage errors, and
  help rendering. One module per area (`data.ts`, `sim.ts`, `calibrate.ts`,
  `havoc.ts`, `cap-rush.ts`, `projection.ts`, `import.ts`, `lab.ts`,
  `perf.ts`, `audit.ts`) declares each command's name, options, help text, and
  lazy handler loader. `index.ts` fixes the help order. Handlers are imported
  only when their command runs, so `help` and lightweight commands avoid
  loading the engine and unrelated command modules.
- `src/commands/`: the handlers and their basketball metrics. Calibration
  gates, cohort definitions, and artifact schemas stay with each command.
- `src/lab-catalog.ts`: metadata for every `lab *` command (purpose, engine
  systems exercised, output sections, smoke args, examples). `lab` validates
  registry coverage against this catalog.
- `src/gen-*.ts`: standalone generators run through package scripts
  (`gen-fixtures`, `gen-command-surface` for `src/fixtures/help.txt` +
  `command-options.json`, and `gen-collection-catalog` for the
  `static/data/collection/` player catalog artifacts), not through the command
  registry.

## Labs

`lab` is the generalized entry point for the headless experiment harnesses:

- `bun run hoop-rush lab`: catalog of all registered labs, systems exercised,
  smoke command, wiring check, and related engine harnesses (`sim`, `replay`,
  audits, `calibrate`, `perf`). Add `--verbose` or `--format json`.
- `bun run hoop-rush lab info <lab>`: full help, options, examples, and smoke
  command for one lab (`<lab>` is an id like `franchise` or a full command).
- `bun run hoop-rush lab smoke [--only draft,prospect-gen] [--jobs N]`:
  runs quick lab invocations in parallel subprocesses and prints PASS/FAIL,
  timings, first-line summaries, and failures; `--format json` emits the full
  result table.

Each `lab *` experiment has a small smoke argument set in `src/lab-catalog.ts`.
When adding a lab command, register it in `src/registry/lab.ts`, add its
catalog entry, and append it to `COMMAND_ORDER` in `src/registry/index.ts`.

Custom teams for experiments:

- `lab hot-seat --roster <path>` runs a custom Universe league from a JSON
  file (see `src/fixtures/custom-roster.example.json`): compact player specs
  (overall/position plus optional per-field ratings, tendencies, contract,
  starPatience, trajectory, potential overrides) or full `UniversePlayer`
  objects. Unlisted roster spots are filled with seeded synthetic players.
  The report ends with a per-player reactions section (mood, patience band,
  demand stage, role/minutes, promise status) and `--format json` carries it
  as `payload.playerReactions`; runs use payload `schemaVersion: 2`.
- `sim game --input <path.json>` / `sim batch --fixture <path.json>` accept a
  custom single-game fixture file instead of a catalog fixture id.

## Adding a command

1. Add the handler in `src/commands/<area>.ts`.
2. Add a spec in the matching `src/registry/<area>.ts` module and, if the help
   order matters, register the name in `registry/index.ts`.
3. Regenerate `src/fixtures/command-options.json` and `src/fixtures/help.txt`
   with `bun run --filter @hoop-rush/cli gen-command-surface` when the command
   surface change is intentional.
4. Add a focused test (command handler or CLI integration).

`src/fixtures/` holds committed sim fixtures (`equal.json`, sensitivity
profiles, ...) used by calibration and diagnose commands. `bun run hoop-rush help`
prints the in-tool help.

## Verification

```text
bun run --filter @hoop-rush/cli check
bun run --filter @hoop-rush/cli lint
bun run --filter @hoop-rush/cli test:run
bun run hoop-rush lab
bun run hoop-rush lab smoke
bun run hoop-rush data validate
```
