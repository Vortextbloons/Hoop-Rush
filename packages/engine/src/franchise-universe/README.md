# Franchise Universe (engine)

Pure TypeScript rules for Franchise Universe: the multi-season franchise mode and its variants — **Franchise** (MyNBA-style), **Hot Seat** (historical scenarios), and **Fantasy Draft** (the draft-a-team flow that absorbed the retired standalone Full Court mode; historical Rewrite scenarios also live here as Hot Seat challenges).

No I/O, no browser APIs: seeds/RNG and clocks are injected like everywhere else in the engine (see `packages/engine/AGENTS.md`). Application owns session/progression wiring (`packages/application/src/franchise-universe/`), web owns screens (`apps/universe/src/lib/features/franchise/`, worker `apps/universe/src/workers/franchise-worker.ts`), and persistence stores each `UniverseState` slot in the edition repository (`hoop-rush-universe-v1`).

## Layout

- `index.ts` — package barrel for this area.
- `state.ts`, `create-universe-state.ts` — `UniverseState` shape and construction (including `createUniverseState` with an optional historical catalog).
- `phase-machine.ts` + `phases/` — season/offseason phase flow (draft, free agency, trade deadline, playoffs, etc.).
- `commands.ts`, `command-results.ts` + `commands/` — typed command handlers and their outcomes; the application session stamps, executes, persists, and publishes them.
- `variants/` — per-variant rules: `franchise/`, `hot-seat/` (historical scenarios; see [`variants/hot-seat/scenarios/README.md`](variants/hot-seat/scenarios/README.md)), `fantasy-draft/`.
- `systems/` — shared systems used across variants.
- Domain groups at this level: AI/GM (`ai-*.ts`, `ai-gm-*.ts`, `automation*.ts`), trades (`trade-*.ts`, incl. sign-and-trade and the trade desk/verdict), offseason (`offseason-*.ts`), roster management (`roster.ts`, `rotation.ts`, `player-factory.ts`, `prospect-identity.ts`, `replacement-player.ts`), team/player state (`health.ts`, `morale.ts`, `history.ts`, `awards.ts`, `records.ts`, `badges.ts`, `power.ts`, `projections.ts`, `insights.ts`), and plumbing (`seeds.ts`, `run-variant.ts`, `runtime-hooks.ts`, `views.ts`, `wire.ts`, `util.ts`).

## Rules

- Rules here are deterministic given the injected seed: same state + commands + seed must replay identically (save/reload and the franchise worker all depend on it).
- Saves are validated `UniverseState` (data-contracts `franchise-universe-*` / `universe-*` schemas, `universe-versions.ts`). Changing a saved shape means a version bump and a persistence decision — see `packages/persistence/AGENTS.md` first.
- Scenario definitions stay data-only; rulings/scoring belong to the schema/rules layer documented in the scenarios README.

## Verification

```text
bun test <path>                                  # co-located *.test.ts beside the owner
bun run --filter @hoop-rush/engine test:run
```


