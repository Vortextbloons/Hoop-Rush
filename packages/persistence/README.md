# @hoop-rush/persistence

IndexedDB/Dexie adapters for challenge (classic/sandbox), cap-rush, havoc,
fixed-five, havoc-multiplayer, profiles, and Hot Seat / MyNBA saves.
Record-level schemas live here; domain schemas stay in
`@hoop-rush/data-contracts`. See **AGENTS.md** in this package for namespace
rules and testing notes.

## Hard rules

- **Schema source of truth**: `@hoop-rush/data-contracts`. Storage wrappers in
  `src/schemas/` add only record-level envelope fields; never re-declare a
  domain schema or enum.
- **Storage namespace**: one database, `hoop-rush-saves-v2`
  (`HOOP_RUSH_DATABASE_NAME` in `repositories/dexie.ts`). The previous
  `hoop-rush-saves` database is never read or migrated. **Dexie versions 15
  through 23 are supported**: each upgrades additively to 24 and keeps its
  records. Databases older than 15 reset local saves, history, and profiles
  during upgrade so users start fresh. Do not restore historical migrations.
- **Hot Seat / MyNBA save layout.** Dexie v36 resets the obsolete single-save
  Hot Seat stores and drops the retired standalone Full Court and Rewrite
  stores while preserving profiles and unrelated saves. `hotSeatRuns` (key
  `runId`) stores full validated `HotSeatState` slots, `hotSeatSlotSummaries`
  (key `runId`, index `updatedAtIso`) stores lightweight save-manager metadata
  for `listSlots`, and `hotSeatActive` is the durable active-slot pointer.
  `hotSeatScenarioRecords` keeps global best/final scenario records. `saveRun`
  compare-and-swaps against the active slot's revision.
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
- `src/repositories/`: `dexie.ts`, `cap-rush.ts`, `cap-rush-multiplayer.ts`,
  `havoc.ts`, `fixed-five.ts`, `havoc-multiplayer.ts`, `hot-seat.ts`,
  `profile.ts`, `support.ts`, `save-envelope.ts`.
- `src/schemas/`: record envelopes per mode, including `hot-seat-record.ts`.
- `src/testing/`: fake-IndexedDB test support.

## Verification

```text
bun test <path>
bun run --filter @hoop-rush/persistence test:run
```

`storage-namespace.test.ts` proves the legacy database is never touched.
`dexie-active-run.test.ts` covers the challenge save/load round-trip and
progress digest.
