<div align="center">

<img src="branding/App_logo.png" alt="Hoop Rush: Universe" width="140" />

# Hoop Rush: Universe

### Every dynasty has a first loss. **Make yours never.**

The new edition of Hoop Rush: build a five, run a franchise, chase a perfect
82-game season — in a fresh, local-first app with its own saves and its own
storage namespace.

<br />

*Build your dream five. Chase the perfect season.*

</div>

---

## What you're playing

Hoop Rush: Universe is a **local-first basketball simulation**. You draft real
player seasons, manage rosters, and sim **possession by possession** through
the shared engine. Box scores, fatigue, matchups, and streaks come out of the
sim, not from scripted story beats. Progress **saves in your browser**
(IndexedDB) under the Universe namespace (`hoop-rush-universe-v1`) — fresh
saves, never the Legacy edition's database. No account, no network play.

This edition has **no multiplayer, no Supabase, and no Cap Rush**. Those
systems exist only in the preserved Legacy edition (below).

---

## Game modes

All four primary modes are playable end to end on their real routes.

| Mode | What it is |
| --- | --- |
| **Franchise Universe** (`/franchise-universe`) | Full-roster, multi-season management: roster/rotation/coaching, waive (with confirmation and buyout preview), free-agent signings with role/minutes/raise/non-taxpayer terms, trades with counters and editable incoming offers, draft-night trades, sign-and-trade, a delegation toggle, lottery/draft/scout/UDFA/summer league, options/extensions/free-agency bids, progression to the next season, history/outcome views, wire/seat/patience/draft-preview queries. Creation offers a Fantasy Draft (12 picks) or a sandbox start. Settings cover all nine effective rules plus Rebuild locks, automation, and health. |
| **Classic** (`/classic`) | Five-round roll draft (franchise + decade per round) with one reroll per round, slot picks, and lock, flowing into the shared league: standings, stats, leaders, awards, playoffs, champion, recap, and history. After a Classic run you can start a repeatable same-seed comparison run and tune Sandbox against it. |
| **Sandbox** (`/sandbox`) | Free-build: browse the full catalog, lock any five-player lineup, then play the same shared league and tune against the same league/seed. |
| **Hoop Havoc** (`/havoc`) | Mutation offer draft (reroll/pick/lock), then the shared 30-team league with a mutated user battle path and unmutated CPU precompute, standings/stats/playoffs/history/awards, and an optional power-off comparison after round 82: same opponents, schedule, and seeds, with mutated vs. baseline records/deltas, 82 matched games, and per-player comparisons. The baseline is excluded from league projections/standings. Reloads preserve the run. |
| **Rebuild Rush** (`/rebuild-rush`) | Eight handcrafted scenario disasters with locked rules enforced, a tracker with objectives and bonuses, grading/report, and personal records that survive slot deletion. |

All league play shares one contract: **30 teams, an 82-game regular season,
1,230 games (82 user rounds + 1,148 CPU precomputed games), one user team and
29 CPU teams, 41 home / 41 away**, played as 82 rounds of 15 games. Arcade
precompute runs during the draft off a serial queue (dedicated worker/token),
merges safely, and supports cancel/retry/reload with an inline lock fallback.
Full-roster Franchise/Rebuild state is live-simulated, not frozen-precomputed.

Universe rules use a typed registry with presets and snapshots (stable IDs,
metadata, validation). The nine legacy settings map into effective full-roster
snapshots (history drift, injury frequency/severity/duration, fatigue
accumulation, incoming offers, draft-class quality, player growth, rival trade
standards). Snapshots are persisted and reconciled on load so later default
changes don't alter old saves; editable-only updates commit atomically with
state. `league.playoffTeamsPerConference` is fixed/preset-locked at 8 (the
standard 16-team bracket) — generic bracket sizes are not supported.

---

## Legacy edition

The original **Hoop Rush** (Legacy) is preserved, untouched, on the
`legacy` branch at `ac2a8a8` (`origin/legacy`). It
contains the old `apps/web` app, Cap Rush, multiplayer/Supabase, and the
Legacy deploy workflow. `main` — this branch — is Hoop Rush Universe only:
the Legacy app, Supabase stack, latency harness, and Legacy workflows have
been removed from it.

This repository's existing GitHub Pages site serves the **Legacy** edition
and remains the single live site, untouched: no Universe GitHub Pages
deployment has been run, and `UNIVERSE_PAGES_ENABLED` remains unset/guarded.
Deploying Universe to that site still requires explicit authorization plus
the variable; a separate repository/origin remains preferred for
independent live editions. See
[edition deployment](Docs/09-testing-and-operations/edition-deployment.md).

---

## Play locally

Requires [Bun](https://bun.sh) **≥ 1.5.0** (see `package.json`).

```bash
bun install
bun run dev
```

Open **http://localhost:5174**, choose a mode, and play. Root `dev`, `build`,
and `preview` all run the Universe app (`@hoop-rush/universe`).

```bash
bun run build     # production build of Hoop Rush: Universe
bun run preview   # preview the production build
bun run --filter @hoop-rush/universe test:run   # Universe app tests
bun run --filter @hoop-rush/universe check      # typecheck the app
```

---

## For developers

**Stack:** SvelteKit (static adapter) · TypeScript · IndexedDB saves (Dexie)
· Web Workers for long sims · Bun workspaces and test runner.

```
apps/universe             → Hoop Rush: Universe web app (routes, modes, saves, UI)
packages/application      → mode sessions & shared command runtime (framework-free)
packages/engine           → basketball & mode logic
packages/data-contracts   → schemas & packaged data
packages/persistence      → local saves (Dexie) and Universe edition stores
packages/importer         → NBA data import pipeline
packages/test-fixtures    → deterministic test builders
tools/cli                 → `hoop-rush` CLI (sim, audit, data, calibration)
```

| Command | Purpose |
| --- | --- |
| `bun run dev` / `bun run build` / `bun run preview` | Run, build, and preview Hoop Rush: Universe |
| `bun run check` / `bun run lint` | Typecheck & lint (all workspaces) |
| `bun run test` / `bun run test:run` | Full per-workspace test gate (`bun run test:watch` for watch mode) |
| `bun run verify` | Changed-package scoped check + lint + tests (agent gate; `--plan` previews scopes) |
| `bun run verify:ci` | Full static + test gate (what CI runs) |
| `bun run agent doctor` | Verify representative workspace dependencies resolve |
| `bun run hoop-rush` | CLI: sim, audits, perf (`perf universe` for this edition), and data tools (`bun run hoop-rush help`) |

**Guides:** root [AGENTS.md](AGENTS.md) (agent defaults) ·
[apps/universe/AGENTS.md](apps/universe/AGENTS.md) (app structure, namespaces,
routes) · [Universe edition architecture](Docs/02-architecture/universe-edition.md) ·
[edition deployment](Docs/09-testing-and-operations/edition-deployment.md) ·
[scripts/README.md](scripts/README.md) (verify harness and root tooling).

Storage namespaces are centralized in `apps/universe/src/lib/edition.ts`:
IndexedDB `hoop-rush-universe-v1`, localStorage prefix `hoop-rush-universe:`,
image cache `hr-universe-images-v1`. Universe code never reads, clears, or
upgrades Legacy stores (`hoop-rush-saves-v3`, pool cache `hoop-rush`, image
cache `hr-images-v1`), and there is no migration between editions. Saves use
named slots/summaries with an active pointer and CAS revision; digests for
rules, each game result, and CPU precompute are verified on load/create/save;
duplicate storage IDs are rejected, corrupt/unsupported saves are isolated,
and selecting a slot validates before moving the active pointer. The run
header is stripped (~655 KB) and game rows are normalized into `leagueGames`
(CPU ~5.4 MB / 1,148 rows, user 82, playoff 82; Havoc baseline rows use the
`hb-` prefix with scope `havoc-baseline`). Scenario records are captured
atomically inside save transactions and survive slot deletion.

Playback is shared via `GamePlayback.svelte` with pure adapters: a recorded
period-score timeline for Classic/Sandbox (stored on results) and recorded
full-court tape trip frames for Franchise single-game replays right after
simming (transient — cleared on reload/next sim/non-record dispatch, never
resimulated or invented). Havoc's battle path honestly shows an unavailable
note (box/comparison remain); older games without playback show a static box
plus note. Franchise History boxes persist.

## Performance

Measured with `bun scripts/bench-universe.mjs --samples 1` (Bun 1.4.4,
Windows x64, Ryzen 5 9600X, real catalog/profile, 1 cold + 1 warm sample;
the script prints full numbers on each run, and with a single warm sample
after playback capture these are illustrative of this checkout): league
creation ~94.0 ms warm (schedule ~2.1 ms + CPU teams ~92.0 ms); create
sandbox run ~75.8 ms; draft five ~383.1 ms (first pick ~75.1 ms, remaining
~308.0 ms); CPU precompute (1,148 games) ~798.6 ms; lock with precompute
~433.1 ms; time to first result wall ~1.88 s (components sum ~1.79 s); full
82 user rounds ~148.4 ms; playoffs (4 rounds) ~166.8 ms; summary projection
~157.0 ms (`projectUniverseLeague` ~5.36 ms); sequential full 1,230-game
league ~611.8 ms (n=1). Locked state JSON is ~6.06 MB (CPU games ~5.40 MB,
stripped header ~654 KB); complete state ~7.72 MB (user results ~1.11 MB /
82 including recorded playback; playoff results ~549 KB / 82; CPU games
~5.40 MB). With fake-indexeddb: create 10.25 ms, precompute attach commit
316.6 ms, lock commit 211.1 ms, one-user-round delta commit 312.4 ms,
loadRun 190.3 ms, listSummaries 0.61 ms; runs row ~655 KB, `leagueGames`
1,149 rows ~5.67 MB (CPU 1,148 rows ~5.66 MB + 1 user row ~14 KB at that
checkpoint). An earlier in-browser check (before playback capture) observed
two completed saves at ~10.1 MB total with complete-run load ~123–139 ms.
The worker structuredClone proxy is ~31.6 ms full state vs. ~0.017 ms token
(25 samples), not a real browser worker measurement. Committed Legacy
baselines for context: challenge82 20.56 ms, full Universe season ~24.2 s,
save ~822 KB. No broad speedup beyond these matched workloads is claimed;
fake-indexeddb and browser numbers are reported separately.

## Verification (actually run)

- `bun run verify:ci` — 21/21 PASS.
- `bun run build` — PASS (build ~113 MB including precompressed assets).
- `bun run hoop-rush data validate` — PASS (8,064 draft candidates, 67
  seasons / 23,234 players, 7 era profiles).
- `bun run agent doctor` — PASS; `bun run test:agent` — 13 pass.
- App tests: 193 pass; engine universe: 29 pass (both included in
  `verify:ci`).
- Browser smoke (lead): home/mobile, Classic full
  draft → lock → 82 games → playoffs → champion → recap/save/reload, Havoc
  draft → lock → 82 → playoffs → comparison → reload, Franchise create →
  single sim replay (5-slot batch + 1-game recorded playback), Rebuild shelf,
  saves/history/settings with lite persistence, mobile 390 px home/Havoc
  layout. Visual checks for the newest Franchise dialogs may be partial;
  tests and build pass.

## Known limitations

- Havoc battle playback is unavailable (no compatible raw `GameResult`/tape);
  box scores and the power-off comparison remain available.
- Franchise tape replay is transient until reload/next sim; History boxes
  persist. Recorded playback is fact playback (period timeline / tape trips),
  not full 3D or interactive controls.
- Branch/duplicate saves are not supported (the adapter throws a clear
  unsupported error; the UI hides the action).
- Generic playoff team counts beyond 8 per conference are not implemented;
  the rule is fixed/preset-locked at 8.
- Full-roster modes reuse the full-court simulation kernel and franchise
  engine; legacy-named technical kernel schemas are preserved as
  infrastructure, not as an old mode surface.
- CPU game rows make completed arcade saves ~5–7 MB despite the stripped run
  header and monotonic delta commits — a possible future compaction target.
- No online multiplayer or Supabase in this edition. The Legacy public Pages
  site remains the single live site and untouched; no Universe GitHub Pages
  deployment has been run and `UNIVERSE_PAGES_ENABLED` remains unset/guarded
  — deploying Universe to that site still requires explicit authorization
  plus the variable. A separate repository/origin remains preferred for
  independent live editions. `origin/legacy` is frozen/pushed at `ac2a8a8`;
  `main` is the New-edition line replacing `main` on GitHub (this final
  cutover commit). Root `dev`/`build`/`preview` target
  Universe; CI `verify.yml` no longer runs `test:slow`, and the perf workflow
  runs perf universe.

---

<div align="center">

<sub>Made with a love of credible box scores.</sub>

</div>
