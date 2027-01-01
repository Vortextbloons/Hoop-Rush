# Engine guide

TypeScript mode logic with one shared Rust/Wasm possession kernel. Imports only data-contracts.
Dependency rules: `eslint.config.js`. Public exports: `src/index.ts`.

- Inject RNG, clocks, and IDs. Use named seeds for games, drafts, injuries,
  trades, and AI decisions. Never call `Math.random()` or `Date.now()` in
  simulation code.
- Determinism must survive replay, retry, calibration, and multiplayer
  verification, and optimization must not change seeded results.
- Check seeded distributions, rating sensitivity, and exact accounting. A
  believable box score alone is not enough. Explanations must follow recorded
  game facts. Never script outcomes, rubber-band, invent precision, or add
  unsupported narrative.
- Preserve validation, accounting, determinism, and calibration during
  optimization.

Entry points: `src/sim/possession.ts`, `src/sim/constants.ts`,
`src/sim/invariants.ts`, `src/sim/rng.ts`, `src/challenge/seeds.ts`. Use the
relevant section of `Docs/02-architecture/module-map.md` or this
package's `README.md` to find mode and projection code.

All trip resolution runs in the single shared `src/sim/wasm/possession.rs`
kernel. Standard fixed-five games enter `src/sim/game.ts` (TypeScript period
loop) and drive `resolveTrip` over that kernel; Havoc and Cap Rush enter
`src/modes/havoc/core/battle-wasm.ts` and run the same kernel's battle path,
which owns possessions, participant state, mutations, apron rules, scoring,
and tapes. TypeScript validates inputs, prepares tables, orchestrates games,
decodes results, and audits their outputs. After Rust edits, run
`bun scripts/sim-wasm/build.ts` from the repo root and commit the generated
`src/sim/wasm/*-wasm.gen.ts` files. You need Rust with the
`wasm32-unknown-unknown` target only to regenerate those modules.

There is no archived TypeScript sim loop and no canonical-JSON Wasm kernel:
`src/archive/` does not exist, and canonical JSON/digests stay pure TypeScript
in `packages/data-contracts/src/season-hash.ts`. Keep general
`canonicalJson(unknown)` behavior intact; the canonical helpers take
already-validated `JsonData` only. See `scripts/sim-wasm/README.md` for the
kernel ABI/layout.

Run the relevant `bun test <path>` first. Package check:
`bun run --filter @hoop-rush/engine check`. Simulation changes also need the
relevant accounting/determinism tests, calibration and sensitivity checks, and a
production build; commands live in this package's `README.md` and root `AGENTS.md`.
