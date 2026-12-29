import { pickU, s } from './core.ts';
import { hasOption, parseOption } from '../args.ts';
import { dataCoverage } from '../commands/data-coverage.ts';
import { dataDerive } from '../commands/data-derive.ts';
import { dataLineageAudit } from '../commands/data-lineage-audit.ts';
import { DEFAULT_MANIFEST } from '../commands/data-loader.ts';
import { dataValidate } from '../commands/data-validate.ts';

import type { CommandSpec } from './core.ts';

export const dataCommands: CommandSpec[] = [
  {
    name: 'data validate',
    options: { input: 'string' },
    help: `  data validate          Validate the manifest, lineage, eras, pools, era
                         simulation profiles, and opponent artifacts.
                         --input <path>   Manifest path (default apps/web/static/data/manifest.json)
                         --verbose        Show per-artifact hash verification details`,
    run: (args) => {
      const input = parseOption(args, 'input', DEFAULT_MANIFEST);
      return dataValidate(input, hasOption(args, 'verbose'));
    },
  },
  {
    name: 'data coverage',
    options: { input: 'string', franchise: 'string', era: 'string', status: 'string' },
    help: `  data coverage          Field availability, provenance, confidence, and playable
                         status by season, era, franchise, and pool.
                          --input <path>   Manifest path (default apps/web/static/data/manifest.json)
                          --franchise <id> --era <id> --status <available|unavailable>`,
    run: (args) =>
      dataCoverage({
        input: parseOption(args, 'input', DEFAULT_MANIFEST),
        franchise: s(args, 'franchise'),
        era: s(args, 'era'),
        status: s(args, 'status'),
      }),
  },
  {
    name: 'data lineage-audit',
    options: { input: 'string', 'verify-logos': 'flag' },
    help: `  data lineage-audit     Prove lineage ranges map to exactly one slot, detect
                         gaps/overlaps/duplicates, verify pool ownership and
                         per-segment historical logo metadata.
                          --input <path>   Manifest path (default apps/web/static/data/manifest.json)
                          --verify-logos   Fetch each segment's primary logo candidate`,
    run: (args) =>
      dataLineageAudit({
        input: parseOption(args, 'input', DEFAULT_MANIFEST),
        verifyLogos: hasOption(args, 'verify-logos'),
      }),
  },
  {
    name: 'data derive',
    options: { player: 'string', season: 'string', franchise: 'string' },
    help: `  data derive            Reproduce one player-season's complete derivation trace:
                         source inputs, field-method registry, priors, shrinkage,
                         unclamped values, and version boundaries.
                          --player <id> --season <2024-25> --franchise <id>`,
    run: (args) => dataDerive(pickU(args, ['player', 'season', 'franchise'])),
  },
];
