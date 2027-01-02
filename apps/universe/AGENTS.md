# Hoop Rush: Universe app guide (`@hoop-rush/universe`)

The standalone New-edition web app on `main`: SvelteKit 3 / Svelte 5 /
Tailwind 4 with the static adapter, its own saves, storage namespace, routes,
and UI. Root `bun run dev|build|preview` target this app. Parent rules live in
the root [AGENTS.md](../../AGENTS.md); architecture and deployment facts live in
[universe-edition.md](../../Docs/02-architecture/universe-edition.md) and
[edition-deployment.md](../../Docs/09-testing-and-operations/edition-deployment.md).

## Structure and ownership

- **Routes** (`src/routes/`): `/` home, `/franchise-universe`, `/classic`,
  `/sandbox`, `/havoc`, `/rebuild-rush`, `/saves`, `/history`, `/settings`,
  `/profile`. Each mode route owns that mode's playable screen (all four
  primary modes are end-to-end; none is a placeholder shell); home reads the
  mode registry in `src/lib/modes/catalog.ts` (single source for home, nav,
  route shells). Franchise/Rebuild active scope is gated by `expectedKind`;
  `league.playoffTeamsPerConference` is fixed/preset-locked at 8.
- **Features** (`src/lib/features/`, `franchise/`, `modes/`, `saves/`,
  `players/`, `data/`, `assets/`, `universe/`): mode view-models, save
  view-models/storage helpers, and edition integration code. Basketball rules
  and accounting belong in `packages/engine`, progression in
  `packages/application`, persistence behind `packages/persistence` — this app
  is presentation, routing, and transient/session state.
- **Owned shared UI** (`src/lib/components/ui/`, plus `basketball/` and
  `league/`): this app owns its primitives. Reuse them; never alias or import
  components from the Legacy app.
- **Workers** (`src/workers/`, `src/lib/workers/`, `src/lib/franchise/`):
  long simulations run in Web Workers behind the worker protocols there.
  Keep message shapes typed and test them with the worker tests. Arcade CPU
  precompute runs during the draft off a serial queue (dedicated worker/
  token) with cancel/retry/reload and an inline lock fallback.
- **Playback** (`src/lib/components/basketball/GamePlayback.svelte` + pure
  adapters): recorded facts only — period-score timelines (Classic/Sandbox,
  stored on results) and transient Franchise tape trips (cleared on
  reload/next sim). Never resimulate or invent frames; Havoc battle playback
  shows an honest unavailable note.
- **Assets**: tracked curated source lives in `assets/`; `scripts/stage-assets.mjs`
  copies the needed subset into `static/` at dev/build/preview time. `static/*`
  is gitignored except `static/.gitkeep` — never commit staged output, and
  never widen the staged set without checking the ~100 MB budget.

## Hard rules

- **No Legacy imports.** Nothing from `apps/web` (deleted from `main`; it
  exists only on the `legacy` branch), no Cap Rush, no multiplayer/Supabase.
- **Namespaces only via `src/lib/edition.ts`.** Every storage access goes
  through `editionStorageKey` / `editionSessionKey` and the namespace
  constants (IndexedDB `hoop-rush-universe-v1`, prefix `hoop-rush-universe:`,
  image cache `hr-universe-images-v1`, pool cache
  `hoop-rush-universe-cache-v1`). Never hard-code a key, and never open,
  clear, upgrade, or delete a Legacy store (`hoop-rush-saves-v3`, `hr-images-v1`).
- **No unasked destructive storage changes.** No clearing/migrating/deleting
  existing Universe saves unless the user explicitly asks. Fresh saves only;
  no Legacy import or upgrade path.
- Respect `BASE_PATH` for builds (set by the Pages workflow); dev serves on
  port **5174** with strict port matching.
- **Settings** live in the fresh `hoop-rush-universe:` namespace; Lite/
  Reduced Motion are real persisted settings applied on app load + CSS (the
  dead sim-speed setting was removed). Waive confirmations, SaveShelf single
  primary action/busy disabling, and DialogShell `aria-labelledby` are the
  established patterns — reuse them.

## Checks

```sh
bun run --filter @hoop-rush/universe dev       # http://localhost:5174 (stages assets first)
bun run --filter @hoop-rush/universe build     # production build into build/
bun run --filter @hoop-rush/universe check     # svelte-check (typecheck)
bun run --filter @hoop-rush/universe test:run  # bun test (edition, view-models, workers, storage)
bun run --filter @hoop-rush/universe lint      # eslint
bun run --filter @hoop-rush/universe stage     # restage static assets after assets/ changes
```

Extend tests beside the code (`*.test.ts`) for namespace isolation, save/resume,
worker protocols, and view-model risks. Inspect changed UI at desktop and
narrow widths, including the primary action, dialogs, and playback.
