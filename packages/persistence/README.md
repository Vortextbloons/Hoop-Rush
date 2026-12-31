# @hoop-rush/persistence

IndexedDB/Dexie adapters for challenge (classic/sandbox), cap-rush, havoc,
fixed-five, havoc-multiplayer, profiles, and Franchise Universe saves
(including Hot Seat scenario records).
Record-level schemas live here; domain schemas stay in
`@hoop-rush/data-contracts`. See **AGENTS.md** in this package for namespace
rules and testing notes.

## Hard rules

- **Schema source of truth**: `@hoop-rush/data-contracts`. Storage wrappers in
  `src/schemas/` add only record-level envelope fields; never re-declare a
  domain schema or enum.
- **Storage namespace**: one database, `hoop-rush-saves-v3`
  (`HOOP_RUSH_DATABASE_NAME` in `repositories/dexie.ts`). The previous
  `hoop-rush-saves-v2` and `hoop-rush-saves` databases are never read or
  migrated (old saves dropped for a fresh start, 2026-12-30). Dexie store maps
  live in `repositories/dexie-stores.ts` (current version 37); upgrades are
  additive except at the documented resets (v25 clears game-mode saves, v31
  drops Full Court saves, v32 removes Hoop Legacy tables, v36 drops the
  retired standalone Full Court/Rewrite stores and resets Hot Seat slots, v37
  renames slots to Universe stores). Databases older than 15 reset local
  saves, history, and profiles during upgrade. Do not restore historical
  migrations. See **AGENTS.md** for the per-version detail.
- **Franchise Universe save layout.** Dexie v37 stores full validated
  `UniverseState` slots in `universeRuns` (key `runId`), lightweight
  save-manager metadata in `universeSlotSummaries` (key `runId`, index
  `updatedAtIso`) for `listSlots`, and the durable active-slot pointer in
  `universeActive`. `hotSeatScenarioRecords` keeps its name and stores global
  best/final scenario records. `saveRun` compare-and-swaps against the active
  slot's revision.
- **Cap Rush save layout.** Save schema 5 keeps the immutable locked inputs in
  `capRushLockedInputs`, writes only a reference into `capRushActive`, and
  stores league games once in `capRushLeagueGames` (results and aggregates are
  derived on read; Dexie v34 removed `capRushLeagueResults` and
  `capRushLeagueAggregates`). Only save schema 5 is readable; an older active row
  reports `unsupported` and the player abandons that run, while older completed
  history rows are skipped. Discard removes only the run's rows, never profile
  stores.
- **Command commits**: Cap Rush and Havoc share outcome and artifact contracts
  from `data-contracts/command-commit.ts`. The expected revision must agree
  with the receipt before a commit can write. Mode adapters keep artifact
  validation, idempotent receipt handling, and transaction ownership.
- **Atomic commits**: checkpoint writes commit in one transaction, and pending
  blocks are deleted in the same transaction as the state they replace. Never
  commit state and clear pendings separately.
- **Validate on read**: records parse with Zod at read time. Readers raise
  unsupported-version errors and never silently rewrite a record.
- `repositories/support.ts` owns shared record envelopes, parse helpers, scoped
  compound-index reads and deletes, canonical JSON equality (including command
  receipt comparison), and revision/digest guards.
- `repositories/save-envelope.ts` owns the order and preconditions of a save
  commit: envelope version checks, stored-command reads, replay classification,
  and the compact progress summary. It does not own commit *contents*; table
  sets and artifacts stay explicit per mode.

## Layout

- `src/index.ts`: runtime surface (repositories and record schemas).
- `src/repositories/`: `dexie.ts`, `dexie-stores.ts`, `cap-rush.ts`,
  `cap-rush-multiplayer.ts`, `havoc.ts`, `fixed-five.ts`,
  `havoc-multiplayer.ts`, `franchise-universe.ts`, `profile.ts`,
  `profile-awards.ts`, `support.ts`, `save-envelope.ts`.
- `src/schemas/`: record envelopes per mode, including `universe-record.ts`.
- `src/testing/`: fake-IndexedDB test support.

## Verification

```text
bun test <path>
bun run --filter @hoop-rush/persistence test:run
```

`storage-namespace.test.ts` proves the legacy database is never touched.
`dexie-active-run.test.ts` covers the challenge save/load round-trip and
progress digest.
