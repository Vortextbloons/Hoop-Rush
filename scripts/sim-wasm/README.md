# Simulation Rust/Wasm build and possession layout

All games use the single shared `possession.rs` Rust/Wasm kernel for
possessions, participant state, mutations, scoring attribution, event/scoring
ledgers, and apron rules. TypeScript validates inputs, prepares probability tables,
coordinates game loops (`src/sim/game.ts`) and decodes final results. Semantic
auditing stays in TypeScript tests.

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

Commit `packages/engine/src/sim/wasm/possession.rs` and the generated
`possession-wasm.gen.ts` together. Normal app builds and CI consume that generated
modules without requiring Rust. The source fingerprint test rejects stale
artifacts. The modules are loaded synchronously from bundled bytes: no fetch,
URL configuration, platform-specific loader, or async public API is needed.
Canonical JSON encoding and digesting for game data is pure TypeScript in
`packages/data-contracts/src/season-hash.ts` (`canonicalJsonData` /
`canonicalJsonDataDigest`); there is no canonical Wasm kernel to build.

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
