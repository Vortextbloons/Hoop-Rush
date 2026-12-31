import { hasOption } from '../args.ts';
import { pickU, s } from './core.ts';

import type { CommandSpec } from './core.ts';

export const calibrateCommands: CommandSpec[] = [
  {
    name: 'calibrate overall',
    options: { output: 'string' },
    help: `  calibrate overall      Freeze the Overall scale from player-seasons
                         across all supported NBA seasons.
                          --output <path>  Ratings model artifact`,
    run: async (args) => {
      const { calibrateOverall } = await import('../commands/calibrate-overall.ts');
      return calibrateOverall(s(args, 'output'));
    },
  },
  {
    name: 'calibrate run',
    options: {
      samples: 'string',
      'seed-from': 'string',
      workers: 'string',
      fixture: 'string',
      profile: 'string',
      era: 'string',
      'challenge-samples': 'string',
      'opponent-games': 'string',
      'allow-skipped': 'flag',
    },
    help: `  calibrate run          Compare seeded batches against the frozen era profile targets.
                         --samples N (default 2000)  --seed-from N  --profile <path>
                         --era <eraId> (default 1990s; selects the era-matched pool)
                         Exits 1 when any required gate fails.`,
    run: async (args) => {
      const { calibrateRun } = await import('../commands/calibrate.ts');
      return calibrateRun({
        samples: s(args, 'samples'),
        'seed-from': s(args, 'seed-from'),
        workers: s(args, 'workers'),
        profile: s(args, 'profile'),
        era: s(args, 'era'),
        'challenge-samples': s(args, 'challenge-samples'),
        'opponent-games': s(args, 'opponent-games'),
        'allow-skipped': hasOption(args, 'allow-skipped'),
      });
    },
  },
  {
    name: 'calibrate sensitivity',
    options: {
      samples: 'string',
      profile: 'string',
      era: 'string',
    },
    help: `  calibrate sensitivity  A/B the single-dimension sensitivity fixtures.
                         --samples N (default 2000)  --profile <path>  --era <eraId>`,
    run: async (args) => {
      const { calibrateSensitivity } = await import('../commands/calibrate.ts');
      return calibrateSensitivity(pickU(args, ['samples', 'profile', 'era']));
    },
  },
  {
    name: 'calibrate ratings',
    options: {
      player: 'string',
      report: 'string',
      samples: 'string',
      workers: 'string',
      output: 'string',
      manifest: 'string',
    },
    help: `  calibrate ratings      Generate the deterministic paired-simulation Ratings v3 artifact.
                          --samples N (default 256) --workers N --output <path>`,
    run: async (args) => {
      const { calibrateRatings } = await import('../commands/calibrate-ratings.ts');
      return calibrateRatings(
        pickU(args, ['samples', 'workers', 'output', 'manifest', 'player', 'report']),
      );
    },
  },
];
