import { hasOption } from '../args.ts';
import { labDraft } from '../commands/lab-draft.ts';
import { labFreeAgency } from '../commands/lab-free-agency.ts';
import { labHotSeat } from '../commands/lab-hot-seat.ts';
import { labMoraleExperiment } from '../commands/lab-morale-experiment.ts';
import { labProgression } from '../commands/lab-progression.ts';
import { labPortraitDeck } from '../commands/lab-portrait-deck.ts';
import { labProspectGen } from '../commands/lab-prospect-gen.ts';
import { labTrade } from '../commands/lab-trade.ts';
import { labWire } from '../commands/wire.ts';
import { s } from './core.ts';

import type { CommandSpec } from './core.ts';

export const labCommands: CommandSpec[] = [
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
    run: (args) =>
      labProgression({
        seed: s(args, 'seed') ?? null,
        years: s(args, 'years') ?? null,
        mentorship: s(args, 'mentorship') ?? null,
        manifest: s(args, 'manifest') ?? null,
        verbose: hasOption(args, 'verbose'),
      }),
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
    run: (args) =>
      labWire({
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
      }),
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
    run: (args) =>
      labDraft({
        class: s(args, 'class'),
        seed: s(args, 'seed'),
        'scouting-level': s(args, 'scouting-level'),
      }),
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
    run: (args) =>
      labTrade({
        season: s(args, 'season'),
        seed: s(args, 'seed'),
      }),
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
    },
    help: `  lab hot-seat           Run a headless multi-year Hot Seat clock through all six
                         phases (regular season, playoffs, lottery/draft, options/
                         extensions/free agency, progression/retirements, next season)
                         and print the mandate header, GM ledger, and A+..F report card.
                         --seed <n|hex>       Run seed (folder default 1)
                         --years <4|5>        Hot Seat clock length (default 4; scenarios fix it at 4)
                         --teams <even 6..30> League size for smoke/lab runs (default 30)
                         --team <franchiseId> User franchise (default first selected team)
                         --manifest <path>    Manifest path (default apps/web/static/data/manifest.json)
                         --scenario <id>      Historical run: okc-2012|phi-2013|bkn-2013|sas-2023
                                              (30-team league, scenario user team/mandate/clock,
                                              era profile by season year, featured core players
                                              are never shopped by the hands-off auto GM)
                         --scenario-catalog <path>
                                              Historical catalog JSON (default
                                              apps/web/static/data/hot-seat/catalog.json)
                         Hands-off audit sweep (5 seeds per scenario, deterministic):
                           for s in 1 2 3 4 5; do
                             bun run hoop-rush lab hot-seat --scenario okc-2012 --seed $s --format json
                           done
                         (repeat with phi-2013, bkn-2013, sas-2023; a fired outcome is a
                         legitimate terminal result, not a lab failure)`,
    run: (args) =>
      labHotSeat({
        seed: s(args, 'seed'),
        years: s(args, 'years'),
        teams: s(args, 'teams'),
        team: s(args, 'team'),
        scenario: s(args, 'scenario'),
        scenarioCatalog: s(args, 'scenario-catalog'),
        manifest: s(args, 'manifest'),
      }),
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
    run: (args) =>
      labProspectGen({
        classes: s(args, 'classes'),
        'class-size': s(args, 'class-size'),
        'start-year': s(args, 'start-year'),
        cooldown: s(args, 'cooldown'),
        seed: s(args, 'seed'),
        'deck-manifest': s(args, 'deck-manifest'),
      }),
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
    run: (args) =>
      labPortraitDeck({
        classes: s(args, 'classes'),
        'class-size': s(args, 'class-size'),
        'start-year': s(args, 'start-year'),
        cooldown: s(args, 'cooldown'),
        seed: s(args, 'seed'),
        'deck-manifest': s(args, 'deck-manifest'),
      }),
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
    run: (args) =>
      labMoraleExperiment({
        seed: s(args, 'seed'),
        teams: s(args, 'teams'),
        seasons: s(args, 'seasons'),
        probeSlots: s(args, 'probe-slots'),
        manifest: s(args, 'manifest'),
      }),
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
    run: (args) =>
      labFreeAgency({
        season: s(args, 'season'),
        seed: s(args, 'seed'),
      }),
  },
];
