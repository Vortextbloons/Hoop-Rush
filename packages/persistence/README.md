# @hoop-rush/persistence

IndexedDB/Dexie persistence for the Hoop Rush: Universe edition app. One
repository serves every mode (Franchise Universe, Rebuild Rush, Classic,
Sandbox, Havoc) against the fresh `hoop-rush-universe-v1` database.
Record-level schemas live here; domain schemas stay in
`@hoop-rush/data-contracts`. See **AGENTS.md** in this package for namespace
rules and testing notes.

## Hard rules

- **Schema source of truth**: `@hoop-rush/data-contracts`. Storage wrappers in
  `src/schemas/` add only record-level envelope fields; never re-declare a
  domain schema or enum.
- **Storage namespace**: one fresh database, `hoop-rush-universe-v1`
  (`UniverseEditionDatabase`, repository `DexieUniverseEditionRepository`).
  Legacy databases are never read, cleared, or migrated by this edition.
- **Validate on read**: records parse with Zod at read time. Readers raise
  unsupported-version errors and never silently rewrite a record.
- **Atomic commits**: checkpoint writes commit in one transaction; compare-
  and-swap guards (`SaveStaleError` / `SaveConflictError` from
  `save-envelope.ts`) protect revisioned writes.
- `repositories/support.ts` owns the shared parse helpers
  (`parseRecord`, `parseVersionedRecord`, `getParsedRecord`,
  `canonicalEquals`).
- `repositories/save-envelope.ts` owns save-commit error types and envelope
  classification helpers.

## Layout

- `src/index.ts`: runtime surface (edition repository, edition record
  schemas, save-envelope errors).
- `src/repositories/`: `universe-edition.ts` (the edition repository and
  database), `support.ts`, `save-envelope.ts`.
- `src/schemas/`: `universe-edition-record.ts` (edition run/summary/history
  rows plus the hot-seat scenario record schemas).

## Verification

```text
bun test packages/persistence/src
bun run --filter @hoop-rush/persistence check
```
