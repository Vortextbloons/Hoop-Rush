# @hoop-rush/cli — Hoop Rush CLI guide

The developer CLI (`bun run hoop-rush <command>`) for simulation, audits,
calibration, data tools, and artifact generation. It calls the same engine,
contracts, and importer packages the web app uses. There is no second
simulation implementation.

This guide is the task-oriented map: which command family to reach for, how
to run custom-team experiments, and how to read the output. The exhaustive
per-command option list lives in the tool itself:

```powershell
bun run hoop-rush help                      # every command + options
bun run hoop-rush lab                       # lab catalog (systems + examples)
bun run hoop-rush lab info hot-seat         # one lab in full detail
```

## Running the CLI

```powershell
bun run hoop-rush <command> [options]       # normal use (run from repo root)
bun tools/cli/src/index.ts <command> ...    # direct entrypoint, see JSON note below
```

- **Output formats.** `--format text` (default) prints `<command>: OK|FAILED`
  followed by detail lines. `--format json` prints the full `CliReport`
  (`schemaVersion`, `ok`, `exitCode`, `input`, `details`, `failures`, and a
  command-specific `payload`).
- **JSON + piping.** `bun run hoop-rush ... --format json` emits bun's
  `@hoop-rush/cli hoop-rush:` banner lines on stdout, which corrupt piped
  JSON. For machine consumption (sweeps, diffing, `ConvertFrom-Json`),
  invoke the direct entrypoint instead:
  `bun tools/cli/src/index.ts lab hot-seat --format json ...`.
- **Exit codes.** `0` = checks passed, `1` = checks failed (the report's
  `failures` list says why), `2` = usage or data error (bad flags, missing
  files, invalid data). A `fired` Hot Seat outcome is a legitimate terminal
  result, not a failure.
- **Paths.** Relative file path options (`--roster`, `--input <path.json>`,
  `--manifest`, …) are resolved against the working directory first, then
  the repo root — `bun run hoop-rush` executes with `tools/cli` as cwd, so
  repo-root-relative paths like `tools/cli/src/fixtures/...` work either way.
- **Seeds and determinism.** Every simulation is seeded; the same
  seed + options always produce the same result, on any machine. `sim`
  commands take explicit 16–64-char hex seeds; most `lab` commands accept
  any integer/string and derive a hex seed from it. Worker/chunk counts
  never change results. When comparing runs, compare seeds, not wall-clock
  behavior.

## Command families at a glance

| Family | Commands | Use it to |
| --- | --- | --- |
| `lab` | `lab`, `lab info`, `lab smoke`, `lab progression`, `lab wire`, `lab draft`, `lab trade`, `lab free-agency`, `lab hot-seat`, `lab prospect-gen`, `lab portrait-deck` | Headless engine experiments (below) |
| `sim` | `sim game`, `sim batch`, `sim season`, `sim challenge` | Single games, seed-range distributions, shooting-variance gates, full 82-game bracket runs |
| `replay` | `replay --input <game-input.json> --expected <game-result.json>` | Reproduce a saved game and diff the result |
| audits | `bracket audit`, `classic audit`, `sandbox audit`, `rewrite audit` | Integrity/accounting checks over packaged data and modes |
| `calibrate` | `calibrate run`, `calibrate sensitivity`, `calibrate ratings`, `calibrate league`, `calibrate overall` | Era-profile target gates, single-dimension sensitivity A/Bs, ratings artifacts, full-court Universe league calibration samples (rotations/fatigue, possession conventions, shooting zones, venue-adjusted margin variance), and controlled blowout-isolation experiments (`calibrate league --blowouts`) |
| `perf` | `perf report`, `perf engine`, `perf cap-rush`, `perf projection`, `perf latency`, `perf harness`, `perf universe` | Phase timings and baselines (prefer these over the older `benchmark` / `cap-rush benchmark`) |
| `projection` | `projection base`, `projection build`, `projection calibrate-base`, `projection validate`, `projection benchmark` | The projection model's scoring, artifact build, and validation |
| `data` | `data validate`, `data coverage`, `data lineage-audit`, `data derive` | Packaged-data integrity, coverage, lineage, per-player derivation traces |
| `import` | `import ratings`, `import pools`, `import era-profile`, `import full-court-health`, `import rewrite-catalog`, `import manifest`, `import freeze`, `import run-all` | Rebuilding packaged artifacts from fetched source data |
| `havoc` | `havoc simulate`, `havoc audit` | Havoc draft + battle simulation and report auditing |

Run `bun run hoop-rush help` for the exact options of any command; the
sections below cover the experiment workflows.

## Labs: headless engine experiments

`lab` is the generalized entry point. `lab info <id>` documents one lab
(systems exercised, output sections, examples, smoke command); `lab smoke`
runs a quick parallel pass over all labs (`--only hot-seat,trade`,
`--jobs N`, `--timeout-ms N`).

| Lab | What it exercises | Signature options |
| --- | --- | --- |
| `lab hot-seat` | Full Franchise Universe lifecycle: regular season, playoffs, lottery/draft, offseason, progression, next season; Hot Seat / Franchise / Fantasy Draft variants; persisted morale; living AI | `--seed`, `--years`, `--teams`, `--team`, `--roster`, `--scenario`, `--variant`, `--destiny`, `--legacy-morale`, `--manifest` |
| `lab dynamics` | Controlled lineup A/Bs (floor-raiser, playmaker elevation, spacing gravity, usage cannibalization, defensive anchors, slot-swap, archetype ecosystems, historical anchors, torture lineups) vs a mirror league-average opponent over identical paired seeds, with standard errors on every delta | `--games` (default 1000), `--only A,B1,...`, `--era`, `--seed` |
| `lab progression` | Offseason aging over seeded 19/25/33-year-old cohorts (up to 30 offseasons): trajectories, breakouts, retirements, OVR-inflation flags | `--seed` (required), `--years`, `--mentorship none\|standard\|elite` |
| `lab trade` | Trade engine on a real 30-team snapshot: GM personalities, Shop Player/Pick offers, cheese stress tests (bench-for-star, contract dump, second-apron aggregation) | `--season 2002-<latest>`, `--seed` |
| `lab free-agency` | Offseason engine: options, extensions, aprons/exceptions, 3-wave motivation-tagged market, star-patience stress test (28-win collapse vs 58-win stability) | `--season`, `--seed` |
| `lab draft` | Seeded two-round draft night: lottery, pick board, grades | `--class`, `--seed`, `--scouting-level` |
| `lab wire` | Short Rewrite blocks → Story Sparks → Hoop Wire drama feed (template or model-generated) | `--season`/`--scenario`, `--seed`, `--slots`, `--offline`, `--no-chaos` |
| `lab prospect-gen` | Consecutive generated draft classes: names/bios/arcs, anti-clone portrait scorecard | `--classes`, `--class-size`, `--start-year`, `--cooldown`, `--seed` |
| `lab portrait-deck` | Portrait-deck audit across generated classes (variety, anti-clone, offline blueprint) | same shape as `lab prospect-gen` |

### `lab hot-seat` in detail

The Universe stress-test entry point. It builds a league, then hands-off
drives it through all six phases (one auto-GM trade attempt per season,
before the trade-deadline slot), and reports:

- mandate header, GM ledger (trades, draft picks), per-season archives
  (standings, playoffs, awards, retirements), champions;
- the A+..F report card with receipts;
- the living-AI snapshot (per-team timeline, GM personality, training,
  rotation size, buyer/seller, signings, call-ups, injury cover, rest);
- **player reactions** (final state): every user-team player's patience and
  band (content ≥65, restless 45–64, extension-refusal 25–44, trade-demand
  <25), persisted mood and demand stage
  (`content → grumbling → role-pushback → press-leak → formal-demand`),
  morale, expected vs actual minutes, promise status, public demands with
  rumored destinations and reason strings — plus league-wide disgruntled
  stars. In JSON this is `payload.playerReactions`;
- diagnostics per season-start/end capture: roster sizes, OVR distribution,
  payroll tiers vs aprons, contract anomalies (countdown
  stalled/skipped/increased, future-signed, over-long rookie scales), star
  patience bands and demand events, AI trade counts, rookie minutes,
  rookie-cohort OVR deltas, core-player retention.

Key flags:

| Flag | Meaning |
| --- | --- |
| `--seed <n\|hex>` | Run seed (default derived from `1`). Sweep seeds to compare distributions. |
| `--years <4\|5>` | Hot Seat clock. With `--variant franchise\|fantasy-draft`, 1–5 seasons. |
| `--teams <even 6..30>` | League size for catalog-built runs (default 30). |
| `--team <franchiseId>` | User franchise (default: first selected team). |
| `--variant hot-seat\|franchise\|fantasy-draft` | Graded clock vs ungraded multi-season variants. |
| `--destiny true-history\|alternate-timeline\|wild-card` | Bias real players' trajectories/ceilings toward their historical career arcs, flip them per player, or use the legacy seeded dice. |
| `--legacy-morale` | Disable persisted morale (mood/demand pipeline) for A/B comparison; default is the shipped persisted behavior. |
| `--scenario okc-2012\|bkn-2013\|sas-2023\|det-2023` | Fixed historical runs (30 teams, authored roster/contracts/mandate). `det-2023` is the talent-floor fixture: twelve ~40-OVR minimum-contract players. Featured core players are protected from auto-GM trade offers. |
| `--roster <path>` | Custom league file (next section). |
| `--verbose` | Also print per-team living-AI plans. |

#### Custom rosters (`--roster`)

A JSON file defining the league. Start from
`tools/cli/src/fixtures/custom-roster.example.json`. Two player forms:

- **Compact spec** (for experiments): `displayName`, `teamId`, plus any of
  `age`, `primaryPosition`/`positions`, `overall`, `heightInches`,
  `weightLbs`, `starPatience`, `trajectory`, `potentialOverall`, partial
  `ratings` and `tendencies` overrides (merged field-by-field over the
  synthetic profile for your overall/position, summary recomputed),
  partial `contract`, `isRookie`/`draftYear`, `protectFromTrade`.
- **Full `UniversePlayer` object**: validated as-is, for cloning real
  players exactly.

```json
{
  "seasonYear": 2026,
  "userTeamId": "hawks",
  "teamCount": 6,
  "protectedPlayerNames": ["Disgruntled Star"],
  "players": [
    { "displayName": "Disgruntled Star", "teamId": "hawks", "age": 26,
      "primaryPosition": "SF", "overall": 88, "starPatience": 28,
      "ratings": { "threePoint": 90, "insideScoring": 82 } },
    { "displayName": "Young Prospect", "teamId": "hawks", "age": 20,
      "primaryPosition": "PG", "overall": 72, "potentialOverall": 88,
      "isRookie": true, "tendencies": { "usageRate": 26 } }
  ]
}
```

League assembly rules:

- `teams` may be listed explicitly (`teamId`, optional `displayName` and
  `conference`); otherwise `teamCount` (default 30) franchises are taken
  from the manifest, **referenced teams first** (so naming the Lakers in a
  6-team file gets you the Lakers), split east/west by halves unless
  conferences are given. Even counts 6–30, at least 3 per conference.
- `userTeamId` defaults to the first listed player's team.
- Every roster is topped up to the 12-player minimum with seeded synthetic
  fillers (deterministic per `--seed`); custom players replace fillers
  slot-for-slot by team, up to the 15-player maximum.
- `--destiny` applies per compact player unless `trajectory` is set
  explicitly. `--variant`/`--years`/`--legacy-morale`/`--manifest` work as
  usual. `--roster` cannot be combined with `--scenario`, `--teams`, or
  `--team` — the file is the source of truth; violations fail with a
  message naming the fix.
- The report prints custom/filler/protected counts, and JSON carries them
  as `payload.customRoster`.

```powershell
# one custom season, reactions in text form
bun run hoop-rush lab hot-seat --roster tools/cli/src/fixtures/custom-roster.example.json --seed 7 --variant franchise --years 1

# same run as clean JSON for a sweep script
bun tools/cli/src/index.ts lab hot-seat --roster tools/cli/src/fixtures/custom-roster.example.json --seed 7 --variant franchise --years 1 --format json
```

### Stress-test recipes

Seed sweeps over scenarios (a `fired` outcome is legitimate, not a lab
failure — compare `payload.status` and diagnostics across seeds):

```powershell
foreach ($s in 1..5) {
  bun tools/cli/src/index.ts lab hot-seat --scenario okc-2012 --seed $s --format json |
    Set-Content "sweep-okc-$s.json"
}
# repeat with bkn-2013, sas-2023, det-2023; diff payload.diagnostics / payload.playerReactions
```

Reaction-focused experiments worth running against the custom roster:

- **Talent extremes**: `det-2023` bums vs an all-88+ custom roster vs
  clones — watch win rates, patience recovery, and OVR drift.
- **Star treatment**: same high-OVR star at low patience, varying team
  quality (custom fillers vs stacked teammates), minutes (roster
  congestion), and contract (rookie-scale underpaid vs max) — read
  `playerReactions.userTeam[*].patienceBand/demandStage/morale`.
- **Morale A/B**: identical roster file + seed, with and without
  `--legacy-morale`, to isolate the persisted mood/demand pipeline.
- **Market abuse**: `lab trade` cheese suite and `lab free-agency` across
  seeds/seasons; any `EXPLOIT ACCEPTED` is a realism bug.
- **Player dynamics**: `lab dynamics` (below) for playmaker/spacing/usage/
  defense questions with proper sample sizes.

### `lab dynamics` in detail

Fixed shells with one swapped slot; every variant faces the same mirror
league-average five (~75-76 OVR per slot from the test season's catalog)
over identical paired seeds — half home, half away, same seed across
variants — so comparisons are paired per-game differences with standard
errors, not independent-sample noise.

**Sample-size guardrail (do not skip).** Game-margin SD is ≈15-19pts, so
SE(mean margin) ≈ SD/√N: 82 games ≈ ±1.7-2.1pts (too noisy for 2-point
effects), 500 ≈ ±0.8, 1,000 paired ≈ ±0.6, 2,500 paired ≈ ±0.35. The
default is 1,000 games per variant; runs below that print a NOT MET
guardrail warning and are wiring checks only. At ~0.3ms/game in the batch
simulator, 2,500 is cheap — prefer it for subtle effects.

Tests: `A` floor-raiser (LeBron vs iso scorer vs average wing on the
2008-09 Cavs shell), `B1` Nash→finisher elevation, `B2` Jokić point-center,
`C1` Curry spacing gravity, `C2` shooters-vs-brick-walls around Curry,
`D1` adding Durant to 2015-16 GSW, `D2` five alphas vs glue five, `E1` rim
anchor (Gobert/Wallace), `E2` perimeter stopper (Kawhi/Allen), `F` solitary
ultra-usage carry (Sixers profile), `S` PG↔C slot swap, `L2` five archetype
fives vs mirror (fingerprint check), `H96`/`H04`/`H18` historical anchors
vs era mirrors, `T1` zero-creator paint clog, `T2` five-shooter glass
cannon. Players resolve to exact catalog seasons where available;
nearest-season substitutions are reported per player (the draft catalog is
sparse — e.g. there is no 1995-96 Jordan row).

```powershell
bun run hoop-rush lab dynamics --games 2500 --only A,B1,B2
bun tools/cli/src/index.ts lab dynamics --games 2500 --only C1,C2,D1,D2 --format json
bun run hoop-rush lab dynamics --games 1000 --only D1 --era 1990s   # era-clash spot check
```

Report per variant: Net/ORtg/DRtg/Pace, eFG/TS, 3PAr, AST% and assisted-FG%,
TOV%, ORB%/DRB%, rim FG% and rate, opponent rim FG%/ORB%/TOV%/eFG%, plus
per-player PPG/APG/FGA/FG splits/rim/USG. Per comparison vs baseline:
paired Δmargin, ΔORtg, ΔNet, Δteammate-eFG (percentage points), swapped-slot
ΔPPG, and common-player ΔPPG — each with SE (text shows ±1.96·SE). Caveats:
absolute ORtg/DRtg levels are inflated against mirror defenses (compare
deltas and Net, not raw levels vs NBA benchmarks); pace tracks the era
profile strongly; fixed-five games play every player ~48 MPG by design.
- **Long-horizon drift**: `lab progression --years 30` plus multi-season
  hot-seat runs; watch league OVR mean drift, payroll-tier clustering, and
  contract anomalies in diagnostics.

## Single-game experiments (`sim`, `replay`)

- `sim game --input <fixture-id|path.json> --seed <hex>` — one game with a
  full per-player box score and invariant check. Catalog fixtures:
  `equal`, `strong-medium`, `strong-weak`, `roles`, and the single-dimension
  `sens-*` set. A `.json` path loads a custom fixture file
  (`schemaVersion: 2`, `home`/`away` teams of exactly 5 players with full
  18-rating + 23-tendency objects; copy `src/fixtures/equal.json` to start).
- `sim batch --fixture <id|path.json> --seed-from/--seed-to|--samples`
  — seeded ranges aggregated into win rates, scoring/possession/margin
  means, OT rate, and invariant-failure counts. Use this (1000+ games) for
  any realism claim about a matchup or rating change; one game proves
  nothing.
- `sim season` — 82-game shooting-variance gate against binomial draws.
- `sim challenge --lineup <ref,...> --seed <hex>` — a full 82-game run
  against the frozen bracket with five player refs
  (`playerId`, `Name`, `Name@Franchise`, `Name@Franchise/era` forms).
- `replay --input <game-input.json> --expected <game-result.json>` —
  reproduce a saved game bit-for-bit and diff.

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
  systems exercised, output sections, smoke command, wiring check).
- `src/gen-*.ts`: standalone generators run through package scripts
  (`gen-fixtures`, `gen-command-surface` for `src/fixtures/help.txt` +
  `command-options.json`, and `gen-collection-catalog` for the
  `static/data/collection/` player catalog artifacts), not through the command
  registry.

Reusable harness entry points (for programmatic probes beyond the CLI
flags): `buildCustomUniverseLeague` / `loadCustomRosterFile` in
`src/commands/lab-franchise-universe-roster.ts`, `runUniverseLab` +
`buildPlayerReactions` in `src/commands/lab-franchise-universe.ts`, and the
engine exports `createUniverseBaseState`, `createSyntheticUniversePlayer`,
`applyUniverseCommand`, `evaluateUniverseMorale`,
`buildUniversePatienceBoard`.

## Adding a command

1. Add the handler in `src/commands/<area>.ts`.
2. Add a spec in the matching `src/registry/<area>.ts` module and, if the help
   order matters, register the name in `registry/index.ts`.
3. Regenerate `src/fixtures/command-options.json` and `src/fixtures/help.txt`
   with `bun run --filter @hoop-rush/cli gen-command-surface` when the command
   surface change is intentional.
4. Add a focused test (command handler or CLI integration), and update this
   guide's tables if the command belongs to a documented workflow.

`src/fixtures/` holds committed sim fixtures (`equal.json`, sensitivity
profiles, `custom-roster.example.json`, ...) used by calibration and diagnose
commands. `bun run hoop-rush help` prints the in-tool help.

## Verification

```text
bun run --filter @hoop-rush/cli check
bun run --filter @hoop-rush/cli lint
bun test tools/cli/src/commands/lab-franchise-universe-roster.test.ts
bun run hoop-rush lab
bun run hoop-rush lab smoke
bun run hoop-rush data validate
```
