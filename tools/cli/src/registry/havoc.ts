import { UsageError, hasOption } from '../args.ts';
import { n } from './core.ts';

import type { CommandSpec } from './core.ts';

export const havocCommands: CommandSpec[] = [
  {
    name: 'havoc simulate',
    options: {
      seed: 'string',
      picks: 'string',
      comparison: 'flag',
      manifest: 'string',
    },
    help: `  havoc simulate         Run a headless Havoc draft + simulated battle series.
                         --seed <hex>          Run seed (required)
                         --picks <n>           Draft picks per side (default 8)
                         --comparison          Include a normal-vs-havoc comparison run
                         --manifest <path>     Manifest path`,
    run: async (args) => {
      const { havocSimulate } = await import('../commands/havoc-simulate.ts');
      return havocSimulate({
        seed: n(args, 'seed'),
        picks: n(args, 'picks'),
        comparison: hasOption(args, 'comparison'),
        manifest: n(args, 'manifest'),
      });
    },
  },
  {
    name: 'havoc audit',
    options: { input: 'string', manifest: 'string' },
    maxPositionals: 1,
    help: `  havoc audit            Audit a saved Havoc simulate report for seeded
                         determinism, accounting, and tape integrity.
                         --input <report.json>  Report path (or pass it positionally)
                         --manifest <path>      Manifest path`,
    run: async (args) => {
      const { havocAudit } = await import('../commands/havoc-audit.ts');
      const inline = args.command[2] ?? null;
      const trailing = args.positional[0] ?? null;
      if (
        args.command.length > 3 ||
        args.positional.length > 1 ||
        (inline !== null && trailing !== null)
      ) {
        throw new UsageError('havoc audit accepts at most one report path');
      }
      return havocAudit({
        input: n(args, 'input'),
        positional: inline ?? trailing,
        manifest: n(args, 'manifest'),
      });
    },
  },
];
