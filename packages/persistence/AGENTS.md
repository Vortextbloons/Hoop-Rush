# Hoop Rush: persistence package guide

Package overview and verification commands: **README.md**.

IndexedDB/Dexie repository adapters for challenge (classic/sandbox), cap-rush,
havoc, fixed-five, havoc-multiplayer, profiles, and Franchise Universe saves.
Record-level schemas live here; domain schemas live in
`@hoop-rush/data-contracts`.

## Hard rules

- **Schema source of truth**: `@hoop-rush/data-contracts/src/`. Storage wrappers
  in `src/schemas/` add only record-level envelope fields. Never re-declare a
  domain schema or enum that data-contracts already exports. Import
  `runModeSchema` and `runOutcomeSchema` instead of writing your own `z.enum`.
- **Version constants**: import version literals from data-contracts
  (`SAVE_SCHEMA_VERSION`, `CLASSIC_DRAFT_SCHEMA_VERSION`, checkpoint constants).
  Do not hardcode `z.literal(2)`. TypeScript fails closed when a constant bumps.
- **Storage namespace**: the database is `hoop-rush-saves-v3`
  (`HOOP_RUSH_DATABASE_NAME` in `src/repositories/dexie.ts`). The previous
  `hoop-rush-saves-v2` and `hoop-rush-saves` databases are never read or
  migrated; old saves were intentionally dropped for a fresh start
  (2026-12-30). Do not add upgrade hooks for them. Databases older than version 15 reset all local saves,
  history, and profiles during upgrade. The version-25 upgrade clears every
  game-mode save table while leaving the profile stores intact. The version-31
  upgrade drops Full Court saves for the paired-lineup score contract and keeps
  profile stores. The version-32 layout removes the retired Hoop Legacy tables;
  version 35 adds the Hot Seat tables. Version 36 resets the obsolete
  single-save Hot Seat stores (`hotSeatActive`, `hotSeatScenarioRecords`), drops
  the retired standalone Full Court and Rewrite stores (`fullCourt*`,
  `rewrite*`), and starts the named-slot layout while preserving profiles and
  unrelated mode saves. Version 37 (Franchise Universe rename) resets the
  named-slot saves into `universeRuns`/`universeSlotSummaries`/`universeActive`
  (the `hotSeat*` slot stores are dropped; `hotSeatScenarioRecords` keeps its
  name) while preserving profiles and unrelated mode saves. Do not restore
  historical migrations or reintroduce retired stores.
- **Franchise Universe save layout.** Dexie v37 stores each named run's full
  validated `UniverseState` in `universeRuns` (key `runId`), lightweight
  save-manager metadata in `universeSlotSummaries` (key `runId`, index
  `updatedAtIso`: name, timestamp, season, user team, optional scenario id,
  kind), and only a durable pointer in `universeActive` (`recordId`, id
  `active`, `runId`). `listSlots` reads only summaries so it never loads full
  saves and corrupt/unreadable rows are isolated from healthy slots.
  `hotSeatScenarioRecords` (key `scenarioId`) remains the global scenario
  record store: legacy Hot Seat best/final records plus Rebuild Rush personal
  records (`rebuildRush`: attempts/completions, best result, fastest finish,
  bonus stars, best season record, championships) keyed by Rebuild Rush
  scenario id. `createSlot` creates and activates without replacing;
  `selectSlot`, `renameSlot`, and `deleteSlot` mutate slots/summaries/pointer
  atomically, and `deleteSlot` retains scenario records.
  `saveRun` is a revision compare-and-swap against the active slot, so stale
  or cross-tab writes fail; the frozen outcome capture commits in the same
  transaction as the state write.
- **Record envelopes**: every stored record carries its domain
  `saveSchemaVersion`. Readers raise unsupported-version errors through the
  mode's load error; never silently delete or rewrite a record on read.
- **Atomic commits**: checkpoint writes commit in one transaction; pending
  blocks are deleted in the same transaction as the state they supersede.
  Never commit state and clear pendings separately.
- **Cap Rush save layout.** Save schema 5 stores the immutable `locked` inputs
  once in `capRushLockedInputs` (`{ runId, digest, locked }`) and keeps only a
  `{ runId, digest }` reference in `capRushActive`. League boxes live once in
  `capRushLeagueGames` (Dexie v34 dropped the duplicate `capRushLeagueResults`
  and `capRushLeagueAggregates` stores); `listLeagueResults` and
  `readLeagueAggregate` derive from `capRushLeagueGames`. Only save schema 5 is
  readable: an older active row reports `unsupported` so the player abandons
  that run, and older completed history rows are skipped so the history list
  still loads. Discard must remove only the run's rows; never clear profile
  stores when rejecting an old save.
- **Cap Rush worker wire**: a job carries `locked` on the first request a
  worker sees for a run and only `runId` afterwards. `hasLeague` tells the
  parallel wrapper how to partition without the locked payload.
- **Validate on read**: records parse with Zod at read time, and reconciliation
  audits detect drift. Do not silently accept malformed records.
- **Shared repository helpers**:   `repositories/support.ts` owns record
  envelopes, parse helpers, scoped compound-index reads and deletes, canonical
  JSON equality (`canonicalEquals`, also used for command receipts),
  `repositories/dexie-stores.ts` owns the per-version Dexie store maps and
  upgrade clearing, and `repositories/profile-awards.ts` owns challenge
  profile-game recording plus achievement awarding inside save transactions,
  command-row dedupe planning, verified-preserving result upserts, and
  revision/digest guards; it also owns version-literal
  diagnostics and versioned record parsing (`parseVersionedRecord`), which
  classify stale-format saves as `unsupported` instead of `corrupt`.
  `repositories/save-envelope.ts` owns the
  shared compare-and-swap commit order (`classifyAdvance`, plus
  `settledAdvanceResult` for the shared replay/conflict arms), the shared outcome
  receipt validation (`assertExpectedRevision`, `assertOutcomeIdentity`,
  `assertOutcomeRevisions`), and the `SaveLoadError`, `SaveConflictError`, and
  `SaveStaleError` bases that mode repositories extend; table sets and artifact
  shapes stay per mode. Extend these instead of duplicating. Profile achievement
  math (`applyProfileGame`, `applyProfileMatch`, `applyAchievementUnlocks`)
  lives in `@hoop-rush/engine` (`src/profile.ts`); repositories only record
  results idempotently inside the owning transaction.

## Testing

- Package tests: `bun run --filter @hoop-rush/persistence test:run`
- Use single-file runs when iterating: `bun test <path>`
