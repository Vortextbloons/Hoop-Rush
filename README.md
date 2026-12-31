<div align="center">

<img src="branding/App_logo.png" alt="Hoop Rush" width="140" />

# Hoop Rush

### Every dynasty has a first loss. **Make yours never.**

Pick real NBA peaks, build a lineup, and chase a perfect run through a fixed 82-game gauntlet. Or lean into salary-cap drafting, mutated roguelike seasons, and online draft duels on top of the same possession sim.

<br />

*Build your dream five. Chase the perfect season.*

</div>

---

## What you're playing

Hoop Rush is a **fantasy lineup basketball sim** built around one obsessive question: *can this five go undefeated?*

You draft from decades of real player seasons, then sim **possession by possession**. Box scores, fatigue, matchups, and streaks come out of the engine, not from scripted story beats. Every run has a **seed**, so you can replay, compare, and argue about the same game later.

Progress **saves in your browser** (IndexedDB). No account required for solo modes.

---

## Game modes

<table>
<tr>
<td width="28%"><strong>Classic</strong></td>
<td>Five draft rounds. Each round assigns a franchise and decade; you get one franchise reroll and one era reroll for the whole draft, then lock a <code>G, G, F, F, C</code> lineup. Same frozen 30-team bracket as the other challenge modes. The draft is the puzzle.</td>
</tr>
<tr>
<td><strong>Sandbox</strong></td>
<td>Skip the roulette: pick any five peak seasons you want, then take on all 30 opponents on the shared 82-game schedule. Pure "what if this lineup?" energy.</td>
</tr>
<tr>
<td><strong>Hoop Havoc</strong></td>
<td>Draft five <strong>mutated</strong> players, sim an automatic 82-game season against the shared gauntlet, then <strong>replay the same schedule without mutations</strong> to see what the powers actually changed.</td>
</tr>
<tr>
<td><strong>Cap Rush</strong></td>
<td>Salary-cap draft: five historical seasons at fixed positions, apron pressure, optional mutation spins. Then an 82-game season (and postseason) built from that payroll puzzle. Still chasing 82-0 when the build allows it.</td>
</tr>
<tr>
<td><strong>Franchise Universe</strong></td>
<td>Run a franchise season after season: roster and rotation decisions, trades, drafts, injuries, and coaching across multiple seasons. Includes the <strong>Hot Seat</strong> historical scenarios and the <strong>Fantasy Draft</strong> variant (the former Full Court draft-a-team experience); historical Rewrite scenarios now live here too.</td>
</tr>
</table>

**Draft Duel** is **online only**: five rounds of simultaneous picks, then a best-of-seven broadcast. It's registered in the lobby, not on the solo home screen.

---

## The 82-game gauntlet

Classic, Sandbox, and Havoc share a **fixed opponent set** and **82-game road**, so everyone faces the same teams in the same order and records are comparable. Cap Rush runs its own 82-game (and playoff) arc after the cap draft, with a generated opponent field tied to your build.

| | |
| --- | --- |
| **30 teams** | Work through the full league on an authored schedule, not a random draw each night. |
| **Game-by-game** | Step through the season or sim ahead; read box scores and trends like a real standings push. |
| **Tier chase** | Finish with a record that shows how close you came to perfection. The home screen remembers your recent runs. |
| **Resume anytime** | Pick up mid-season from a saved checkpoint in this browser. |

---

## Play with friends (optional)

**Multiplayer** lobbies use Supabase for rooms, presence, and commands; simulation still runs locally in each browser.

| Format | Vibe |
| --- | --- |
| **Shared season** (Classic or Sandbox) | Everyone builds a five and plays the **same 82-game schedule**, so you can compare records and head-to-head results. |
| **Duel** | Two lineups, **best of seven**. First to four wins the series. |
| **Draft Duel** | Five draft rounds, eight cards per round, simultaneous reveals, then **best of seven**. |
| **Hoop Havoc** | Mutated five-man drafts, then a **best-of-seven** broadcast. |
| **Cap Rush** | Cap Clash / Cap Roulette: salary-cap auction drafts and shared season progression (see lobby formats). |

Solo **Classic (including Sandbox free-build), Havoc, Cap Rush, and Franchise Universe** work offline in the browser. Multiplayer formats need the hosted coordination service.

---

## Why the box scores feel real

Hoop Rush cares about **credible stat lines**: shooting splits, usage, fatigue, and game flow tied to player ratings and possessions. If a box score looks wrong, the goal is to explain it from **what actually happened in the sim**, not to fudge the narrative.

That discipline is why seeds, replays, and "run it again" comparisons matter here. Even if you only care about beating 82-0 once.

---

## Play locally

Requires [Bun](https://bun.sh) **≥ 1.5.0** (see `package.json`).

```bash
bun install
bun run dev
```

Open **http://localhost:5173**, choose a mode, and draft.

---

<details>
<summary><strong>For developers</strong>: repo layout and commands</summary>

<br />

**Stack:** SvelteKit client · TypeScript mode rules with one Rust/Wasm possession kernel · IndexedDB saves · Web Workers for long sims · Bun workspaces and test runner.

```
apps/web                  → game UI (mode code under src/lib/features/<mode>)
packages/application      → mode sessions & shared command runtime (framework-free)
packages/engine           → basketball & mode logic
packages/data-contracts   → schemas & packaged data
packages/persistence      → local saves (Dexie)
packages/importer           → NBA data import pipeline
packages/test-fixtures    → deterministic test builders
tools/cli                 → `hoop-rush` CLI (sim, audit, data, calibration)
```

| Command | Purpose |
| --- | --- |
| `bun run dev` | Run the web app |
| `bun run check` / `bun run lint` | Typecheck & lint (all workspaces) |
| `bun run test` / `bun run test:run` | Full per-workspace test gate (one-shot; `bun run test:watch` for watch mode) |
| `bun run test:coverage` | Full test gate with coverage report |
| `bun run verify:ci` | Lint + typecheck + all tests (typical pre-push; what CI runs) |
| `bun run verify` | Changed-package scoped check + lint + tests (agent gate; `--all` for everything) |
| `bun run hoop-rush perf harness` | Audit the verify/test harness itself from the last `.verify-report.json`: phase shares (format/check/lint/test), slowest tasks & test files (Bun `--timings`), cache warmth, and harness-baseline regressions. `--run` re-measures with a full verify. CI uploads `harness-report.json` from every Verify run |
| `bun run hoop-rush perf universe` | Franchise Universe (MyNBA / Hot Seat) speed: create league, save serialize/deserialize + payload size, state clone, advance/trade/report queries, and a full one-season lifecycle by phase. `--baseline` (default `./perf-universe-baseline.json`) reports regressions. For in-browser page/tab/command timings, open `/franchise-universe?perf=1` for the Perf panel |
| `bun run hoop-rush` | CLI: sim, mode audits (`classic`/`sandbox`/`rewrite`/`full-court`/`havoc`/`bracket`), perf (`perf report/engine/cap-rush/projection/latency/harness/universe`), and data tools (`bun run hoop-rush help`) |

See the root **AGENTS.md** (agent defaults; local-only), the scoped package
guides (`apps/web/AGENTS.md` and `packages/persistence/AGENTS.md` are checked
in; `packages/engine/AGENTS.md` and `packages/importer/AGENTS.md` are
local-only), and the per-package
guides below for contribution expectations. The mode-registration checklist lives in the header of
[`packages/application/src/runtime/mode-kit.ts`](packages/application/src/runtime/mode-kit.ts)
(adding a mode end to end, plus shared multiplayer composition); [multiplayer operations](supabase/README.md)
covers compatible migration and release checks. Per-package architecture guides:

```
apps/web/AGENTS.md                 web client mode layout, workers, high-risk files
packages/engine/AGENTS.md          determinism, seeded RNG, Wasm kernel rules
packages/importer/AGENTS.md        data pipeline boundaries
packages/persistence/AGENTS.md     Dexie namespace, record envelopes, storage rules
packages/application/README.md     application sessions and submission runtime
packages/engine/README.md          basketball and mode rules, boundary rules
packages/data-contracts/README.md  schemas, versions, protocols
packages/persistence/README.md     IndexedDB adapters and storage rules
packages/importer/README.md        data pipeline stages
packages/test-fixtures/README.md     deterministic test builders
apps/web/README.md                 SvelteKit client layout and composition
tools/cli/README.md                command registry and calibration tooling
```

</details>

---

<div align="center">

<sub>Made with a love of credible box scores.</sub>

</div>
