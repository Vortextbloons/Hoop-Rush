import { hasOption } from '../args.ts';
import { s } from './core.ts';

import type { CommandSpec } from './core.ts';

export const labCommands: CommandSpec[] = [
  {
    name: 'lab',
    options: {},
    help: `  lab                    Generalized lab entry point: lists every registered lab
                         experiment, the engine systems it exercises, smoke command,
                         and wiring status. Use --verbose for options/output details.
                         (Related engine harnesses: sim, replay, audits, calibrate, perf.)
                         Try: bun run hoop-rush lab info <lab>
                              bun run hoop-rush lab smoke --only <lab,lab>`,
    run: async (args) => {
      const { labOverview } = await import('../commands/lab-overview.ts');
      return labOverview({ verbose: hasOption(args, 'verbose'), extraTokens: args.command.slice(1).concat(args.positional) });
    },
  },
  {
    name: 'lab info',
    options: {},
    help: `  lab info <lab>         Show full help, options, engine systems, output sections,
                         examples, and the smoke command for one lab.
                         <lab> accepts the id (e.g. hot-seat) or full command
                         (e.g. "lab hot-seat" or lab hot-seat).
                         --verbose            Also print output section details`,
    run: async (args) => {
      const { labInfo } = await import('../commands/lab-overview.ts');
      const inline = args.command.slice(2).join(' ').trim();
      const trailing = args.positional.join(' ').trim();
      return labInfo({ id: inline !== '' ? inline : trailing, verbose: hasOption(args, 'verbose') });
    },
  },
  {
    name: 'lab smoke',
    options: { only: 'string', jobs: 'string', 'timeout-ms': 'string' },
    help: `  lab smoke              Run a quick smoke pass across every lab experiment (or a
                         subset) in parallel CLI subprocesses and report PASS/FAIL,
                         wall time, first-line summaries, and failures.
                         --only <lab,lab|all>  Lab ids or commands (default all labs)
                         --jobs N              Parallel subprocesses (default min(4, cpus-1))
                         --timeout-ms N        Per-lab timeout (default 300000)
                         --format json         Machine-readable timings + results`,
    run: async (args) => {
      const { labSmoke } = await import('../commands/lab-smoke.ts');
      return labSmoke({ only: s(args, 'only'), jobs: s(args, 'jobs'), 'timeout-ms': s(args, 'timeout-ms') });
    },
  },
  {
    name: 'lab progression',
    options: { seed: 'string', years: 'string', mentorship: 'string', manifest: 'string' },
    help: `  lab progression        Simulate a seeded offseason player progression cohort from
                         real catalog players and print year-by-year aging tables plus
                         a league-wide sanity summary.
                          --seed <n>            Seed (integer/string, or 16-64 char hex; required)
                          --years N             Offseasons to simulate (default 10, max 30)
                          --mentorship <none|standard|elite>  Veteran mentorship boost (default standard)
                          --manifest <path>     Manifest path (default apps/web/static/data/manifest.json)
                          --verbose             Include hidden potential ceilings and source metadata`,
    run: async (args) => {
      const { labProgression } = await import('../commands/lab-progression.ts');
      return labProgression({
        seed: s(args, 'seed') ?? null,
        years: s(args, 'years') ?? null,
        mentorship: s(args, 'mentorship') ?? null,
        manifest: s(args, 'manifest') ?? null,
        verbose: hasOption(args, 'verbose'),
      });
    },
  },
  {
    name: 'lab wire',
    options: {
      season: 'string',
      scenario: 'string',
      era: 'string',
      seed: 'string',
      slots: 'string',
      input: 'string',
      profile: 'string',
      manifest: 'string',
      model: 'string',
      'base-url': 'string',
      'api-key-env': 'string',
      'max-sparks': 'string',
      count: 'string',
      offline: 'flag',
      'no-chaos': 'flag',
    },
    help: `  lab wire               Simulate a short Rewrite block, extract Story Sparks,
                         and print a Hoop Wire drama feed (AI or offline templates).
                         --season <year|season-key>  e.g. 2015 or 2015-16
                         --scenario <id>      Exact scenario id (wins over --season)
                         --era <modern|classic>  Media skin (default modern)
                         --seed <n|hex>       Run seed; integers derive a hex seed
                         --slots <n>          Regular-season slots per block (default 10, max 82)
                         --count <n>          Seeded blocks to sim and generate in parallel (default 1, max 5)
                         --input <path>       Load a Rewrite run-state JSON instead of simming
                         --offline            Deterministic template feed, no model call
                         --no-chaos           Skip the seeded chaos-deck spark
                         --model <id> --base-url <url> --api-key-env <VAR>
                                              OpenAI Chat Completions v1 overrides.
                                              Key env: HOOP_RUSH_WIRE_API_KEY, OPENAI_API_KEY,
                                              NVIDIA_API_KEY, or OPENCODE_API_KEY;
                                              base URL default https://api.openai.com/v1;
                                              model default gpt-4o-mini`,
    run: async (args) => {
      const { labWire } = await import('../commands/wire.ts');
      return labWire({
        season: s(args, 'season'),
        scenario: s(args, 'scenario'),
        era: s(args, 'era'),
        seed: s(args, 'seed'),
        slots: s(args, 'slots'),
        input: s(args, 'input'),
        profile: s(args, 'profile'),
        manifest: s(args, 'manifest'),
        model: s(args, 'model'),
        baseUrl: s(args, 'base-url'),
        apiKeyEnv: s(args, 'api-key-env'),
        maxSparks: s(args, 'max-sparks'),
        count: s(args, 'count'),
        offline: hasOption(args, 'offline'),
        chaos: !hasOption(args, 'no-chaos'),
      });
    },
  },
  {
    name: 'lab draft',
    options: { class: 'string', seed: 'string', 'scouting-level': 'string' },
    help: `  lab draft              Simulate a seeded two-round draft night from the
                         packaged draft catalog for a rookie class year.
                         --class <year>       Rookie class year (default 2024)
                         --seed <n|hex>       Draft seed (default derived from class year)
                         --scouting-level <level>  basic|full-workout`,
    run: async (args) => {
      const { labDraft } = await import('../commands/lab-draft.ts');
      return labDraft({ class: s(args, 'class'), seed: s(args, 'seed'), 'scouting-level': s(args, 'scouting-level') });
    },
  },
  {
    name: 'lab trade',
    options: { season: 'string', seed: 'string' },
    help: `  lab trade              Inspect the headless trade engine on a real 30-team
                         league snapshot: GM personalities, Shop Player/Pick offers,
                         and the automated cheese stress test.
                         --season <year>      Starting season year, 2002-2026 (default 2026)
                         --seed <n|hex>       Run seed; integers derive a hex seed`,
    run: async (args) => {
      const { labTrade } = await import('../commands/lab-trade.ts');
      return labTrade({ season: s(args, 'season'), seed: s(args, 'seed') });
    },
  },
  {
    name: 'lab hot-seat',
    options: {
      seed: 'string',
      years: 'string',
      teams: 'string',
      team: 'string',
      roster: 'string',
      scenario: 'string',
      'scenario-catalog': 'string',
      manifest: 'string',
      variant: 'string',
      destiny: 'string',
      'legacy-morale': 'flag',
    },
    help: `  lab hot-seat           Run a headless multi-year Hot Seat clock through all six
                         phases (regular season, playoffs, lottery/draft, options/
                         extensions/free agency, progression/retirements, next season)
                         and print the mandate header, GM ledger, and A+..F report card.
                         Also runs Franchise/Fantasy Draft variants with the shipped
                         persisted morale and persisted living-AI snapshot.
                         --seed <n|hex>       Run seed (folder default 1)
                         --years <4|5>        Hot Seat clock length (default 4; scenarios fix it at 4;
                                              variants run this many seasons)
                         --teams <even 6..30> League size for smoke/lab runs (default 30)
                         --team <franchiseId> User franchise (default first selected team)
                         --roster <path>      Custom league JSON (see
                                              fixtures/custom-roster.example.json):
                                              compact player specs with optional
                                              per-rating/tendency/contract/starPatience
                                              overrides, or full UniversePlayer objects;
                                              unlisted roster spots are filled with
                                              seeded synthetic players. The file defines
                                              teams/userTeamId, so --teams/--team/--scenario
                                              cannot be combined with --roster.
                         --variant <variant>  hot-seat|franchise|fantasy-draft (default hot-seat)
                         --destiny <mode>     Real-player career anchoring: true-history|
                                              alternate-timeline|wild-card (default: legacy dice)
                         --legacy-morale      Disable shipped persisted morale for comparison
                         --manifest <path>    Manifest path (default apps/web/static/data/manifest.json)
                         --scenario <id>      Historical run: okc-2012|bkn-2013|sas-2023|det-2023
                                              (30-team league, scenario user team/mandate/clock,
                                              era profile by season year, featured core players
                                              are never shopped by the hands-off auto GM)
                         --scenario-catalog <path>
                                              Historical catalog JSON (default
                                              apps/web/static/data/franchise-universe/catalog.json)
                         --verbose            Print living-AI plans and extra diagnostics
                         Output now ends with a per-player reactions section (user-team
                         mood/patience/role/promise snapshot + league disgruntled stars);
                         --format json carries the same data under payload.playerReactions.
                         Custom-team experiment (fillers complete every roster):
                           bun run hoop-rush lab hot-seat --roster tools/cli/src/fixtures/custom-roster.example.json --seed 7 --variant franchise --years 1 --format json
                         Hands-off audit sweep (5 seeds per scenario, deterministic):
                           for s in 1 2 3 4 5; do
                             bun run hoop-rush lab hot-seat --scenario okc-2012 --seed $s --format json
                           done
                         (repeat with bkn-2013, sas-2023, det-2023; a fired outcome is a
                         legitimate terminal result, not a lab failure)`,
    run: async (args) => {
      const { labUniverse } = await import('../commands/lab-franchise-universe.ts');
      return labUniverse({
        seed: s(args, 'seed'),
        years: s(args, 'years'),
        teams: s(args, 'teams'),
        team: s(args, 'team'),
        roster: s(args, 'roster'),
        scenario: s(args, 'scenario'),
        scenarioCatalog: s(args, 'scenario-catalog'),
        manifest: s(args, 'manifest'),
        variant: s(args, 'variant'),
        destiny: s(args, 'destiny'),
        legacyMorale: hasOption(args, 'legacy-morale'),
        verbose: hasOption(args, 'verbose'),
      });
    },
  },
  {
    name: 'lab universe-stress',
    options: { league: 'string', seed: 'string', manifest: 'string', catalog: 'string' },
    help: `  lab universe-stress    Franchise Universe stress tests through the shipped
                         Universe harness (real Franchise seasons 2012-13..2026-27
                         from the Universe catalog; older seasons via the season
                         draft catalog), stopped at regular-season end: league
                         scoring environment, top-10 PPG leaderboard, standings,
                         and prompt pass/fail checks. No trades are attempted.
                         --league <seasonKey|custom|wild|all>  Season to sim
                                              (default 2018-19), a synthetic 30-team
                                              3-archetype lab (custom), the six wild
                                              torture lineups as 8 Universe teams (wild),
                                              or every run (all)
                         --seed <n|hex>       Run seed (folder default 1)
                         --manifest <path>    Manifest path (default apps/web/static/data/manifest.json)
                         --catalog <path>     Franchise Universe historical catalog
                                              (default apps/web/static/data/franchise-universe/catalog.json)`,
    run: async (args) => {
      const { labUniverseStress } = await import('../commands/lab-universe-stress.ts');
      return labUniverseStress({
        league: s(args, 'league'),
        seed: s(args, 'seed'),
        manifest: s(args, 'manifest'),
        catalog: s(args, 'catalog'),
      });
    },
  },
  {
    name: 'lab dynamics',
    options: { games: 'string', only: 'string', era: 'string', seed: 'string', manifest: 'string' },
    help: `  lab dynamics           Controlled A/B dynamics tests (LeBron/Nash/Jokic/Curry
                         spacing/usage-cannibalization/defense-anchor/torture lineups):
                         fixed shells with one swapped slot, every variant against
                         the same mirror league-average five over identical paired
                         seeds (half home / half away). Reports paired-difference
                         deltas with standard errors — at margin SD ~18.7pts an
                         82-game sample has SE ~±2.1pts, so the recommended minimum
                         is 1,000 games per variant (SE ~±0.59pts; paired diffs tighter).
                          --games <even N>     Paired games per variant (default 1000)
                          --only <A,B1,C...>   Subset of tests: ${'A,B1,B2,C1,C2,D1,D2,E1,E2,F,S,T1,T2'}
                          --era <eraId>        Override every test's era profile
                          --seed <label>       Paired-seed base label (default lab-dynamics-1)
                          --manifest <path>    Manifest path (default apps/web/static/data/manifest.json)`,
    run: async (args) => {
      const { labDynamics } = await import('../commands/lab-dynamics.ts');
      return labDynamics({
        games: s(args, 'games'),
        only: s(args, 'only'),
        era: s(args, 'era'),
        seed: s(args, 'seed'),
        manifest: s(args, 'manifest'),
      });
    },
  },
  {
    name: 'lab prospect-gen',
    options: {
      classes: 'string',
      'class-size': 'string',
      'start-year': 'string',
      cooldown: 'string',
      seed: 'string',
      'deck-manifest': 'string',
    },
    help: `  lab prospect-gen       Generate consecutive headless draft classes with culturally
                         grounded names, origin-path bios/profiles, hidden arcs, and
                         anti-clone portrait deck assignments; print class spotlights and
                         a variety/anti-clone scorecard.
                         --classes N          Consecutive classes to simulate (default 20, max 40)
                         --class-size N       Prospects per class (default 15 for 20-class deck audits; 60 for full classes)
                         --start-year YYYY    First draft class year (default 2027; classes must end by 2049)
                         --cooldown N         Portrait retirement cooldown in years, 20-25 (default 22)
                         --seed <n|hex>       Seed: nonnegative integer or 16-64 char hex (default 1)
                         --deck-manifest <path>  Optional portrait deck manifest JSON (default built-in mock deck)`,
    run: async (args) => {
      const { labProspectGen } = await import('../commands/lab-prospect-gen.ts');
      return labProspectGen({
        classes: s(args, 'classes'),
        'class-size': s(args, 'class-size'),
        'start-year': s(args, 'start-year'),
        cooldown: s(args, 'cooldown'),
        seed: s(args, 'seed'),
        'deck-manifest': s(args, 'deck-manifest'),
      });
    },
  },
  {
    name: 'lab portrait-deck',
    options: {
      classes: 'string',
      'class-size': 'string',
      'start-year': 'string',
      cooldown: 'string',
      seed: 'string',
      'deck-manifest': 'string',
    },
    help: `  lab portrait-deck    Audit the headless portrait deck across consecutive draft classes
                         generated by the rookie maker: anti-clone checks, variety mix,
                         future customization shelf, and an offline headshot generation
                         blueprint (bucket counts + prompt templates) for JSON export.
                         --classes N          Consecutive classes to simulate (default 25, max 40)
                         --class-size N       Prospects per class (default 12; 25x12=300 deals)
                         --start-year YYYY    First draft class year (default 2025; classes end by 2049)
                         --cooldown N         Retirement cooldown in years, 20-25 (default 22)
                         --seed <n|hex>       Seed: nonnegative integer or 16-64 char hex (default 1)
                         --deck-manifest <path>  Optional portrait deck manifest JSON (default built-in mock deck)`,
    run: async (args) => {
      const { labPortraitDeck } = await import('../commands/lab-portrait-deck.ts');
      return labPortraitDeck({
        classes: s(args, 'classes'),
        'class-size': s(args, 'class-size'),
        'start-year': s(args, 'start-year'),
        cooldown: s(args, 'cooldown'),
        seed: s(args, 'seed'),
        'deck-manifest': s(args, 'deck-manifest'),
      });
    },
  },
  {
    name: 'lab free-agency',
    options: { season: 'string', seed: 'string' },
    help: `  lab free-agency        Inspect the headless offseason engine on a real 30-team
                         league snapshot: expiring contracts, option decisions, early
                         extensions, aprons/exceptions, a 3-wave free-agent market with
                         motivation tags, and the star patience stress test.
                         --season <year>      Starting season year, 2002-2026 (default 2026)
                         --seed <n|hex>       Run seed; integers derive a hex seed`,
    run: async (args) => {
      const { labFreeAgency } = await import('../commands/lab-free-agency.ts');
      return labFreeAgency({ season: s(args, 'season'), seed: s(args, 'seed') });
    },
  },
];
