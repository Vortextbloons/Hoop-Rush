import { n } from './core.ts';
import { capRushBenchmark } from '../commands/cap-rush-benchmark.ts';

import type { CommandSpec } from './core.ts';

export const capRushCommands: CommandSpec[] = [
  {
    name: 'cap-rush benchmark',
    help: `  cap-rush benchmark     Cap Rush phase timings. (Prefer: perf cap-rush.)`,
    options: {
      samples: 'string',
      policy: 'string',
      baseline: 'string',
      'write-baseline': 'string',
    },
    run: (args) =>
      capRushBenchmark({
        samples: n(args, 'samples') ?? undefined,
        policy: n(args, 'policy') ?? undefined,
        baseline: n(args, 'baseline') ?? undefined,
        'write-baseline': n(args, 'write-baseline') ?? undefined,
      }),
  },
];
