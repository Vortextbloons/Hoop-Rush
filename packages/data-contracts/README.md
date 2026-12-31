# @hoop-rush/data-contracts

Runtime Zod schemas, version literals, ids, and wire/protocol shapes shared by
every package and the multiplayer backend. This package is the single source of
truth for domain shapes and for the version constants that storage records and
workers embed.

## Boundary rules

- May import `zod` only. No I/O, no framework imports.
- In-memory transport implementations live in `@hoop-rush/application`; this
  package retains their schemas and transport interfaces.
- Storage record wrappers belong in `@hoop-rush/persistence`; worker messages,
  multiplayer protocols, and simulation artifacts belong here.
- Version literals live in `src/versions.ts` (1.0 surface),
  `src/season-versions.ts` (shared draft-catalog and projection artifacts),
  and per-mode files (`cap-rush-versions.ts`, `cap-rush-multiplayer-versions.ts`,
  `collection-versions.ts`, `fixed-five-versions.ts`, `havoc-versions.ts`,
  `havoc-multiplayer-versions.ts`, `universe-versions.ts`).
  Never hardcode a version literal elsewhere. Import the constant so a bump
  fails closed in TypeScript.
- `src/supabase-types.gen.ts` is generated from `supabase gen types`, and
  `.github/workflows/supabase.yml` diff-checks it.

## Layout

- `src/index.ts`: the public surface.
- `src/ids.ts`, `src/versions.ts`, `src/season-versions.ts`: brands and
  versions.
- `src/season-hash.ts`: pure-TypeScript canonical JSON encoding and
  UTF-16-prefix digests used by mode and multiplayer digests.
- `src/multiplayer-protocol.ts`: the room protocol version constant
  (`ROOM_PROTOCOL_VERSION`, separate from every storage and engine version) and
  the client-side legacy-room rejection message.
- Domain groups: `run.ts`, `bracket.ts`, `classic.ts`, `player-season.ts`,
  `season-*.ts` (hash, identity, versions, the shared draft catalog, and the
  split playoff-profile artifact), `havoc-*.ts`, `cap-rush-*.ts`,
  `fixed-five*.ts`, `franchise-universe-*.ts` / `universe-*.ts` (Franchise
  Universe state, setup, and Hot Seat scenarios), `full-court-*.ts` (schemas
  retained for the Fantasy Draft variant; standalone Full Court is retired),
  `rewrite*.ts` (historical catalog source), `collection*.ts` (player catalog
  artifacts, not the removed Ultimate Run mode), `projection*.ts`, `worker.ts`,
  `league-worker.ts`.
- `src/loaders/`: packaged-artifact parsing helpers used by the web client
  (`collection-catalog.ts` for `static/data/collection/`).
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

`command-commit.ts` defines the shared Cap Rush and Havoc commit envelopes,
including the expected revision, outcome, and mode-specific artifacts.
`prepareCommandCommit` builds these envelopes without changing saved record
schemas or simulation versions.

## Verification

```text
bun test <path>
bun run --filter @hoop-rush/data-contracts test:run
```

Changing a schema or version constant means updating every consumer in the same
change: persistence records, engine handlers, web transports, worker wires, and
the multi-tab and multiplayer conformance suites.
