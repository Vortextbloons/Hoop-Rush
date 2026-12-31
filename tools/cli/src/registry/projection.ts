import { hasOption } from '../args.ts';
import { n } from './core.ts';

import type { CommandSpec } from './core.ts';

export const projectionCommands: CommandSpec[] = [
  {
    name: 'projection base',
    options: {
      fixture: 'string',
      manifest: 'string',
      model: 'string',
      era: 'string',
      reference: 'string',
    },
    help: `  projection base        Score a fixture lineup through the packaged projection model
                         and print the base-five projection plus diagnostics.
                         --fixture <path>      Fixture JSON path
                         --manifest <path>     Manifest path (default apps/web/static/data/manifest.json)
                         --model <path>        Projection model artifact override
                         --era <eraId>         Simulation era (default packaged)
                         --reference <path>    Reference projection JSON to diff against`,
    run: async (args) => {
      const { projectionBase } = await import('../commands/projection.ts');
      return projectionBase({
        fixture: n(args, 'fixture'),
        manifest: n(args, 'manifest'),
        model: n(args, 'model'),
        era: n(args, 'era'),
        reference: n(args, 'reference'),
        verbose: hasOption(args, 'verbose'),
      });
    },
  },
  {
    name: 'projection build',
    options: { manifest: 'string', out: 'string', write: 'flag' },
    help: `  projection build       Build the projection model artifact from packaged data.
                         --manifest <path>     Manifest path (default apps/web/static/data/manifest.json)
                         --out <path>          Output path for the built artifact
                         --write               Write the artifact to its manifest path`,
    run: async (args) => {
      const { projectionBuild } = await import('../commands/projection.ts');
      return projectionBuild({
        manifest: n(args, 'manifest'),
        out: n(args, 'out'),
        write: hasOption(args, 'write'),
        verbose: hasOption(args, 'verbose'),
      });
    },
  },
  {
    name: 'projection calibrate-base',
    options: {
      manifest: 'string',
      model: 'string',
      samples: 'string',
      era: 'string',
      out: 'string',
      validate: 'flag',
      'write-model': 'flag',
    },
    help: `  projection calibrate-base  Calibrate the projection base-five model against
                         sampled lineup outcomes.
                         --manifest <path> --model <path> --samples N --era <eraId>
                         --out <path> --validate --write-model`,
    run: async (args) => {
      const { projectionCalibrateBase } = await import('../commands/projection.ts');
      return projectionCalibrateBase({
        manifest: n(args, 'manifest'),
        model: n(args, 'model'),
        samples: n(args, 'samples'),
        era: n(args, 'era'),
        out: n(args, 'out'),
        validate: hasOption(args, 'validate'),
        'write-model': hasOption(args, 'write-model'),
        verbose: hasOption(args, 'verbose'),
      });
    },
  },
  {
    name: 'projection validate',
    options: {
      manifest: 'string',
      model: 'string',
      samples: 'string',
      era: 'string',
      out: 'string',
      validate: 'flag',
      'write-model': 'flag',
    },
    help: `  projection validate    Validate the projection base-five model against sampled
                         lineup outcomes (read-only validation mode).
                         --manifest <path> --model <path> --samples N --era <eraId>`,
    run: async (args) => {
      const { projectionCalibrateBase } = await import('../commands/projection.ts');
      return projectionCalibrateBase({
        manifest: n(args, 'manifest'),
        model: n(args, 'model'),
        samples: n(args, 'samples'),
        era: n(args, 'era'),
        out: n(args, 'out'),
        validate: true,
        'write-model': false,
        verbose: hasOption(args, 'verbose'),
      });
    },
  },
  {
    name: 'projection benchmark',
    options: { manifest: 'string', model: 'string', era: 'string', samples: 'string' },
    help: `  projection benchmark   Projection scoring timings. (Prefer: perf projection.)`,
    run: async (args) => {
      const { projectionBenchmark } = await import('../commands/projection.ts');
      return projectionBenchmark({
        manifest: n(args, 'manifest'),
        model: n(args, 'model'),
        era: n(args, 'era'),
        samples: n(args, 'samples'),
        verbose: hasOption(args, 'verbose'),
      });
    },
  },
];
