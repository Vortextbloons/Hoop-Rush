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
      return labOverview({
        verbose: hasOption(args, 'verbose'),
        extraTokens: args.command.slice(1).concat(args.positional),
      });
    },
  },
  {
    name: 'lab info',
    options: {},
    help: `  lab info <lab>         Show full help, options, engine systems, output sections,
                         examples, and the smoke command for one lab.
                         <lab> accepts the id (e.g. franchise) or full command
                         (e.g. "lab franchise" or lab franchise).
                         --verbose            Also print output section details`,
    run: async (args) => {
      const { labInfo } = await import('../commands/lab-overview.ts');
      const inline = args.command.slice(2).join(' ').trim();
      const trailing = args.positional.join(' ').trim();
      return labInfo({
        id: inline !== '' ? inline : trailing,
        verbose: hasOption(args, 'verbose'),
      });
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
      return labSmoke({
        only: s(args, 'only'),
        jobs: s(args, 'jobs'),
        'timeout-ms': s(args, 'timeout-ms'),
      });
    },
  },
  {
    name: 'lab coaching-experiment',
    options: {
      seed: 'string',
      games: 'string',
      era: 'string',
      'season-teams': 'string',
      'season-games': 'string',
      manifest: 'string',
    },
    help: `  lab coaching-experiment  TEMPORARY headless A/B lab (no UI, no persistence, no
                         shipped-default edits): Baseline vs Scheme + Prep Only vs
                         Schemes + In-Game Levers over the same seeded games.
                         Prints scheme/prep rock-paper-scissors matrices, style
                         fingerprints, lever impact, clutch spotlight traces, a
                         full-season AI coaching identity spot check, and
                         league-wide calibration guardrails.
                         --seed <n|hex>       Run seed (folder default 1)
                         --games N            Sample games per arm, 20..400 (default 100)
                         --era <eraId>        Packaged era profile (default 2020s)
                         --season-teams N     Even stratified season league, 4..18 (default 6)
                         --season-games N     Games per team in the round-robin season (default 82)
                         --manifest <path>    Manifest path (default apps/web/static/data/manifest.json)`,
    run: async (args) => {
      const { labCoachingExperiment } = await import('../commands/lab-coaching-experiment.ts');
      return labCoachingExperiment({
        seed: s(args, 'seed'),
        games: s(args, 'games'),
        era: s(args, 'era'),
        seasonTeams: s(args, 'season-teams'),
        seasonGames: s(args, 'season-games'),
        manifest: s(args, 'manifest'),
      });
    },
  },
  {
    name: 'lab progression',
    options: {
      seed: 'string',
      years: 'string',
      mentorship: 'string',
      manifest: 'string',
    },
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
    options: {
      class: 'string',
      seed: 'string',
      'scouting-level': 'string',
    },
    help: `  lab draft              Simulate a seeded two-round draft night from the
                         packaged draft catalog for a rookie class year.
                         --class <year>       Rookie class year (default 2024)
                         --seed <n|hex>       Draft seed (default derived from class year)
                         --scouting-level <level>  basic|full-workout`,
    run: async (args) => {
      const { labDraft } = await import('../commands/lab-draft.ts');
      return labDraft({
        class: s(args, 'class'),
        seed: s(args, 'seed'),
        'scouting-level': s(args, 'scouting-level'),
      });
    },
  },
  {
    name: 'lab trade',
    options: {
      season: 'string',
      seed: 'string',
    },
    help: `  lab trade              Inspect the headless trade engine on a real 30-team
                         league snapshot: GM personalities, Shop Player/Pick offers,
                         and the automated cheese stress test.
                         --season <year>      Starting season year, 2002-2026 (default 2026)
                         --seed <n|hex>       Run seed; integers derive a hex seed`,
    run: async (args) => {
      const { labTrade } = await import('../commands/lab-trade.ts');
      return labTrade({
        season: s(args, 'season'),
        seed: s(args, 'seed'),
      });
    },
  },
  {
    name: 'lab hot-seat',
    options: {
      seed: 'string',
      years: 'string',
      teams: 'string',
      team: 'string',
      scenario: 'string',
      'scenario-catalog': 'string',
      manifest: 'string',
      variant: 'string',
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
                         --variant <variant>  hot-seat|franchise|fantasy-draft (default hot-seat)
                         --legacy-morale      Disable shipped persisted morale for comparison
                         --manifest <path>    Manifest path (default apps/web/static/data/manifest.json)
                         --scenario <id>      Historical run: okc-2012|phi-2013|bkn-2013|sas-2023
                                              (30-team league, scenario user team/mandate/clock,
                                              era profile by season year, featured core players
                                              are never shopped by the hands-off auto GM)
                         --scenario-catalog <path>
                                              Historical catalog JSON (default
                                              apps/web/static/data/hot-seat/catalog.json)
                         --verbose            Print living-AI plans and extra diagnostics
                         Hands-off audit sweep (5 seeds per scenario, deterministic):
                           for s in 1 2 3 4 5; do
                             bun run hoop-rush lab hot-seat --scenario okc-2012 --seed $s --format json
                           done
                         (repeat with phi-2013, bkn-2013, sas-2023; a fired outcome is a
                         legitimate terminal result, not a lab failure)`,
    run: async (args) => {
      const { labHotSeat } = await import('../commands/lab-hot-seat.ts');
      return labHotSeat({
        seed: s(args, 'seed'),
        years: s(args, 'years'),
        teams: s(args, 'teams'),
        team: s(args, 'team'),
        scenario: s(args, 'scenario'),
        scenarioCatalog: s(args, 'scenario-catalog'),
        manifest: s(args, 'manifest'),
        variant: s(args, 'variant'),
        legacyMorale: hasOption(args, 'legacy-morale'),
        verbose: hasOption(args, 'verbose'),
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
    name: 'lab ai-management',
    options: {
      seed: 'string',
      teams: 'string',
      season: 'string',
      flags: 'string',
      manifest: 'string',
    },
    help: `  lab ai-management      TEMPORARY headless A/B lab (no UI, no persistence, no
                         shipped default changes): Generic Baseline AI vs
                         Timeline-Aware Living AI over the same seeded league and
                         the same 82-game regular season (+ deadline checkpoint).
                         Prints standings/parity diff, rotation & health reality
                         check, transaction & deadline digest with why tags,
                         storyline density, and balance sanity flags.
                         Experimental flags (living arm): rotations, rest,
                         training, injury-cover, pivots, trades (default all;
                         pass e.g. --flags rotations,rest or --flags none)
                         --seed <n|hex>        Run seed (default 1)
                         --teams <even 6..30>  League size (default 30)
                         --season <year>       Snapshot season year (default latest)
                         --flags <list|all|none>  Living-AI feature flags
                         --manifest <path>     Manifest path (default apps/web/static/data/manifest.json)`,
    run: async (args) => {
      const { labAiManagement } = await import('../commands/lab-ai-management.ts');
      return labAiManagement({
        seed: s(args, 'seed'),
        teams: s(args, 'teams'),
        season: s(args, 'season'),
        flags: s(args, 'flags'),
        manifest: s(args, 'manifest'),
      });
    },
  },
  {
    name: 'lab franchise',
    options: {
      seed: 'string',
      teams: 'string',
      seasons: 'string',
      team: 'string',
      scenario: 'string',
      'scenario-catalog': 'string',
      manifest: 'string',
      coaching: 'flag',
      'living-ai': 'flag',
      'morale-identity': 'flag',
      'staff-market': 'flag',
      'crisis-roster': 'flag',
      'era-fidelity': 'flag',
      'era-evolution': 'flag',
      all: 'flag',
      baseline: 'flag',
      compare: 'flag',
      'stress-drama': 'flag',
    },
    help: `  lab franchise          Headless six-system franchise proving ground: game-day coaching,
                         living 82-game AI, persisted morale/identities, staff market,
                         crisis roster, and era fidelity/evolution behind opt-in flags.
                         All-off runs the shipped Hot Seat path untouched.
                         Flags (combine freely; default enables all six):
                           --coaching --living-ai --morale-identity --staff-market
                           --crisis-roster --era-fidelity --era-evolution
                           --all             Enable all six (add --era-evolution for drift)
                           --baseline        Run all-off baseline only (inspection)
                           --compare         Run baseline + selected arm and print win/guardrail deltas
                           --stress-drama    Force a season-ending injury crunch (DPE + hardship)
                                             and a disgruntled star formal demand at season start;
                                             ideal with --teams 30 --seasons 1 --all (diagnostic
                                             stress only; cannot combine with --baseline/--compare)
                         Other options:
                           --seed <n|hex>    Run seed (default 1)
                           --teams <6..30 even>  League size (default 6; scenario fixed 30)
                           --seasons <1..5>  Seasons to run before stopping (default 2)
                           --team <id>       User franchise for synthetic leagues
                           --scenario <id>   okc-2012|phi-2013|bkn-2013|sas-2023
                           --manifest <path> Manifest path (default apps/web/static/data/manifest.json)
                           --verbose         Print the full event timeline and extra run details`,
    run: async (args) => {
      const { labFranchise } = await import('../commands/lab-franchise.ts');
      return labFranchise({
        seed: s(args, 'seed'),
        teams: s(args, 'teams'),
        seasons: s(args, 'seasons'),
        team: s(args, 'team'),
        scenario: s(args, 'scenario'),
        scenarioCatalog: s(args, 'scenario-catalog'),
        manifest: s(args, 'manifest'),
        coaching: hasOption(args, 'coaching'),
        livingAi: hasOption(args, 'living-ai'),
        moraleIdentity: hasOption(args, 'morale-identity'),
        staffMarket: hasOption(args, 'staff-market'),
        crisisRoster: hasOption(args, 'crisis-roster'),
        eraFidelity: hasOption(args, 'era-fidelity'),
        eraEvolution: hasOption(args, 'era-evolution'),
        all: hasOption(args, 'all'),
        baseline: hasOption(args, 'baseline'),
        compare: hasOption(args, 'compare'),
        stressDrama: hasOption(args, 'stress-drama'),
        verbose: hasOption(args, 'verbose'),
      });
    },
  },
  {
    name: 'lab morale-experiment',
    options: {
      seed: 'string',
      teams: 'string',
      seasons: 'string',
      'probe-slots': 'string',
      manifest: 'string',
    },
    help: `  lab morale-experiment  TEMPORARY headless A/B lab (no UI, no persistence):
                         Display-Only Baseline vs Persisted Morale + Historical
                         Identities over the same seeded Hot Seat league.
                         Prints the box-score mood-shift probe, drama/trade-demand
                         audit, historical identity spotlight, and the talent-vs-
                         vibes guardrail. Shipped defaults are never changed.
                         --seed <n|hex>       Run seed (folder default 1)
                         --teams <even 6..30> League size (default 6)
                         --seasons <1..3>      Seasons per arm (default 3)
                         --probe-slots <1..41>  Schedule slots per forced-mood
                                              probe condition (default 30)
                         --manifest <path>     Manifest path (default apps/web/static/data/manifest.json)`,
    run: async (args) => {
      const { labMoraleExperiment } = await import('../commands/lab-morale-experiment.ts');
      return labMoraleExperiment({
        seed: s(args, 'seed'),
        teams: s(args, 'teams'),
        seasons: s(args, 'seasons'),
        probeSlots: s(args, 'probe-slots'),
        manifest: s(args, 'manifest'),
      });
    },
  },
  {
    name: 'lab free-agency',
    options: {
      season: 'string',
      seed: 'string',
    },
    help: `  lab free-agency        Inspect the headless offseason engine on a real 30-team
                         league snapshot: expiring contracts, option decisions, early
                         extensions, aprons/exceptions, a 3-wave free-agent market with
                         motivation tags, and the star patience stress test.
                         --season <year>      Starting season year, 2002-2026 (default 2026)
                         --seed <n|hex>       Run seed; integers derive a hex seed`,
    run: async (args) => {
      const { labFreeAgency } = await import('../commands/lab-free-agency.ts');
      return labFreeAgency({
        season: s(args, 'season'),
        seed: s(args, 'seed'),
      });
    },
  },
];
