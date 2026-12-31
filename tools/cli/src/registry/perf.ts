import { hasOption } from '../args.ts';
import { pickU } from './core.ts';

import type { CommandSpec } from './core.ts';

const surfaceOptions = {
  samples: 'string',
  baseline: 'string',
  'write-baseline': 'string',
} as const;

const deviceOptions = {
  'device-profile': 'string',
  'cpu-load-threads': 'string',
  'memory-pressure-mb': 'string',
  'storage-latency-ms': 'string',
} as const;

const devicePick = [
  'device-profile',
  'cpu-load-threads',
  'memory-pressure-mb',
  'storage-latency-ms',
] as const;
const deviceHelp = `                          --device-profile desktop|low-end
                           --cpu-load-threads N --memory-pressure-mb N --storage-latency-ms N
                           (low-end simulates a weak device on this machine: CPU oversubscription,
                           1 GB held RAM, added storage latency; calibration ops/s and work
                           units (ops) in the output are device-independent for projection.)`;

export const perfCommands: CommandSpec[] = [
  {
    name: 'perf report',
    options: {
      samples: 'string',
      baseline: 'string',
      'write-baseline': 'string',
      'cap-rush-baseline': 'string',
      'latency-path': 'string',
      projection: 'flag',
      harness: 'flag',
      universe: 'flag',
      ...deviceOptions,
    },
    help: `  perf report            Unified perf dashboard: engine + cap-rush benchmarks
                          (optional --projection, --harness, --universe), plus recorded latency tracks.
                          --samples N           Engine samples (default 50; cap-rush capped at 20)
                          --universe            Also run the Franchise Universe section (capped at 3 samples)
                          --projection          Also run the projection benchmark section
                          --harness             Also audit the recorded harness report (.verify-report.json)
                          --baseline <path>     Engine baseline (default ./perf-baseline.json if present)
                          --write-baseline <p>  Write engine baseline JSON
                          --cap-rush-baseline <p> Cap Rush baseline (default ./perf-cap-rush-baseline.json if present)
                          --latency-path <p>    Latency latest.json (default tools/latency-harness/results/latest.json)
${deviceHelp} (device flags apply to the engine section)`,
    run: async (args) => {
      const { perfReport } = await import('../commands/perf.ts');
      return perfReport({
        ...pickU(args, [
          'samples',
          'baseline',
          'write-baseline',
          'cap-rush-baseline',
          'latency-path',
          ...devicePick,
        ]),
        projection: hasOption(args, 'projection'),
        harness: hasOption(args, 'harness'),
        universe: hasOption(args, 'universe'),
      });
    },
  },
  {
    name: 'perf engine',
    options: { ...surfaceOptions, ...deviceOptions },
    help: `  perf engine            Engine timings (pool cold/cached, single game, 82-game).
                          --samples N (default 50) --baseline <path> --write-baseline <path>
${deviceHelp}
                          (Canonical home of the former top-level 'benchmark'.)`,
    run: async (args) => {
      const { perfEngine } = await import('../commands/perf.ts');
      return perfEngine(pickU(args, ['samples', 'baseline', 'write-baseline', ...devicePick]));
    },
  },
  {
    name: 'perf cap-rush',
    options: {
      samples: 'string',
      'cap-rush-baseline': 'string',
      'write-baseline': 'string',
      policy: 'string',
    },
    help: `  perf cap-rush          Cap Rush draft/season/postseason phase timings.
                          --samples N --cap-rush-baseline <path> --write-baseline <path> --policy <name>
                          (Canonical home of the former 'cap-rush benchmark'.)`,
    run: async (args) => {
      const { perfCapRush } = await import('../commands/perf.ts');
      return perfCapRush(pickU(args, ['samples', 'cap-rush-baseline', 'write-baseline', 'policy']));
    },
  },
  {
    name: 'perf universe',
    options: {
      samples: 'string',
      teams: 'string',
      baseline: 'string',
      'write-baseline': 'string',
      manifest: 'string',
    },
    help: `  perf universe          Franchise Universe (MyNBA / Hot Seat) lifecycle timings:
                          create league, save serialize/deserialize + size, state clone,
                          advance 10 slots, trade offers, report card, and a full
                          one-season lifecycle split by phase (regular, playoffs, draft,
                          offseason, progression, next-season setup). A 30-team season
                          takes ~25s per sample on a desktop CPU.
                          --samples N (default 3) --teams N (even, 6-30, default 30; smaller is much faster)
                          --baseline <path>     Compare against a baseline (default ./perf-universe-baseline.json if present)
                          --write-baseline <p>  Write current timings as the baseline JSON
                          --manifest <p>        Packaged-data manifest override`,
    run: async (args) => {
      const { perfUniverse } = await import('../commands/perf.ts');
      return perfUniverse(
        pickU(args, ['samples', 'teams', 'baseline', 'write-baseline', 'manifest']),
      );
    },
  },
  {
    name: 'perf projection',
    options: { samples: 'string', manifest: 'string', model: 'string', era: 'string' },
    help: `  perf projection        Projection model lineup scoring timings.
                          --samples N (default 500) --era <eraId> --model <path> --manifest <path>
                          (Canonical home of the former 'projection benchmark'.)`,
    run: async (args) => {
      const { perfProjection } = await import('../commands/perf.ts');
      return perfProjection(pickU(args, ['samples', 'manifest', 'model', 'era']));
    },
  },
  {
    name: 'perf latency',
    options: { run: 'flag', 'latency-path': 'string' },
    help: `  perf latency           Summarize recorded multiplayer latency tracks.
                          --run               Run the Docker latency harness first (needs local Supabase)
                          --latency-path <p>  Results latest.json path`,
    run: async (args) => {
      const { perfLatency } = await import('../commands/perf.ts');
      return perfLatency({
        run: hasOption(args, 'run'),
        'latency-path': pickU(args, ['latency-path'])['latency-path'],
      });
    },
  },
  {
    name: 'perf harness',
    options: {
      run: 'flag',
      'verify-report': 'string',
      baseline: 'string',
      'write-baseline': 'string',
      top: 'string',
      root: 'string',
    },
    help: `  perf harness           Audit the test/verify harness itself from the last verify run:
                          phase shares (format/check/lint/test), slowest tasks & test files
                          (bun .bun-test-timings.json), cache warmth, and baseline regressions.
                          --run                 Run bun verify --all --json first (takes minutes)
                          --verify-report <p>   Verify report path (default ./.verify-report.json)
                          --baseline <p>        Harness baseline (default ./perf-harness-baseline.json if present)
                          --write-baseline <p>  Write current timings as the baseline JSON
                          --top N               Slowest tasks / test files listed (default 10)
                          Pass = audit succeeded (report readable, no baseline regression);
                          verify pass/fail itself is in totals.failed.`,
    run: async (args) => {
      const { perfHarness } = await import('../commands/perf-harness.ts');
      return perfHarness({
        run: hasOption(args, 'run'),
        ...pickU(args, ['verify-report', 'baseline', 'write-baseline', 'top', 'root']),
      });
    },
  },
];
