# Hoop Rush Universe edition — architecture overview

Status: **the only app on `main`; all four primary modes playable end to
end**. The Legacy app/support code has been removed from `main`
(`apps/web`, `supabase/`, the latency harness, Legacy workflows, Cap Rush,
fixed-five/multiplayer, and legacy persistence/CLI/services are gone).
This document is the updatable overview for the New edition. Deployment/
storage namespaces are specified in
[edition deployment](../09-testing-and-operations/edition-deployment.md).

## Brand and branch model

- **New edition brand: Hoop Rush Universe.** The New-edition app is
  `apps/universe` (package `@hoop-rush/universe`); its build output is
  `apps/universe/build`.
- **Legacy brand: Hoop Rush** (unchanged). Legacy is preserved on its own
  branch, `legacy`, frozen at commit `ac2a8a8` (already pushed to origin).
  The `legacy` branch is the archive/reference for the original edition —
  its `apps/web`, Legacy deploy workflow
  (`.github/workflows/deploy-pages.yml`), and Legacy database
  (`hoop-rush-saves-v3`) are retained there untouched.
- **`main` is the New-edition line, replacing `main` on GitHub (this final
  cutover commit).** `origin/legacy` is frozen/pushed at `ac2a8a8`; no
  Universe GitHub Pages deployment has been run and
  `UNIVERSE_PAGES_ENABLED` remains unset/guarded, so the existing public
  Legacy Pages artifact remains the single live site, untouched. Legacy
  app/support code has been
  removed from `main`: `apps/web`, `supabase/`, `tools/latency-harness/`,
  the Legacy workflows (`deploy-pages.yml`, `supabase.yml`, `latency.yml`),
  Cap Rush, fixed-five/multiplayer, and legacy persistence/CLI/services are
  deleted here and survive only on `legacy`. Root `dev`/`build`/`preview`
  run `@hoop-rush/universe`. Full-roster modes still reuse the full-court
  simulation kernel and franchise engine, and legacy-named technical kernel
  schemas are preserved as infrastructure — not as an old mode surface.
  Nothing may be imported from Legacy `apps/web` into the New edition.

## Principles

- **One Universe rules/preset system.** All New-edition league play runs on a
  single typed rules registry driven by presets (mode/scenario parameters)
  and snapshots with stable IDs, metadata, and validation — not per-mode
  forked rules. The nine legacy settings map into effective full-roster
  snapshots (history drift, injury frequency/severity/duration, fatigue
  accumulation, incoming offers, draft-class quality, player growth, rival
  trade standards). Rules are editable vs. creation-only, with Rebuild
  locks; Rebuild Rush enforces all locked settings. Snapshots persist and
  reconcile on load so future defaults don't alter old saves, and
  editable-only snapshot updates commit atomically with state.
  `league.playoffTeamsPerConference` is fixed/preset-locked at 8 (standard
  16-team bracket); generic bracket sizes are not supported.
- **Separate app, shared low-level packages.** The New UI lives in
  `apps/universe` (`@hoop-rush/universe`) with its own routes and ownership,
  while reusing the existing engine/application/data-contracts foundations
  where they fit the preset contract (ownership boundaries per
  [module map](module-map.md) and `AGENTS.md` still apply: rules/accounting
  in engine, progression in application, presentation in the app).
- **No imports from Legacy web.** The New app imports nothing from
  `apps/web` at runtime or build time. It owns its UI primitives
  (`apps/universe/src/lib/components/ui/`) instead of aliasing the Legacy
  app's components. One deliberate, build-time exception exists today:
  `apps/universe/scripts/stage-assets.mjs` stages a curated subset of
  static assets from the tracked `apps/universe/assets/` tree at
  dev/build time (see
  [edition deployment](../09-testing-and-operations/edition-deployment.md));
  that relocation from the Legacy static tree is done — staging is a
  build-time copy from this app's own tracked assets, not an import.
- **Fresh namespaces, no legacy data.** The New edition uses wholly new
  storage identities (below) and never reads, imports, or upgrades Legacy
  saves.

## League contract (shared by all league modes)

Every New-edition league season uses the same contract:

- **30 teams, 82-game regular season, 1230 games** (30 teams × 82 / 2).
- One user-controlled team and **29 CPU teams** (1 user + 29 CPU = 30).
- Balanced schedule: **41 home / 41 away** per team.
- Participant identity is explicit: every game/result records which
  participant (user team vs. a named CPU team) produced it, so standings,
  results, and any per-participant records never depend on position hacks.

## Five-player vs. full roster

- **Five-player modes** (Classic, Sandbox, Hoop Havoc) simulate with a
  five-player lineup per side. The 1,148 CPU games are **frozen-precomputed**
  during the draft off a serial queue (dedicated worker/token), merged
  safely, persisted with the save, and digest-verified, so reloads are
  deterministic reads. Precompute supports cancel/retry/reload with an
  inline lock fallback.
- **Full-roster modes** (Franchise Universe, Rebuild Rush) simulate full
  rosters (rotations, injuries, fouls-out, depth) live through the season;
  their stateful saves are not frozen-precomputed.

Engine correctness invariants: Finals MVP is selected only from Finals games
with its stat line from Finals stats; no award is given before the Finals are
revealed; playoff finish is `in-progress` during live regular season/live
playoffs and `missed` only after a completed regular season without
qualification; brackets reveal only rounds ≤ `revealedThroughPlayoffRound`;
completed-run advance-playoffs rejects without revision/award changes;
participant IDs isolate the same player across teams/seasons/mutations; and
schedule/game seeds are stable.

## Saves: new DB and CAS architecture

- Fresh database `hoop-rush-universe-v1` (Dexie/IndexedDB), with its own
  localStorage prefix `hoop-rush-universe:`, image cache
  `hr-universe-images-v1`, and pool cache `hoop-rush-universe-cache-v1`,
  centralized in `apps/universe/src/lib/edition.ts`. New code never opens,
  clears, or migrates Legacy stores (`hoop-rush-saves-v3`, pool cache
  `hoop-rush`, image cache `hr-images-v1`); there is no legacy migration.
- Saves use named slots/summaries with an active pointer and CAS revision
  (stale or cross-tab writes fail instead of overwriting), ledger
  replay/conflict handling, and atomic state + precompute commits. Digests
  are verified on load/create/save for rules, each game result, and CPU
  precompute; duplicate storage-ID collisions are rejected; corrupt/
  unsupported saves are isolated; select-slot validates before moving the
  active pointer. The run header is stripped (~655 KB) and game rows are
  normalized into `leagueGames` (CPU ~5.4 MB/1,148 rows, user 82, playoff 82;
  Havoc baseline rows use the `hb-` prefix with scope `havoc-baseline`).
  Scenario records are captured atomically inside save transactions and
  survive slot deletion; profile/history are fresh. Branch/duplicate saves
  are unsupported (the adapter throws a clear error; the UI hides it).

Playback is shared via `GamePlayback.svelte` with pure adapters: recorded
period-score timelines for Classic/Sandbox (stored on results) and recorded
full-court tape trip frames for Franchise single-game replays right after
simming (transient — cleared on reload/next sim/non-record dispatch; never
resimulated or invented; History boxes persist). Havoc's battle path has no
compatible raw playback and shows an honest unavailable note; older games
without playback show a static box plus note. `PlayoffBracket` reveals/opens
only results filtered by the revealed playoff round.

## Routes / modes (`apps/universe`)

All routes are implemented and playable end to end.

| Route                 | Screen                                      |
| --------------------- | ------------------------------------------- |
| `/`                   | Home: mode stage, all-modes grid            |
| `/franchise-universe` | Franchise Universe (full-roster, multi-season) |
| `/classic`            | Classic (roll draft → shared league)        |
| `/sandbox`            | Sandbox free-build                          |
| `/havoc`              | Hoop Havoc (mutation draft → shared league + power-off comparison) |
| `/rebuild-rush`       | Rebuild Rush (8 locked scenarios)           |
| `/saves`              | Save slots in the New database              |
| `/history`            | Completed runs in this edition              |
| `/settings`           | Edition preferences (Lite/Reduced Motion persisted, applied on load + CSS) |
| `/profile`            | Edition profile                             |

- **Franchise Universe** — full-roster multi-season management: roster/
  rotation/coaching, waive confirm with buyout preview, FA signings (role/
  minutes/raise/NTA terms), trades/counters/editable incoming offers,
  draft-night trades, sign-and-trade, delegation toggle, lottery/draft/
  scout/UDFA/summer league, options/extensions/FA bids, progression,
  history/outcome, wire/seat/patience/draft-preview queries; Fantasy Draft
  (12 picks) or sandbox creation; all nine effective settings rules plus
  Rebuild locks/automation/health.
- **Classic** — 5-round roll draft (franchise + decade, one reroll/round,
  slot picks, lock) into the shared league (standings/stats/leaders/awards/
  playoffs/champion/recap/history), with repeatable same-seed comparison
  runs. **Sandbox** — full catalog browser + lineup lock into the same
  shared league/seed for tuning.
- **Hoop Havoc** — mutation offer draft (reroll/pick/lock) into the shared
  league with a mutated user battle path and unmutated CPU precompute, plus
  an optional power-off comparison after round 82 (same opponents/schedule/
  seeds; mutated vs. baseline records/deltas, 82 matched games, per-player
  comparisons; baseline excluded from projections/standings).
- **Rebuild Rush** — 8 scenarios with all locked settings enforced, tracker/
  objectives/bonuses, grading/report, and personal records surviving slot
  deletion.

The mode registry is `apps/universe/src/lib/modes/catalog.ts`; home, nav,
and shells read from it.

Mode-kit guidance for new modes (playable loop on the real route first:
roster decision → simulate → inspect → reload save) still applies; see
`packages/application/src/runtime/mode-kit.ts` referenced from `AGENTS.md`.

## Out of scope for the New edition (removed/excluded systems)

- **Cap Rush is retired** from the New edition (it remains in Legacy only,
  on the `legacy` branch).
- **Multiplayer is removed**: no Supabase, no network coordination; the New
  edition is local-first (IndexedDB owns saves).
- **Legacy `apps/web` excluded**: deleted from `main` (preserved only on
  `legacy`), and no imports from it in any case.
- **No legacy saves**: no reading, importing, or upgrading of Legacy data,
  in either direction.
- No change to the preserved Legacy edition on its branch.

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
league ~611.8 ms (n=1). Locked state JSON ~6.06 MB (CPU games ~5.40 MB,
stripped header ~654 KB); complete state ~7.72 MB (user results ~1.11 MB /
82 including recorded playback; playoff results ~549 KB / 82; CPU games
~5.40 MB). Fake-indexeddb persistence: create 10.25 ms, precompute attach
commit 316.6 ms, lock commit 211.1 ms, one-user-round delta commit 312.4 ms,
loadRun 190.3 ms, listSummaries 0.61 ms; runs row ~655 KB, `leagueGames`
1,149 rows ~5.67 MB (CPU 1,148 rows ~5.66 MB + 1 user row ~14 KB at that
checkpoint). An earlier in-browser check (before playback capture) observed
two completed saves at ~10.1 MB total DB usage with complete-run load
~123–139 ms. Worker structuredClone proxy (full state ~31.6 ms vs. token
~0.017 ms, 25 samples) is not a real browser worker measurement. Committed
Legacy baselines for context: challenge82 20.56 ms, full Universe season
~24.2 s, save ~822 KB. No broad speedup beyond these matched workloads is
claimed.

## Verification (actually run at final-docs time)

- `bun run verify:ci` — 21/21 PASS; `bun run build` — PASS (~113 MB build
  including precompressed assets); `bun run hoop-rush data validate` — PASS
  (8,064 draft candidates, 67 seasons/23,234 players, 7 era profiles).
- `bun run agent doctor` — PASS; `bun run test:agent` — 13 pass; app tests
  193 pass; engine universe 29 pass (included in `verify:ci`).
- Browser smoke (lead): home/mobile; Classic draft → lock → 82 games →
  playoffs → champion → recap/save/reload; Havoc draft → lock → 82 →
  playoffs → comparison → reload; Franchise create → single sim replay
  (5-slot batch + 1-game recorded playback); Rebuild shelf; saves/history/
  settings with lite persistence; mobile 390 px home/Havoc layout. Visual
  checks for the newest Franchise dialogs may be partial; tests/build pass.
  CI `verify.yml` no longer runs `test:slow`; the perf workflow runs perf
  universe.

## Known limitations

- Havoc battle playback is unavailable (no compatible raw `GameResult`/tape;
  box/comparison remain, UI shows an honest unavailable note). Franchise tape
  replay is transient until reload/next sim while History boxes persist.
  Recorded playback is period/tape fact playback, not full 3D/interactive.
- Branch/duplicate saves are unsupported (adapter throws; UI hidden).
- Generic playoff team counts beyond 8 per conference are not implemented;
  the rule is fixed/preset-locked at 8.
- Full-roster modes reuse the full-court kernel + franchise engine; legacy-
  named technical kernel schemas are preserved infrastructure.
- Completed arcade saves are ~5–7 MB (CPU rows) despite the stripped header
  and monotonic delta commits — a possible future compaction target.
- No online multiplayer/Supabase. The Legacy public Pages site remains the
  single live site and untouched; no Universe GitHub Pages deployment has
  been run and `UNIVERSE_PAGES_ENABLED` remains unset/guarded — deploying
  Universe to that site still requires explicit authorization plus the
  variable, and a separate repo/origin remains preferred for independent
  live editions. `origin/legacy` is frozen/pushed at `ac2a8a8`; `main` is
  the New-edition line replacing `main` on GitHub (this final cutover
  commit).

Update this document as behavior changes; keep deployment facts in sync with
[edition deployment](../09-testing-and-operations/edition-deployment.md).
