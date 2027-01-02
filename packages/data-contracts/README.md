# @hoop-rush/data-contracts

Runtime Zod schemas, version literals, ids, and wire/protocol shapes shared by
every package. This package is the single source of truth for domain shapes
and for the version constants that storage records and workers embed.

## Boundary rules

- May import `zod` only. No I/O, no framework imports.
- Storage record wrappers belong in `@hoop-rush/persistence`; worker messages
  and simulation artifacts belong here.
- Version literals live in `src/versions.ts` (1.0 surface),
  `src/season-versions.ts` (shared draft-catalog and projection artifacts),
  and per-domain files (`havoc-versions.ts`, `universe-versions.ts` internal,
  `universe-edition-versions.ts`).
  Never hardcode a version literal elsewhere. Import the constant so a bump
  fails closed in TypeScript.

## Layout

- `src/index.ts`: the public surface (generated barrel — run
  `bun run barrels` after adding/removing schema files).
- `src/ids.ts`, `src/versions.ts`, `src/season-versions.ts`: brands and
  versions.
- `src/season-hash.ts`: pure-TypeScript canonical JSON encoding and
  UTF-16-prefix digests used by mode digests.
- Domain groups: `bracket.ts`, `classic.ts`, `player-season.ts` (players
  index + face index), `season-*.ts` (hash, identity, versions, the shared
  draft catalog, and the split playoff-profile artifact), `havoc-*.ts`,
  `franchise.ts`, `trade.ts`, `offseason.ts`, `player-progression.ts`,
  `prospect-gen.ts`, `franchise-universe-setup.ts`, `universe-*.ts` /
  `rebuild-rush.ts` (full-roster Franchise Universe state, setup, worker,
  Hot Seat/Rebuild Rush scenarios), `universe-edition-*.ts` (Universe
  edition arcade: franchises, league, game, rules, versions),
  `full-court-*.ts` (game/tape/health/league/season schemas retained for the
  full-roster league-game kernel; standalone Full Court is retired),
  `projection.ts`, `league.ts`, `league-worker.ts`, `lineup*.ts`,
  `simulation.ts`, `era-sim-profile.ts`, `manifest.ts`.
- `src/loaders/`: packaged-artifact parsing helpers used by the web client
  (`draft-catalog.ts`, `manifest.ts`, `players-index.ts`, `verify-hash.ts`).
  `canonicalJsonData` and `canonicalJsonDataDigest` accept `JsonData` that has
  already passed the owning runtime schema. They preserve the canonical bytes of
the dense JSON objects and arrays used by game contracts: object keys use
JavaScript UTF-16 ordering, and the digest keeps the existing four FNV streams
and prefixes (the prefix is hashed code-unit by code-unit, as UTF-16LE, before
the canonical text). The general `canonicalJson(unknown)` function keeps its
existing TypeScript behavior for other callers, including non-JSON values and
immutable descendant reuse.

Canonical parity against frozen vectors runs in ordinary CI
(`src/season-hash.test.ts`).

## Verification

```text
bun test <path>
bun run --filter @hoop-rush/data-contracts check
bun run hoop-rush data validate
```

Changing a schema or version constant means updating every consumer in the same
change: persistence records, engine handlers, web transports, and worker wires.
