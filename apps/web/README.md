# @hoop-rush/web

The SvelteKit client. Views render authoritative snapshots and gather intent;
they never re-implement basketball rules or persistence policy. See **AGENTS.md**
in this package for mode layout, worker boundaries, and high-risk files.

## Layer rules

```text
routes/ and lib/features/<mode>/  ->  @hoop-rush/application sessions  ->  engine
                                       ^ persistence, workers, assets are ports
```

- Mode code lives under `src/lib/features/<mode>/` (challenge, cap-rush,
  cap-rush-multiplayer, franchise-universe, havoc, fixed-five,
  havoc-multiplayer, portrait-creator, profile).
  Shared room entry and presentation infrastructure lives in
  `src/lib/features/multiplayer/`. The retired standalone Full Court and
  Rewrite routes (`routes/full-court/`, `routes/rewrite/`) are redirects into
  Franchise Universe (Fantasy Draft / historical challenges).
- `src/lib/modes/catalog.ts` registers discovery, formats, preserved routes,
  and lazy settings and room adapters. Add modes through this catalog and their
  validated data-contracts settings; shared entry and shell views stay generic.
- Players create or join mode rooms directly from `/multiplayer`; each room owns
  its 4-digit code and lobby phase. Room layouts scope mode sessions.
- Mode sessions (`ChallengeSession`, `CapRushSession`,
  `CapRushMultiplayerSession`, `HavocSession`,
  `FixedFiveRoomSession`, `HavocMultiplayerSession`, and the Franchise
  Universe session under `franchise-universe/`) live in
  `@hoop-rush/application` behind ports. Web composes them with browser
  adapters. Do not reintroduce Dexie, workers, or localStorage into the
  application package.
- Shared UI primitives stay in `src/lib/components/`, and shared helpers (ids,
  data, player refs, draft presentation/fit/slots, supabase runtime, membership)
  stay in `src/lib/`. Use the primitives in `src/lib/components/ui/` and the
  shared basketball presentation in `src/lib/components/basketball/`. See
  `src/lib/components/ui/README.md` for usage and mode-theme examples.
- Workers live in `src/workers/`. Both ends validate messages with Zod, and the
  messages must match `@hoop-rush/data-contracts` worker schemas.
  `src/lib/workers/one-shot-worker.ts` handles single-result requests. Havoc and
  Cap Rush compose `streaming-worker.ts` for serial result handlers, worker
  reuse, cancellation, and guarded settlement. Mode adapters specify
  concurrency, malformed-message, and error-draining policies.
- Test doubles stay under `testing/` directories (`src/lib/testing/`,
  `src/lib/features/havoc/testing/`) and only tests import them.

## Persistence and data

- Saves go through `@hoop-rush/persistence` repositories composed by
  `getPersistence()` in `src/lib/persistence.ts`, one `HoopRushDatabase` on the
  `hoop-rush-saves-v3` namespace. The only other direct Dexie uses are the
  content-addressed asset cache (`src/lib/pool-cache.ts`) and the `liveQuery`
  subscription in `src/lib/features/profile/AchievementReveal.svelte`.
- `static/data/**` is generated. Never edit it by hand. Regenerate with the CLI
  (`bun run hoop-rush import ...`, package `gen-*` scripts) and run
  `bun run hoop-rush data validate`. `static/data/collection/` is the packaged
  **player catalog** (`collection*` schemas in data-contracts), not the removed
  Ultimate Run mode.

## Verification

```text
bun run --filter @hoop-rush/web check        # svelte-check (full, no cache)
bun run --filter @hoop-rush/web lint
bun run --filter @hoop-rush/web test:run
bun test <path>
bun run build
```

Journeys that need a browser (classic draft into a run, havoc run, multiplayer
room) are manual smoke checks. Browser automation was removed.
