import { n } from './core.ts';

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
    run: async (args) => {
      const { capRushBenchmark } = await import('../commands/cap-rush-benchmark.ts');
      return capRushBenchmark({
        samples: n(args, 'samples') ?? undefined,
        policy: n(args, 'policy') ?? undefined,
        baseline: n(args, 'baseline') ?? undefined,
        'write-baseline': n(args, 'write-baseline') ?? undefined,
      });
    },
  },
];
