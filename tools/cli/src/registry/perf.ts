import { hasOption } from '../args.ts';
import { pickU } from './core.ts';

import type { CommandSpec } from './core.ts';

export const perfCommands: CommandSpec[] = [
  {
    name: 'perf universe',
    options: { samples: 'string', teams: 'string', baseline: 'string', 'write-baseline': 'string', manifest: 'string' },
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
      const { universeBenchmark } = await import('../commands/perf-universe.ts');
      return universeBenchmark(pickU(args, ['samples', 'teams', 'baseline', 'write-baseline', 'manifest']));
    },
  },
  {
    name: 'perf harness',
    options: { run: 'flag', 'verify-report': 'string', baseline: 'string', 'write-baseline': 'string', top: 'string', root: 'string' },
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
      return perfHarness({ run: hasOption(args, 'run'), ...pickU(args, ['verify-report', 'baseline', 'write-baseline', 'top', 'root']) });
    },
  },
];
