# Simulation Rust/Wasm build and benchmarks

Standard games use `game.rs`. Havoc and Cap Rush use `possession.rs` for
possessions, participant state, mutations, scoring attribution, event/scoring
ledgers, and apron rules. TypeScript validates inputs, prepares probability tables,
coordinates games and decodes final results. Auditing stays in TypeScript.
The frozen pre-migration TypeScript runtime is benchmark/parity-only and is no
longer checked in; `legacy-runtime-materialize.ts` extracts it from git on
demand (see "Frozen legacy runtime" below). The committed golden fixture at
`packages/engine/src/modes/havoc/parity/fixtures/battle-parity.golden.json`
is unaffected and is checked by `battle-parity.test.ts` against the live
production runtime.

`bun scripts/sim-wasm/battle-runtime-benchmark.ts` compares complete results,
tapes, audits, facts, and digests before timing alternating legacy/current rounds.
It writes `sim-wasm-battle-runtime-results.json`. These are desktop Bun timings;
performance varies by workload and is not a browser/phone measurement.

## Building the module

```sh
rustup target add wasm32-unknown-unknown
bun scripts/sim-wasm/build.ts
bun scripts/sim-wasm/build.ts --check
```

Rust 1.97.0 was used for the initial production artifact. The build uses edition
2024, optimization level 3, LTO, one codegen unit, aborting panics, and stripped
symbols. No Cargo dependencies or wasm-bindgen installation are required.
Temporary compiled files are removed after generation.

The possession-trip ABI offsets (capacities, static/dynamic/output headers,
the 40-field stat block, and the shot-plan/foul hook views) and the battle
kernel wire format (event/scoring/participant/team/rollup/highlight record
widths and offsets, the finalize output header, the participant team spec,
event/scoring/highlight/participant kind ids, and the scoring-source order
with its mutation and owner mapping) are declared once in
`packages/engine/src/sim/wasm/possession-layout.ts`. Regenerate the
TypeScript constants and the Rust const block `possession.rs` includes with
`bun scripts/sim-wasm/generate-possession-layout.ts` (add `--check` to verify
without writing), and commit the layout with both generated files. The
possession source hash in `build.ts` folds in `possession-layout.gen.rs`, so
a stale layout block is caught by `bun scripts/sim-wasm/build.ts --check`
and `wasm-build.test.ts`; `battle-wire-layout.test.ts` pins the battle
widths, offsets, identifiers, and mappings to their previous hand-written
values. Encoding order, RNG, reconstruction, and hook interpretation stay
hand-written in the bindings.

Commit `packages/engine/src/sim/wasm/game.rs` and the generated
`game-wasm.gen.ts` together, and the shared trip `possession.rs` with
`possession-wasm.gen.ts`. Normal app builds and CI consume those generated
modules without requiring Rust. The source fingerprint test rejects stale
artifacts. The modules are loaded synchronously from bundled bytes: no fetch,
URL configuration, platform-specific loader, or async public API is needed.
The build script also regenerates `packages/data-contracts/src/wasm/canonical-wasm.gen.ts`
from `canonical.rs`; commit that pair together as well.

## Production behavior

Rust owns the seeded RNG, period clock, possessions, turnovers, fouls and foul
trouble, bonus free throws, shots, rebounds and continuations, assists, overtime,
and stat counters. TypeScript prepares matchup probabilities and formats
results using the existing recorder and fact builder. The binary ABI has 6,926
input doubles and 481 output doubles. Rust reads tables in place and uses stack
arrays, with no per-game heap allocations.

Ordinary games use Rust RNG directly without JavaScript callbacks. Playback
observers and custom RNG factories get isolated module instances so callbacks
can start nested games without overwriting the outer game's state. Custom RNGs
retain their `next`, `chance`, and `weightedPickTable` calls and original item
arrays. The engine version and seeded outputs are unchanged.

The batch entry point reuses matchup preparation by profile and player-array
identities. Treat those inputs as immutable, as with the previous prepared batch
implementation.

## Full-game benchmark

```sh
bun scripts/sim-wasm/full-benchmark.ts
```

This uses the committed production module and archived TypeScript reference; it
does not compile Rust. It writes `sim-wasm-full-results.json` and checks complete
result parity and accounting for 4,282 games, including synthetic sensitivity
fixtures, actual 1960s/1990s/2020s Lakers player pools, and a synthetic 82-game
schedule. The latest run included 113 overtime games.

Measurements include 15 rotating 900-game batches, 30 alternating one-off samples
per fixture, and 20 alternating 82-game runs with 30 opponents after one warmup.
Warm game timings include input transfer, execution, result decoding, and facts.
The 82-game timings also include all matchup preparation; they do not include
application orchestration, persistence, or reveal pacing. Module initialization
is reported separately. One-off games can be slower because of preparation.

These are desktop Bun measurements, not browser or lower-end phone results.
Measure on the target device before claiming a larger relative speedup there.

## Mode and multiplayer benchmark

```sh
bun scripts/sim-wasm/modes-benchmark.ts
```

Compares the previous TypeScript canonical serializer/digests with the production
Wasm helpers in one process, alternating backend order over nine rounds of 40
games per scenario. It first checks exact results, tapes, audit findings, digests,
and apron facts for 40 seeds per scenario. The test-only backend switch uses
Bun's module mocking; production has no switch or fallback.

The scenarios cover Draft Duel and fixed-five recorded game verification,
Havoc solo, a two-sided Havoc battle with clones and mutations, and Cap Rush
first/second-apron battle paths. These measure local simulation, recording,
auditing, and verification where indicated, not networking, full application
seasons, draft UI, or persistence. Results go to `sim-wasm-modes-results.json`.

## Battle runtime benchmark

```sh
bun scripts/sim-wasm/battle-runtime-benchmark.ts
```

Compares the frozen pre-migration TypeScript battle/possession runtime
(materialized from git, see below) with the live production runtime on the shared
parity scenarios (plain, mutations, clones, fusion, foul-out, overtime, and both
Cap Rush aprons). It asserts complete `deepStrictEqual` output parity, production
digests, and apron facts before timing, alternates runtime order, and writes
local `sim-wasm-battle-runtime-results.json`. Timings include simulation, audit,
and digests; they are desktop Bun measurements, not browser or phone claims.

## Frozen legacy runtime (materialized, not checked in)

`battle-runtime-benchmark.ts` and `capture-battle-parity-baseline.ts` import the
frozen runtime through `legacy-runtime-materialize.ts`, which extracts only the
`scripts/sim-wasm/legacy-runtime` subtree from the pinned commit
`3cfe4bb21a82f1be6d544dc25b1a610fcb6509c8` with per-file
`git show <pin>:<path>`, into `.cache/sim-wasm-legacy-runtime/<pin>/` (`.cache/`
is gitignored; `HOOP_LEGACY_RUNTIME_CACHE_DIR` overrides the base directory).
Extraction goes to a sibling temp directory and is renamed into place only
after a marker file (`.legacy-runtime-materialized.json`, holding the full pin
SHA and file list) is written, so a warm cache is reused as-is — including
offline — and is re-extracted if the marker or any listed file is missing. The
only change applied to extracted TypeScript is the data-contracts import
rewrite the checked-in copy already carried, recomputed to resolve from the
materialized location to `<repo>/packages/data-contracts/src/index.ts`.

Why this pin: `3cfe4bb21…` is the commit whose legacy-runtime tree matches the
last checked-in copy. Its Cap Rush apron pass-interception values
(`0.012` first-apron / `0.05` second-apron in
`modes/cap-rush/apron-runtime.ts`) match the current Rust `possession.rs`.
The materialized tree's own `README.md` still names `3e17805c3…` as the source
snapshot the files were originally copied from; that older engine snapshot
used `0.015` / `0.07`, so do not "correct" the pin to it, and do not pin
engine files at any commit — the pin is specifically the legacy-runtime tree
at `3cfe4bb21…`. Do not update the pinned reference to match production; that
would make the benchmark compare new code with itself.

Cold-cache limitation: if the pinned commit object is absent (shallow clone),
materialization attempts one `git fetch --depth 1 origin <full-pin-sha>`. If
it is still unavailable (offline, or the remote refuses the fetch), the
scripts fail with an error naming the pin and the remedy
(`git fetch --depth 1 origin 3cfe4bb21a82f1be6d544dc25b1a610fcb6509c8` or a
full `git fetch origin`, then re-run) rather than falling back to any other
reference. These scripts are dev-only and are not part of CI verification.

The general TypeScript canonical serializer stays active for untyped values and
existing immutable snapshot/state-digest paths. Typed game contracts use native
JSON number/string formatting followed by Rust key ordering and the same FNV
hashing over UTF-16 units. This preserves existing multiplayer/replay digests.

## Cap Rush AI-league compact audit benchmark

```sh
bun scripts/sim-wasm/league-summary-benchmark.ts
```

Compares the tape-backed audited battle runtime with the playback-free compact
ledger audit across a complete 82-slot Cap Rush AI league (1,148 games). It
first asserts result, audit, input/result digest, and derived box parity for
every game, then times isolated child processes so one runtime cannot bias the
other's JIT state. It also measures the immutable-input digest path and the
Havoc summary caller. Results go to
`sim-wasm-league-compact-results.json`. These are desktop Bun measurements, not
browser or phone claims.

Games without playback use the kernel's numeric event/scoring ledger directly.
The full tape path is unchanged for watched and replay games.

## Full Court season benchmark

```sh
bun scripts/sim-wasm/full-court-season-benchmark.ts
```

Builds a six-player and twelve-player locked Full Court season from the packaged
historical catalog with injury profiles enabled, warms one full season per size,
then measures `HOOP_BENCH_SAMPLES` (default 3) warm 82-slot, 1,230-fixture
season runs. Each sample starts from an empty checkpoint and auto-accepts batch
forfeits. The report includes median and p95 slot latency, median season wall
time, forfeit counts, the user team's injuries and games missed per season, and
a season digest for reproducibility. It covers
locked-season fixture lookups, health preparation, simulation, accounting,
compact score parsing, and checkpoint construction; it excludes browser worker
structured cloning, IndexedDB writes, UI publication, and browser or phone
execution. Set `HOOP_BENCH_SIZES` to override the roster sizes.

## Solo validation benchmark

```sh
bun scripts/sim-wasm/summary-benchmark.ts sim-summary-results.json
```

Measures audited Havoc summary and recorded paths over nine rounds of 150 games
after warmup, using 40 rotating seeds. Run the same script before and after a
change; the output contains median milliseconds in summary/recorded order and a
digest of all 40 recorded results, tapes, and audits for parity comparison.
These are sequential desktop Bun measurements, not browser or phone results.

Solo simulation reuses the adapter's validated battle input. Audited summaries
use the battle runtime's existing lazy tape validation, retaining every event
for accounting audits without parsing an unused playback tape.

## Earlier RNG-only benchmark

```sh
bun scripts/sim-wasm/benchmark.ts
```

This retains the original TypeScript reference and the standalone `rng.rs`
experiment. It writes `sim-wasm-results.json`; RNG-only Wasm did not improve game
throughput. The production migration uses the full-game kernel instead.
