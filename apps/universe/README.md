# Hoop Rush: Universe (`@hoop-rush/universe`)

The standalone **Hoop Rush: Universe** web edition: an independent SvelteKit
client app (SvelteKit 3 / Svelte 5 / Tailwind 4 / `adapter-static`) with its
own saves, its own storage namespace, and its own shared UI foundation. It
shares nothing at runtime with the Legacy edition (preserved on the `legacy`
branch) — no legacy imports, no multiplayer, no Cap Rush. All four primary
modes are playable end to end on their real routes.

## Run

```sh
bun install                                  # from the repo root, once
bun run --filter @hoop-rush/universe dev     # http://localhost:5174
bun run --filter @hoop-rush/universe build
bun run --filter @hoop-rush/universe check
bun run --filter @hoop-rush/universe test:run
bun run --filter @hoop-rush/universe lint
```

`dev`, `build`, and `preview` stage static assets first (see below).

## Routes

| Route                | Purpose                                                   |
| -------------------- | --------------------------------------------------------- |
| `/`                  | Home: mode stage (tabs), all-modes grid, saves/profile/history entries |
| `/franchise-universe`| Franchise Universe: full-roster multi-season management (Fantasy Draft 12 picks or sandbox start), trades/FA/draft/offseason, history |
| `/classic`           | Classic: 5-round roll draft (reroll, slot picks, lock) → shared 82-game league → playoffs/champion/recap/history; same-seed comparison runs |
| `/sandbox`           | Sandbox free-build: full catalog browser + lineup lock → same shared league/seed; tune against Classic |
| `/havoc`             | Hoop Havoc: mutation offer draft (reroll/pick/lock) → shared league (mutated user path, unmutated CPU) → optional power-off comparison after round 82 |
| `/rebuild-rush`      | Rebuild Rush: 8 locked-rule scenarios, tracker/objectives/bonuses, grading/report, personal records |
| `/saves`             | Save slots for this edition                               |
| `/history`           | Completed runs in this edition                            |
| `/settings`          | Edition preferences                                       |
| `/profile`           | Edition profile                                           |

Mode routes run real sessions (see the mode inventory in
[module-map.md](../../Docs/02-architecture/module-map.md)); utility routes
(`/saves`, `/history`, `/settings`, `/profile`) are implemented screens. The
mode registry is `src/lib/modes/catalog.ts` — home, nav, and route shells
read from it. Franchise/Rebuild active scope is gated by `expectedKind`.

All league modes share one contract: 30 teams (1 user + 29 CPU), 82 games
each (41H/41A), 1,230 regular games (82 user + 1,148 CPU precompute) in 82
rounds of 15. Arcade precompute runs during the draft off a serial queue
(dedicated worker/token), merges safely, and supports cancel/retry/reload
with an inline lock fallback; full-roster Franchise/Rebuild is live-simulated
state, not frozen precompute. Playback uses shared `GamePlayback.svelte`:
recorded period-score timelines for Classic/Sandbox and recorded full-court
tape frames for Franchise single-game replays (transient, never resimulated);
Havoc battle playback is honestly unavailable. Lite/Reduced Motion are real
persisted edition-namespaced settings applied on app load + CSS.

## Edition namespace (storage isolation)

All browser storage in this app is namespaced by `src/lib/edition.ts`:

- IndexedDB: `hoop-rush-universe-v1`
- localStorage prefix: `hoop-rush-universe:`
- sessionStorage prefix: `hoop-rush-universe-session:`
- image cache: `hr-universe-images-v1`
- pool-cache DB: `hoop-rush-universe-cache-v1`

`src/lib/edition.test.ts` proves these never equal the legacy identifiers
(`hoop-rush-saves-v3`, `hoop-rush:`, `hr-images-v1`, pool cache `hoop-rush`).
Every storage access routes through `editionStorageKey` /
`editionSessionKey` and the namespace constants — never hard-code a key, and
never touch a legacy key. Saves: named slots/summaries/active pointer, CAS
revision, ledger replay/conflict, rule/game/precompute digests verified on
load/create/save, duplicate storage-ID collisions rejected, corrupt/
unsupported saves isolated, select-slot validates before moving the active
pointer. The run header is stripped (~655 KB) with normalized `leagueGames`
rows (CPU ~5.4 MB/1,148, user 82, playoff 82; Havoc baseline `hb-` rows,
scope `havoc-baseline`). Branch/duplicate saves are unsupported (adapter
throws; UI hides the action).

## Static assets (staged, curated)

`scripts/stage-assets.mjs` copies only the assets this edition needs from
the tracked `apps/universe/assets/` tree into `apps/universe/static` at
dev/build/preview time:

- `data/manifest.json`, `data/draft-catalog.json`, `data/face-index.json`
- `data/era-sim/*`, `data/franchise-universe/catalog.json`
- `fonts/*`, app icons/favicons
- `images/modes/{classic,sandbox,havoc,franchise-universe}` and the matching
  `images/heroes/*`, plus `images/README.md` credits

Deliberately excluded: `pools/`, `collection/`, `rewrite/`, `opponents/`,
`projection/`, `shared/`, other generated catalogs, and every
multiplayer / cap-rush / rewrite / full-court image. The curated source set
is tracked in `assets/` (~86 MB); staged output in `static/` is
**gitignored** (only `static/.gitkeep` is tracked) and stays well under the
~100 MB budget the script enforces. The build works immediately after
staging; re-run `bun run --filter @hoop-rush/universe stage` manually
whenever `assets/` changes.

## Shared UI

`src/lib/components/ui/` holds this edition's owned primitives (buttons,
badges, panels, mode cards, alerts, empty/loading/error states, a native
`<dialog>` shell, segmented controls, stat tiles) — see its README for the
catalog and the reasoning for owning them here instead of aliasing the
legacy app's components. League-mode compositions live in
`src/lib/components/league/`; `src/workers/` is reserved for later worker
integration.

## Design direction

Dark arena ink with a bone-white foreground and the brand's burnt-orange
primary, re-cut sharper than the legacy shell: small-radius panels, a
court-line geometry motif behind the home stage, and a per-mode accent
(gold Universe, orange Classic, teal Sandbox, pink Havoc, amber Rebuild)
carried through the shared skeleton. Display type is Barlow Condensed;
body is Inter; Roboto Mono is reserved for tiny metadata labels.
