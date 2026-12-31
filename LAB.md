# Franchise Lab — retired proving ground

The franchise lab was a headless prototype suite for testing six franchise
systems behind opt-in flags, without changing shipped Hot Seat saves or
defaults:

1. Game-day coaching (schemes, opponent prep, in-game levers)
2. Living AI management (timelines, rotations, rest, training, trades, injury cover)
3. Persisted morale and historical identities
4. Staff market (five staff roles, budgets, carousel, coaching/health/progression effects)
5. Crisis roster (injury hardship signings, Disabled Player Exception, load management)
6. Era fidelity / era evolution (year-interpolated league style, era salary model, deterministic forward drift)

The lab's engine prototype lived in `packages/engine/src/franchise-lab/`, with
contracts in `packages/data-contracts/src/franchise-lab.ts` and headless CLI
harnesses such as `lab franchise`, `lab ai-management`, `lab morale-experiment`,
and `lab coaching-experiment`.

## What changed

All six systems were promoted into shipped gameplay:

- **Coaching**: production game plans already used the coaching/scheme engine;
  staff market hires now feed head-coach scheme preference, scheme-fit level, and
  assistant/scout prep bonuses through `game-plan.ts`.
- **Living AI**: `createUniverseFranchiseAiDriver` runs for standard Hot Seat,
  Franchise, and Fantasy Draft runs while keeping the user team user-controlled.
  Historical challenges stay canonical and omit living AI.
- **Persisted morale / historical identities**: production `persisted-morale.ts`
  and `franchise/mood.ts` own the mood/chemistry/demand pipeline. The rage-mode
  tax for mood `< 48` is part of the shared mood math.
- **Staff market**: moved to `packages/engine/src/franchise/staff-market.ts`.
  Every MyNBA run initializes staff on its first command, applies performance
  staff quality to health/recovery, gives assistant/scout prep bonuses, feeds
  development multipliers into progression, and rolls the staff carousel at the
  start of `lottery-and-draft`.
- **Crisis roster**: moved to `packages/engine/src/franchise/crisis-roster.ts`.
  Regular-season slots evaluate injury crises, grant Disabled Player Exceptions,
  sign role-matched hardship/emergency players, and apply load-management caps
  for heavy legs.
- **Era fidelity / evolution**: moved to
  `packages/engine/src/franchise/era-fidelity.ts`. Every Hot Seat run reprices
  contracts once on its opening command using era cap shares and position/age
  curves. The worker and lab runner pass `universeEraProfileForSeason` into the
  sim, interpolating historical style anchors to the exact season year and
  applying deterministic forward style evolution.
- **Persistence**: `UniverseState.franchiseSystems` (optional, additive schema)
  stores the era reprice marker plus staff and crisis snapshots. Existing saves
  without it initialize systems on their next command. Living AI continues to
  persist on `UniverseState.livingAi`.
- **Runtime integration**: `createUniverseRuntimeDriver` wraps living AI, staff,
  crisis, era, progression, and coaching game experiments. Command dispatch
  calls `prepare` before handlers and `afterCommand` after accepted commands so
  systems initialize, persist, and roll seasons inside worker and CLI flows.
- **UI**: Team → **Staff & Ops** shows the user's staff room, league staff moves,
  crisis office status, and current era model. The Locker Room health controls
  display the staff-controlled performance tier and lock the legacy manual
  staff-quality selector when the staff market is active.

## Lab validation highlights

Per-system 30-team, one-season `lab franchise --compare` runs (baseline vs one
system; `meanAbs` = mean absolute win swing, `maxAbs` = largest single-team
swing; guardrail flags at mean ≥ 6 or max ≥ 14):

| System | Seed | Verdict | Mean \|ΔW\| | Max \|ΔW\| | Weakest Δ | Superteam Δ | Champions changed | Notes |
|---|---:|---|---:|---:|---:|---:|---:|---|
| Era fidelity | 1 | flagged | 4.5 | 14 | −6 | −4 | 1/1 | 295 contracts repriced; max swing at 14 boundary |
| Era fidelity | 2 | ok | 3.3 | 10 | −8 | +2 | 1/1 | 295 contracts repriced |
| Era fidelity | 3 | ok | 4.5 | 12 | 0 | +5 | 1/1 | 297 contracts repriced |
| Crisis roster | 1 | ok | 4.9 | 13 | +1 | −2 | 1/1 | 4 DPE, 5 hardship signings, 32 load-managed games |
| Crisis roster | 2 | ok | 3.4 | 11 | −11 | −5 | 1/1 | 2 DPE, 2 hardship signings, 2 load-managed games |
| Staff market | 1 | ok | 2.3 | 11 | −3 | 0 | 0/1 | 2 hires / 2 fires |
| Staff market | 2 | ok | 2.5 | 8 | −4 | +4 | 0/1 | 2 hires / 2 fires |

The all-six 30-team bundle (seeds 1–3) still showed mean swings of 5.5 / 5.8 /
6.1, max swings 19 / 13 / 25, and changed the champion on 3/3 seeds (two seeds
flagged by the guardrail), while superteam drops compressed from −9/−11/−10 at
six teams to −6/−6/−6 at thirty. Each individual system was wired with its
validated parameters; there is no global all-systems flag.

Earlier 30-slot morale probes also confirmed the rage-mode tax: after the
contested-shot/composure penalties in `franchise/mood.ts`, Furious teams
averaged −0.9 ORtg and −2.7 win-percentage points versus Neutral while the
star still carried volume usage.

## What was removed

Because these systems now live in production paths, the franchise lab
scaffolding was deleted:

- `packages/engine/src/franchise-lab/` (runtime, prototype living AI, morale
  experiment driver, lab scripts, and lab-only tests)
- `packages/data-contracts/src/franchise-lab.ts` (shared contracts moved to
  `hot-seat-franchise.ts`; lab config/event contracts dropped)
- `tools/cli/src/commands/lab-franchise.ts`,
  `lab-ai-management.ts`, `lab-morale-experiment.ts`,
  `lab-coaching-experiment.ts` and their supporting policy/identity modules
- Their `lab` registry entries, catalog entries, and tests

General developer labs unrelated to retiring these prototypes remain available
(`lab`, `lab info`, `lab smoke`, `lab hot-seat`, `lab progression`, `lab wire`,
`lab draft`, `lab trade`, `lab free-agency`, `lab prospect-gen`,
`lab portrait-deck`).

## Verification

- `bun test packages/engine/src/franchise/franchise-systems.test.ts`
- `bun test packages/engine/src/modes/hot-seat/franchise-runtime.test.ts`
- `bun test packages/engine/src/modes/hot-seat/franchise-living-ai.test.ts`
- `bun test tools/cli/src/commands/lab-hot-seat.test.ts tools/cli/src/commands/lab-tools.test.ts`
- Web worker/hot-seat tests via `apps/web` (`bun test --preload ./bun-test-preload.ts ...`)
- Package typechecks and lints for `data-contracts`, `engine`, `tools/cli`, and `apps/web`
