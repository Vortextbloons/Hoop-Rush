# @hoop-rush/engine

TypeScript mode rules with one shared Rust/Wasm possession kernel. This package owns possession
simulation, ratings effects, challenge and league aggregates, havoc, cap-rush,
franchise-universe (including the former Full Court fantasy-draft flow and the
historical/Rewrite scenario catalogs), fixed-five, and classic draft flows.

## Boundary rules

- May import `@hoop-rush/data-contracts` only.
- Must not import Svelte, Dexie, Web Workers, browsers, `node:*`, or Supabase.
  `eslint.config.js` enforces this for `src/sim`, `src/domain`, `src/game`,
  `src/projection`, `src/modes`, `src/bracket`, and `src/challenge`.
- Must not read wall clocks or call `Math.random()`. Every stochastic system
  takes an injected seed (`createRng`, named seed namespaces), and every clock is
  injected. ESLint restricts `Math.random`, `Date.now`, and `performance`.
- Determinism must survive replay, retries, calibration, and multiplayer
  verification. Rejection reasons and recorded facts are the only explanations
  a box score gets.

## Layout

- `src/sim/`: possession engine with `possession.ts` (trip entry points over the
  Rust kernel), `possession-wasm.ts`, `rng.ts`, `constants.ts`, `facts.ts`,
  `invariants.ts`, `game.ts` (TypeScript period loop), `tape.ts`.
- `src/sim/wasm/possession.rs`: the single shared Rust/Wasm trip and battle kernel,
  bundled by `wasm/possession-wasm.gen.ts`. Standard fixed-five games run a
  TypeScript period loop in `src/sim/game.ts` over `resolveTrip`.
- `src/modes/`: `havoc/`, `cap-rush/`, `rewrite/` (historical catalog source
  for Franchise Universe scenarios), `fixed-five/`, `classic/`, `sandbox/`,
  plus shared `shared/` helpers. There is no `full-court/` mode here; that
  experience lives in `src/franchise-universe/` as Fantasy Draft.
- `src/franchise-universe/`: league/universe rules and variants (`franchise/`,
  `hot-seat/` legacy saves, `rebuild-rush/` open-ended challenge catalog and
  lifecycle, `fantasy-draft/`) with shared `systems/`.
- `src/challenge/`: challenge aggregate, league simulation, seeds.
- `src/league/`: shared 30-team schedule, standings, playoffs, player stats.
- `src/projection/`, `src/bracket/`: projection model and bracket generation.
- `src/game/`: shared simulation hooks (`effects.ts`).
- Supporting systems: `draft-lab/`, `impact/`, `league-game/`, `offseason/`,
  `progression/`, `prospect-gen/`, `trade/`, `wire/`, `achievements/`, and
  `profile.ts` (achievement math; persistence only records results).
- `src/index.ts`: package export surface.

## Mode ownership

Cap Rush's public `draft-commands.ts` dispatches to typed draft, season, and
postseason reducers. Each reducer owns its phase-specific command set.
`command-outcome.ts` owns shared admission and receipt construction. The
persisted aggregate remains the compatibility boundary.

Havoc's battle runtime lives in `modes/havoc/core/`. `battle-wasm.ts` is the
integrated `possession.rs` kernel binding and owns participant activation,
clones, substitutions, mutations, scoring attribution, rollups, highlights, and
the event/scoring ledger. `battle-targets.ts` ranks starters and capability
targets. `battle-scoring.ts` owns field-goal value and attribution.
`battle-audit.ts` re-checks recorded facts. `solo/simulate.ts` adapts the solo
contracts to the neutral home/away battle contracts in `battle-adapters.ts`.
`parity/battle-parity.test.ts` pins seeded scenario results, tapes, audits,
and digests against the migration baseline.

All trip resolution runs in Rust via the single shared `possession.rs` kernel
(including Havoc/Cap Rush mutations, scoring attribution, and Cap Rush apron
rules). Classic, Sandbox, and fixed-five games drive `resolveTrip`
from the TypeScript period loop in `src/sim/game.ts`; `src/sim/tape.ts` records
tapes from game observers. TypeScript validates inputs, prepares tables, owns
mode rules through the hook interfaces, and decodes results. Games that never
deliver a playback tape (the Cap Rush AI league and bulk Havoc summaries) run
the non-audited fast path in production; semantic auditing stays in tests.
Canonical JSON/digests for game verification are pure TypeScript
(`packages/data-contracts/src/season-hash.ts`) — there is no canonical Wasm
kernel. Typed game verification
uses the data-contracts canonical serializer and digest kernel. Worker
envelopes, digest prefixes, seeded results, and network coordination are
unchanged.

## Verification

Normal builds and CI use the committed Wasm module and do not need Rust.
After changing the Rust source, install the `wasm32-unknown-unknown` target and
run `bun scripts/sim-wasm/build.ts` from the repository root. Commit both source and generated module; the engine tests reject an outdated
source fingerprint.

```text
bun test <path>
bun run --filter @hoop-rush/engine test:run
bun run hoop-rush calibrate run
```

Simulation changes must keep accounting invariants (`src/sim/invariants.ts`) and
calibration gates healthy.
