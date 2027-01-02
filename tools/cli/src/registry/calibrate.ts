import { hasOption } from '../args.ts';
import { s } from './core.ts';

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
    name: 'calibrate league',
    options: {
      teams: 'string',
      seeds: 'string',
      slots: 'string',
      seed: 'string',
      manifest: 'string',
      blowouts: 'flag',
      'experiment-games': 'string',
    },
    help: `  calibrate league       Universe league calibration sample: actual rosters, CPU rotations
                         and in-game fatigue over repeated seeds. Reports per-game rows,
                         trips vs box-estimated possessions, pace under each definition,
                         shooting zones, blowouts/overtimes, and a venue-adjusted margin
                         variance decomposition (matchup noise corrected).
                          --teams N (default 30, even 6..30)  --seeds N (default 3)
                          --slots N (default 82, 1..82)  --seed <label>
                          --manifest <path>
                          --blowouts           Run controlled identical-team isolation suite
                                               (fixed five, no fatigue, neutral venue,
                                               no interaction pass, equalized talent)
                          --experiment-games N Paired games per blowout experiment (default 500)`,
    run: async (args) => {
      const { calibrateLeague } = await import('../commands/calibrate-league.ts');
      return calibrateLeague({
        teams: s(args, 'teams'),
        seeds: s(args, 'seeds'),
        slots: s(args, 'slots'),
        seed: s(args, 'seed'),
        manifest: s(args, 'manifest'),
        blowouts: hasOption(args, 'blowouts'),
        'experiment-games': s(args, 'experiment-games'),
      });
    },
  },
];
