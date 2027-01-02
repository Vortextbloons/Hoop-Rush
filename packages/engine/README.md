# @hoop-rush/engine

TypeScript mode rules with one shared Rust/Wasm possession kernel. This
package owns possession simulation and ratings effects, the edition arcade
league (`universe/`), the full-roster franchise league
(`franchise-universe/` + `league-game/`), the havoc core (`modes/havoc/`),
and the classic draft flow (`modes/classic/`).

## Boundary rules

- May import `@hoop-rush/data-contracts` only.
- Must not import Svelte, Dexie, Web Workers, browsers, or `node:*`.
  `eslint.config.js` enforces this for `src/sim`, `src/domain`, `src/game`,
  `src/projection`, `src/modes`, `src/bracket`, and `src/challenge`.
- Must not read wall clocks or call `Math.random()`. Every stochastic system
  takes an injected seed (`createRng`, named seed namespaces), and every clock is
  injected. ESLint restricts `Math.random`, `Date.now`, and `performance`.
- Determinism must survive replay, retries, and calibration. Rejection
  reasons and recorded facts are the only explanations a box score gets.

## Layout

- `src/sim/`: possession engine with `possession.ts` (trip entry points over the
  Rust kernel), `possession-wasm.ts`, `rng.ts`, `constants.ts`, `facts.ts`,
  `invariants.ts`, `game.ts` (TypeScript period loop), `tape.ts`.
- `src/sim/wasm/possession.rs`: the single shared Rust/Wasm trip and battle kernel,
  bundled by `wasm/possession-wasm.gen.ts`. Standard games run a
  TypeScript period loop in `src/sim/game.ts` over `resolveTrip`.
- `src/modes/`: `havoc/` core (catalog, offers, draft commands, game,
  opponents, input, transform, mutations, digests, aggregate), `classic/`
  draft, and the shared `shared/salary.ts` curve (used by trade valuation).
  There is no standalone full-court mode here; the full-court game kernel
  lives in `src/league-game/` serving Franchise Universe.
- `src/universe/`: edition arcade league — rules/settings, schedule, playoffs,
  game runner, havoc adapter, arcade run creation, CPU precompute.
- `src/franchise-universe/`: full-roster league rules and variants
  (`franchise/`, `hot-seat/`, `rebuild-rush/`, `fantasy-draft/`) with shared
  `systems/` (progression, offseason, trade, health, morale, projections).
- `src/challenge/seeds.ts`: seed derivation only (used by the game runtime).
- `src/league/`: shared 30-team schedule, standings, playoffs, rotation,
  health, season simulation. `src/bracket/`: bracket generation.
  `src/projection/`: projection model and bracket generation helpers.
- `src/game/`: shared simulation hooks (`effects.ts`).
- Supporting systems: `draft-lab/`, `impact/`, `league-game/`, `offseason/`,
  `progression/`, `prospect-gen/`, `trade/`, `wire/`.
- `src/index.ts`: package export surface (generated barrel + curated
  `classic` namespace tail). `src/domain.ts` is the `./domain` subpath.

## Mode ownership

The edition arcade session drives `src/universe/` through worker commands;
havoc runs reuse the `modes/havoc/` core via the adapter in
`src/universe/havoc.ts`. Full-roster Franchise Universe and Rebuild Rush run
on `src/franchise-universe/` phases over the `league-game/` runtime.

The shared battle runtime lives in `simulation/battle/`. `wasm.ts` is the
integrated `possession.rs` kernel binding and owns participant activation,
clones, substitutions, mutations, scoring attribution, rollups, highlights, and
the event/scoring ledger. `audit.ts` re-checks recorded facts.
`solo/simulate.ts` adapts the solo contracts to the neutral home/away battle
contracts in `adapters.ts`.

All trip resolution runs in Rust via the single shared `possession.rs` kernel
(including Havoc mutations and scoring attribution). Games drive `resolveTrip`
from the TypeScript period loop in `src/sim/game.ts`; `src/sim/tape.ts` records
tapes from game observers. TypeScript validates inputs, prepares tables, owns
mode rules through the hook interfaces, and decodes results. Bulk summary
games (CPU precompute, havoc summaries) run the non-audited fast path in
production; semantic auditing stays in tests. Canonical JSON/digests for
game verification are pure TypeScript
(`packages/data-contracts/src/season-hash.ts`) — there is no canonical Wasm
kernel.

## Verification

Normal builds and CI use the committed Wasm module and do not need Rust.
After changing the Rust source, install the `wasm32-unknown-unknown` target and
run `bun scripts/sim-wasm/build.ts` from the repository root. Commit both source and generated module; the engine tests reject an outdated
source fingerprint.

```text
bun test <path>
bun run --filter @hoop-rush/engine test:run
bun run hoop-rush calibrate league
```

Simulation changes must keep accounting invariants (`src/sim/invariants.ts`) and
calibration gates healthy.
