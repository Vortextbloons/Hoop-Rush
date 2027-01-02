import { hasOption, parseOption } from '../args.ts';
import { DEFAULT_MANIFEST } from '../paths.ts';
import { pickU, s } from './core.ts';

import type { CommandSpec } from './core.ts';

export const dataCommands: CommandSpec[] = [
  {
    name: 'data validate',
    options: { input: 'string' },
    help: `  data validate          Validate the curated Universe asset set: manifest,
                         lineage, eras, draft catalog, face index, era simulation
                         profiles, and the franchise-universe catalog.
                         --input <path>   Manifest path (default apps/universe/assets/data/manifest.json)
                         --verbose        Show per-artifact hash verification details`,
    run: async (args) => {
      const { dataValidate } = await import('../commands/data-validate.ts');
      const input = parseOption(args, 'input', DEFAULT_MANIFEST);
      return dataValidate(input, hasOption(args, 'verbose'));
    },
  },
  {
    name: 'data coverage',
    options: { input: 'string', franchise: 'string', era: 'string', status: 'string' },
    help: `  data coverage          Field availability, provenance, confidence, and playable
                         status by season, era, franchise, and pool.
                          --input <path>   Manifest path (default apps/universe/assets/data/manifest.json)
                          --franchise <id> --era <id> --status <available|unavailable>`,
    run: async (args) => {
      const { dataCoverage } = await import('../commands/data-coverage.ts');
      return dataCoverage({
        input: parseOption(args, 'input', DEFAULT_MANIFEST),
        franchise: s(args, 'franchise'),
        era: s(args, 'era'),
        status: s(args, 'status'),
      });
    },
  },
  {
    name: 'data lineage-audit',
    options: { input: 'string', 'verify-logos': 'flag' },
    help: `  data lineage-audit     Prove lineage ranges map to exactly one slot, detect
                         gaps/overlaps/duplicates, verify pool ownership and
                         per-segment historical logo metadata.
                          --input <path>   Manifest path (default apps/universe/assets/data/manifest.json)
                          --verify-logos   Fetch each segment's primary logo candidate`,
    run: async (args) => {
      const { dataLineageAudit } = await import('../commands/data-lineage-audit.ts');
      return dataLineageAudit({ input: parseOption(args, 'input', DEFAULT_MANIFEST), verifyLogos: hasOption(args, 'verify-logos') });
    },
  },
  {
    name: 'data derive',
    options: { player: 'string', season: 'string', franchise: 'string' },
    help: `  data derive            Reproduce one player-season's complete derivation trace:
                         source inputs, field-method registry, priors, shrinkage,
                         unclamped values, and version boundaries.
                          --player <id> --season <2024-25> --franchise <id>`,
    run: async (args) => {
      const { dataDerive } = await import('../commands/data-derive.ts');
      return dataDerive(pickU(args, ['player', 'season', 'franchise']));
    },
  },
];
