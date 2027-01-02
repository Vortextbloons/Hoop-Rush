# Hoop Rush: persistence package guide

Package overview and verification commands: **README.md**.

IndexedDB/Dexie repository for the Universe edition app: one edition
repository (`DexieUniverseEditionRepository` over `UniverseEditionDatabase`)
serves Franchise Universe, Rebuild Rush, Classic, Sandbox, and Havoc saves.
Record-level schemas live here; domain schemas live in
`@hoop-rush/data-contracts`.

## Hard rules

- **Schema source of truth**: `@hoop-rush/data-contracts/src/`. Storage wrappers
  in `src/schemas/` add only record-level envelope fields. Never re-declare a
  domain schema or enum that data-contracts already exports.
- **Version constants**: import version literals from data-contracts
  (`UNIVERSE_EDITION_SCHEMA_VERSION`, `UNIVERSE_STATE_SCHEMA_VERSION`). Do not
  hardcode version numbers. TypeScript fails closed when a constant bumps.
- **Storage namespace**: the only database this edition opens is
  `hoop-rush-universe-v1`. Legacy databases are never read, cleared, or
  migrated; there are no upgrade hooks.
- **Validate on read**: records parse with Zod at read time. Readers raise
  unsupported-version errors and never silently rewrite a record.
- **Atomic commits**: checkpoint writes commit in one transaction, guarded by
  revision compare-and-swap (`SaveStaleError` / `SaveConflictError`).
