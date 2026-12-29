# Simulation Rust/Wasm build and possession layout

Standard games use `game.rs`. Havoc and Cap Rush use `possession.rs` for
possessions, participant state, mutations, scoring attribution, event/scoring
ledgers, and apron rules. TypeScript validates inputs, prepares probability tables,
coordinates games and decodes final results. Auditing stays in TypeScript.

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

Commit `packages/engine/src/sim/wasm/game.rs` and the generated
`game-wasm.gen.ts` together, and the shared trip `possession.rs` with
`possession-wasm.gen.ts`. Normal app builds and CI consume those generated
modules without requiring Rust. The source fingerprint test rejects stale
artifacts. The modules are loaded synchronously from bundled bytes: no fetch,
URL configuration, platform-specific loader, or async public API is needed.
The build script also regenerates `packages/data-contracts/src/wasm/canonical-wasm.gen.ts`
from `canonical.rs`; commit that pair together as well.

## Possession layout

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
