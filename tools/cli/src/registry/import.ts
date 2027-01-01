import { hasOption } from '../args.ts';
import { n, pick } from './core.ts';

import type { CommandSpec } from './core.ts';

export const importCommands: CommandSpec[] = [
  {
    name: 'import ratings',
    options: { seasons: 'string', 'force-ratings': 'flag', 'overall-only': 'flag', workers: 'string' },
    help: `  import ratings         Derive ratings/tendencies/traits/contracts from fetched
                         raw-data roster + season-stats (Python stays the fetch
                         layer only). --seasons 2024-25,2023-24 (comma-separated)
                         --force-ratings       Recompute already-rated seasons
                          --overall-only   Rebuild Overall without changing skills`,
    run: async (args) => {
      const { importRatings } = await import('../commands/import.ts');
      return importRatings({
        seasons: n(args, 'seasons'),
        forceRatings: hasOption(args, 'force-ratings'),
        overallOnly: hasOption(args, 'overall-only'),
        workers: n(args, 'workers'),
      });
    },
  },
  {
    name: 'import historical-splits',
    options: { seasons: 'string', out: 'string', 'holdout-from': 'string' },
    help: `  import historical-splits
                         Train the era-masked extended-split reconstruction
                         model on modern tracking seasons (default
                         2013-14..2024-25) and write the artifact to
                         static data. --seasons 2024-25,2023-24
                         --holdout-from 2022-23 (default)  --out <path>`,
    run: async (args) => {
      const { trainHistoricalSplitsCommand } = await import('../commands/historical-splits.ts');
      return trainHistoricalSplitsCommand({ seasons: n(args, 'seasons'), out: n(args, 'out'), holdoutFrom: n(args, 'holdout-from') });
    },
  },
  {
    name: 'import pools',
    options: { pools: 'string', all: 'flag', 'no-assets': 'flag', workers: 'string' },
    help: `  import pools           Build franchise-era pools (spec/02) and update the
                         manifest pool index.
                         --pools lakers/1990s,celtics/1980s  Targets (comma-sep)
                         --all                 Every available (franchise, era)
                          --no-assets           Skip headshot/photo annotation
                          (annotation stays in scripts/annotate-markers.mjs)`,
    run: async (args) => {
      const { importPools } = await import('../commands/import.ts');
      return importPools({
        pools: n(args, 'pools'),
        all: hasOption(args, 'all'),
        noAssets: hasOption(args, 'no-assets'),
        workers: n(args, 'workers'),
      });
    },
  },
  {
    name: 'import era-profile',
    options: { era: 'string' },
    help: `  import era-profile     Derive era simulation profiles from packaged stints +
                         Lakers pool anchors. --era 1990s,1980s (default all)`,
    run: async (args) => {
      const { importEraProfile } = await import('../commands/import.ts');
      return importEraProfile(pick(args, ['era']));
    },
  },
  {
    name: 'import manifest',
    options: {},
    help: `  import manifest        Refresh manifest content hashes for pools, era profiles,
                         opponents, and the bracket artifact`,
    run: async () => {
      const { importManifest } = await import('../commands/import.ts');
      return importManifest();
    },
  },
  {
    name: 'import full-court-health',
    options: { profiles: 'string', evidence: 'string' },
    help: `  import full-court-health
                         Package Full Court historical injury profiles from the
                         cached derivation, or reuse a matching pinned asset when
                         local evidence is absent. --profiles <path> --evidence <path>`,
    run: async (args) => {
      const { importFullCourtHealth } = await import('../commands/import.ts');
      return importFullCourtHealth(pick(args, ['profiles', 'evidence']));
    },
  },
  {
    name: 'import rewrite-catalog',
    options: {},
    help: `  import rewrite-catalog Package the twelve Rewrite scenarios with real rosters,
                         era rules, historical team names, and real benchmarks`,
    run: async () => {
      const { importRewriteCatalog } = await import('../commands/import.ts');
      return importRewriteCatalog();
    },
  },
  {
    name: 'import freeze',
    options: { report: 'string', era: 'string' },
    help: `  import freeze          Freeze a calibrate-run baseline into the era profile.
                         --report <calibrate-report.json>  (required)
                         --era <eraId> (default 1990s)`,
    run: async (args) => {
      const { importFreeze } = await import('../commands/import.ts');
      return importFreeze(pick(args, ['report', 'era']));
    },
  },
  {
    name: 'import run-all',
    options: {
      seasons: 'string',
      'include-schedule': 'flag',
      'force-stints': 'flag',
      'force-ratings': 'flag',
      workers: 'string',
      'skip-bbref': 'flag',
      pools: 'string',
    },
    help: `  import run-all         Full pipeline: Python fetch layer (rosters, stints,
                         season stats, schedule, bbref ids) then native ratings
                         and pools.
                         --seasons 2024-25,2023-24  --workers N (default 6)
                         --include-schedule  --force-stints  --force-ratings
                         --skip-bbref  --pools lakers/1990s`,
    run: async (args) => {
      const { importRunAll } = await import('../commands/import.ts');
      return importRunAll({
        seasons: n(args, 'seasons'),
        includeSchedule: hasOption(args, 'include-schedule'),
        forceStints: hasOption(args, 'force-stints'),
        forceRatings: hasOption(args, 'force-ratings'),
        workers: n(args, 'workers'),
        skipBbref: hasOption(args, 'skip-bbref'),
        pools: n(args, 'pools'),
      });
    },
  },
];
