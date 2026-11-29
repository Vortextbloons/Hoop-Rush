# Hoop Rush: web app guide

Package overview and verification commands: **README.md**.

SvelteKit client: renders state, gathers intent, issues typed commands. All
basketball rules come from `@hoop-rush/engine`. Never re-implement simulation,
selection, or accounting logic here. Dependency direction is one-way: web
imports engine, never the reverse.

## Mode layout

- Mode code lives under `src/lib/features/<mode>/` (mode views, presenters,
  controllers, transports, runners, and composition). Shared UI primitives stay
  in `src/lib/components/`; shared helpers (ids, data, sleep, draft
  presentation/fit/slots, player refs, source-player profile mapping in
  `src/lib/players/source-player-profile.ts`, formatting in `src/lib/format.ts`,
  run preamble, supabase runtime, membership storage) stay in `src/lib/`.
  `src/lib/components/PlayerProfileDialog.svelte` is the shared profile dialog;
  Cap Rush apron/projection math stays in
  `src/lib/features/cap-rush/cap-rush-player-profile.ts`.
- `src/lib/portraits/` owns fiction-player portraits: manifest and URL
  resolution against the published library, the Cache Storage asset cache,
  franchise jersey palettes, character-creation browsing (`PortraitPicker`),
  and the TypeScript mirror of the factory's jersey recolour. `PortraitFace`
  is the shared renderer; it never blocks gameplay when an asset is missing.
- `src/lib/gamecast/` owns neutral playback. The five-man `GameResult` helpers
  live beside the home/away battle selectors, feed folding, box folding, and
  `GamecastBattleBox.svelte`, which Havoc multiplayer and Cap Rush share. Keep
  mode labels, controls, and series-specific stats in `features/<mode>/`.
- Mode sessions live in `@hoop-rush/application` behind ports:
  `challenge/`, `cap-rush/`, `cap-rush-multiplayer/`, `full-court/`, `havoc/`,
  `draft-duel/`, `fixed-five/`, `havoc-multiplayer/`,
  and `multiplayer/` (lobby). Web
  composes them with browser adapters. Do not reintroduce Dexie, workers, or
  localStorage into the application package.
- `challenge/`: classic/sandbox run views and the worker job transport.
- `cap-rush/`: Cap Rush draft, season, postseason, and playback views with
  their state presenters and the parallel worker runner.
- `full-court/`: Full Court Standard draft and season hub, local save
  composition, and regular-season and playoff worker transport. The
  durable active-run pointer is Dexie
  (`fullCourtDraftRepository.loadActiveRunId` / `saveActiveRunId` /
  `clearActiveRunId`), not localStorage. Opening a run is read-only;
  `startSeason()`, `startPlayoffs()`, and `finishRun()` are explicit.
- `hoop-legacy/`: the local universe library and V1 career route, their
  presentation contracts, and the browser controllers that compose the Dexie
  universe and library repositories with the season worker. The library lists
  named saves, opens each save in its own journey controller, archives and
  resumes saves, and exports or restores backup files; the selected universe id
  is remembered locally. Opening a save reads only the saved universe, career,
  season checkpoint, and completed summary; packaged roster and profile data
  load when creating the league. The career view owns the athlete dashboard,
  pregame approach decision, bounded Simulate Career/Next Game batches, shared
  Gamecast watch path, standings, awards, and season recap. Advancing derives
  every worker request from the pinned roster and profile stored with the
  universe and commits through the shared season commands.
- `cap-rush-multiplayer/`: Cap Rush room views, auction draft controller,
  presenter, transport, runner, and derived state.
- `havoc/`: havoc views, presenters, runner (transport), and service
  composition.
- `draft-duel/`: presenter/controller, Supabase transport, worker runner,
  playback selectors, views, and the `createDraftDuelSession` composition.
- `fixed-five/`: transport, runner, room-state selectors, draft/result views,
  and the room controller that composes `FixedFiveRoomSession`.
- `havoc-multiplayer/`: Havoc room views, presenter, transport, runner, and
  `createHavocMultiplayerSession` browser composition.
- `multiplayer/`: shared lobby transport, layout-owned lobby context,
  `MultiplayerLobby`, `RoomShell`, lazy room loading, and error/invite helpers.
  Polling and navigation intents come from the one `LobbySession` owned by
  the root layout. Room views consume it and never start lobby timers.
- `src/lib/modes/catalog.ts`: explicit typed registration for discovery,
  formats, routes, and lazy mode adapters. Settings schemas and IDs live in
  data-contracts. Keep mode-specific branches out of the shared lobby and shell.
  Adding or retiring a mode follows the ordered cross-package checklist in
  `Docs/architecture/mode-support.md`; retirement must not delete profile
  achievement ids, Supabase migrations, or stored history rows.

## Worker boundaries

- Workers live in `src/workers/` (`challenge-worker.ts` and the other mode
  workers). Both ends validate messages with Zod. Keep the worker and
  runner envelope schemas in sync with the `@hoop-rush/data-contracts` worker
  schemas.

## Persistence

- Saves go through `@hoop-rush/persistence` repositories composed by
  `getPersistence()` in `src/lib/persistence.ts`, one `HoopRushDatabase`
  instance on the `hoop-rush-saves-v2` namespace. Do not construct repository
  databases ad hoc. Web has two other direct Dexie uses: the
  content-addressed asset cache (`src/lib/pool-cache.ts`), which hash-verifies
  packaged data, and the `liveQuery` subscription in
  `src/lib/features/profile/AchievementReveal.svelte`.
- `apps/web/static/data/**` is generated build-time data. Never edit it by hand.
  Regenerate through the CLI (`bun run hoop-rush import ...`, `gen-*` package
  scripts) and run `bun run hoop-rush data validate`. `static/data/collection/`
  is the packaged **player catalog** (`loaders/collection-catalog.ts` and
  `collection*` schemas in data-contracts), not the removed Ultimate Run mode.

## High-risk files (read top to bottom before editing)

- `src/routes/classic/+page.svelte` and `src/routes/sandbox/+page.svelte`:
  keep the `mounted`-flag discipline. Post-destroy async writes or navigation
  without the guard break with Svelte update-depth errors.
- `src/lib/features/challenge/challenge-job.ts`: worker transport only
  (request ids, wire validation, termination). Reveal pacing, acceptance, and
  promotion live in `ChallengeSession`. Keep the transport's callback contract
  aligned with the application job port.
- `src/lib/features/havoc/havoc-runner.ts`: worker transport only. Command
  dispatch, digest verification, acceptance, and publication live in
  `HavocSession`; the web `havoc-service.ts` only composes ports.
- `packages/application/src/fixed-five/session.ts` and
  `src/lib/features/fixed-five/fixed-five-room-controller.svelte.ts`: the
  room page renders only. Transport resume/subscribe, command submission, the
  worker pipeline, verification receipts, and timers live in the session.
  Keep the authoritative room log single-sourced there, and keep the
  controller's `defaultSessionDeps` complete (buildTeam, ids, friendly error,
  guard storage).
- `packages/application/src/draft-duel/session.ts` and
  `src/lib/features/draft-duel/draft-duel-presenter.svelte.ts`: command
  dedup/retry stamps, deadline autopick, game pipeline, and verification live
  in the session; playback and transients live in the presenter.
  `draft-duel-session.ts` is composition only.
- `src/lib/supabase-runtime.ts`: shared Supabase client cache, anonymous auth,
  env validation, realtime room registry, and transient broadcast plumbing.
  `*-transport.test.ts` conformance suites pin RPC names and arguments. Change
  transport plumbing without changing the deployed protocol.

## Verification

- Typecheck: `bun run --filter @hoop-rush/web check` (watch: `bun run check:watch:web`)
- Single test: `bun test <path>`
- Run unit tests in the package dir (`bun test`).
