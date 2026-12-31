import { pickU } from './core.ts';

import type { CommandSpec } from './core.ts';

const auditOptions = {
  seed: 'string',
  samples: 'string',
  manifest: 'string',
} as const;

export const modeAuditCommands: CommandSpec[] = [
  {
    name: 'classic audit',
    options: auditOptions,
    help: `  classic audit          Validate the classic draft catalog and a seeded draft.
                          --seed <hex>          Draft seed (default derived)
                          --samples N         Pools to coverage-check (default all)
                          --manifest <path>     Manifest path`,
    run: async (args) => {
      const { classicAudit } = await import('../commands/mode-audit.ts');
      return classicAudit(pickU(args, ['seed', 'samples', 'manifest']));
    },
  },
  {
    name: 'sandbox audit',
    options: auditOptions,
    help: `  sandbox audit          Convert every packaged pool player via the sandbox
                          adapter and schema-validate the simulation player.
                          --samples N         Pools to check (default all)
                          --manifest <path>     Manifest path`,
    run: async (args) => {
      const { sandboxAudit } = await import('../commands/mode-audit.ts');
      return sandboxAudit(pickU(args, ['seed', 'samples', 'manifest']));
    },
  },
  {
    name: 'rewrite audit',
    options: { ...auditOptions, slots: 'string' },
    help: `  rewrite audit          Create a seeded run per scenario, advance slots,
                          and check schedule accounting + determinism.
                          --seed <hex>          Base seed (default derived per scenario)
                          --slots N           Regular slots per scenario (default 1, max 10)
                          --samples N         Scenarios to check (default all)
                          --manifest <path>     Manifest path`,
    run: async (args) => {
      const { rewriteAudit } = await import('../commands/mode-audit.ts');
      return rewriteAudit(pickU(args, ['seed', 'samples', 'slots', 'manifest']));
    },
  },
];
