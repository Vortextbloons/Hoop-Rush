# Hoop Rush: persistence package guide

Package overview and verification commands: **README.md**.

IndexedDB/Dexie repository adapters for challenge (classic/sandbox), cap-rush,
havoc, fixed-five, havoc-multiplayer, and Full Court saves.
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
- **Storage namespace**: the database is `hoop-rush-saves-v2`
  (`HOOP_RUSH_DATABASE_NAME` in `src/repositories/dexie.ts`). The previous
  `hoop-rush-saves` database is never read or migrated; do not add upgrade
  hooks for it. Databases older than version 15 reset all local saves,
  history, and profiles during upgrade. The version-25 upgrade clears every
  game-mode save table while leaving the profile stores intact. The version-31
  upgrade drops Full Court saves for the paired-lineup score contract and keeps
  profile stores. The version-32 layout removes the retired Hoop Legacy tables,
  and version 33 adds the Rewrite run and active-pointer tables without clearing
  any older saves. Version 35 adds the Hot Seat tables without clearing any
  older saves. Do not restore historical migrations or reintroduce retired stores.
- **Hot Seat save layout.** Dexie v35 adds `hotSeatActive` (`recordId`, id
  `active`, the single active save) and `hotSeatScenarioRecords` (key
  `scenarioId`) without clearing older saves. The active row stores the full
  validated `HotSeatState` only — never the historical catalog. `saveRun` is
  a revision compare-and-swap; the frozen outcome capture (latest `final`
  plus highest-score `best` per scenario) commits in the same transaction,
  and `clearActiveRun` retains scenario records so finals and best grades
  survive replay and discard.
- **Rewrite save layout.** Dexie v33 adds `rewriteRuns` (`runId, updatedAtIso`)
  and `rewriteActive` (`recordId`, id `active`) without clearing older saves.
  `rewriteRuns` stores each validated `RewriteRunState` inside a
  `saveSchemaVersion: 1` record envelope; `rewriteActive` points at the run the
  home card and scenario shelf resume. `deleteRun` removes the run and clears
  the pointer atomically when it matches.
- **Full Court save layout.** Save schema 2 stores both sides of each lineup
  pair in `outcome.lineups` for lineup-adjusted impact; the version-31 Dexie
  upgrade drops older Full Court saves because they cannot supply those facts.
  The season checkpoint lives in
  `fullCourtSeasonCheckpoints` (key `runId`) and compact results in
  `fullCourtSeasonScores` (key `[runId+gameId]`). A slot commit writes the
  checkpoint and its 15 score rows in one transaction. It requires the
  checkpoint's next slot and lock digest to match, and it validates unique
  fixtures plus 30 advancing health rows before writing. Postseason checkpoint
  rows in `fullCourtPlayoffs` advance one game at a time and save playoff scores
  and health together. Per-run coaching settings live in `fullCourtCoaching`
  (key `runId`) as a validated `FullCourtCoachingPlan`, and the pinned next-game rest and defensive
  matchup plan lives in `fullCourtNextGamePlans` (key `runId`). A guarded clear
  compares the stored plan's fixture id before deleting. The durable active-run
  pointer lives in `fullCourtActive` (key `recordId`, id `active`) and is written
  with the draft/command transaction. There is no watched-replay store: a
  watched single game replays from the tape returned by the simulation worker,
  and the recorder keeps no second stored copy of a game.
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
- **Shared repository helpers**: `repositories/support.ts` owns record
  envelopes, parse helpers, scoped compound-index reads and deletes, canonical
  JSON equality (`canonicalEquals`, also used for command receipts),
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
