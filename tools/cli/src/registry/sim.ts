import { hasOption, parseOption } from '../args.ts';
import { DEFAULT_MANIFEST } from '../paths.ts';
import { pickU, s } from './core.ts';

import type { CommandSpec } from './core.ts';

export const simCommands: CommandSpec[] = [
  {
    name: 'sim game',
    options: { input: 'string', seed: 'string', profile: 'string' },
    help: `  sim game               Simulate one game from a fixture with an explicit seed.
                          --input <fixture-id|path.json>
                                             equal|strong-medium|strong-weak, or a custom
                                             fixture JSON file path (schemaVersion 2 with
                                             home/away 5-player teams; see fixtures/equal.json)
                          --seed <hex>           Explicit game seed (required)
                          --profile <path>       Override the packaged 1990s era profile`,
    run: async (args) => {
      const { simGame } = await import('../commands/sim.ts');
      return simGame(pickU(args, ['input', 'seed', 'profile']));
    },
  },
  {
    name: 'sim batch',
    options: {
      seed: 'string',
      'seed-from': 'string',
      'seed-to': 'string',
      samples: 'string',
      workers: 'string',
      fixture: 'string',
      profile: 'string',
    },
    help: `  sim batch              Run seeded games over a deterministic seed range.
                          --fixture <id|path.json> Fixture id (default equal) or custom fixture JSON path
                          --seed-from N --seed-to N   Inclusive seed range
                          --samples N           Convenience for seed-to = seed-from + N - 1
                          --workers N           Chunks; results never depend on the count`,
    run: async (args) => {
      const { simBatch } = await import('../commands/sim.ts');
      return simBatch(pickU(args, ['fixture', 'seed-from', 'seed-to', 'samples', 'workers', 'profile']));
    },
  },
  {
    name: 'sim season',
    options: { fixture: 'string', samples: 'string', profile: 'string' },
    help: `  sim season             Simulate 82-game seasons and check per-game shooting
                         variance against independent per-shot binomial draws.
                          --fixture <id> (default equal) --samples N (default 1, max 10)`,
    run: async (args) => {
      const { simSeason } = await import('../commands/diagnose.ts');
      return simSeason(pickU(args, ['fixture', 'samples', 'profile']));
    },
  },
  {
    name: 'sim challenge',
    options: { lineup: 'string', seed: 'string', era: 'string', profile: 'string', bracket: 'string' },
    help: `  sim challenge          Run one complete 82-game challenge against the frozen bracket.
                         --lineup <ref[,...]>  Five players in G,G,F,F,C slot order
                                              (required). Refs are ids or names:
                                              playerId | playerId@franchise/era |
                                              Name | Name@Franchise | Name@Franchise/era.
                                              Ambiguous ids/names are rejected with
                                              qualifying forms; a franchise-qualified
                                              name picks the best peak (highest selection score)
                         --seed <hex>          Run seed (required)
                         --era <eraId>         Simulation era (default 2010s; selects the
                                               packaged era profile)
                         --profile <path>      Override the packaged era profile
                         --bracket <path>      Override the packaged bracket artifact`,
    run: async (args) => {
      const { simChallenge } = await import('../commands/challenge.ts');
      return simChallenge(pickU(args, ['lineup', 'seed', 'era', 'profile', 'bracket']));
    },
  },
  {
    name: 'bracket audit',
    options: { input: 'string' },
    help: `  bracket audit          Validate the frozen 30-team bracket and 82-game schedule:
                         schema/hash/versions, legal balanced lineups, duplicates,
                         strength percentiles and median, schedule counts and repeats,
                         and schedule regeneration.
                         --input <path>   Manifest path (default apps/web/static/data/manifest.json)`,
    run: async (args) => {
      const { bracketAudit } = await import('../commands/bracket-audit.ts');
      return bracketAudit(parseOption(args, 'input', DEFAULT_MANIFEST), hasOption(args, 'verbose'));
    },
  },
  {
    name: 'benchmark',
    options: {
      fixture: 'string',
      samples: 'string',
      'seed-from': 'string',
      'seed-to': 'string',
      workers: 'string',
      profile: 'string',
      baseline: 'string',
      'write-baseline': 'string',
      'device-profile': 'string',
      'cpu-load-threads': 'string',
      'memory-pressure-mb': 'string',
      'storage-latency-ms': 'string',
    },
    help: `  benchmark              Measure pool cold/cached, warm single-game, and 82-game throughput.
                         --fixture <id> (default equal) --samples N (default 50)
                         --seed-from N --workers N
                         --baseline <path> Compare matched fingerprints at 125% + noise.
                         --write-baseline <path> Write a versioned JSON baseline.
                         (Prefer: perf engine — canonical perf namespace, same measurement.)`,
    run: async (args) => {
      const { benchmark } = await import('../commands/benchmark.ts');
      return benchmark({
        fixture: s(args, 'fixture'),
        samples: s(args, 'samples'),
        'seed-from': s(args, 'seed-from'),
        'seed-to': s(args, 'seed-to'),
        workers: s(args, 'workers'),
        profile: s(args, 'profile'),
        baseline: s(args, 'baseline'),
        'write-baseline': s(args, 'write-baseline'),
        'device-profile': s(args, 'device-profile'),
        'cpu-load-threads': s(args, 'cpu-load-threads'),
        'memory-pressure-mb': s(args, 'memory-pressure-mb'),
        'storage-latency-ms': s(args, 'storage-latency-ms'),
      });
    },
  },
  {
    name: 'replay',
    options: { input: 'string', expected: 'string' },
    help: `  replay                 Reproduce a saved game input and compare with an expected result.
                         --input <game-input.json> --expected <game-result.json>`,
    run: async (args) => {
      const { replay } = await import('../commands/replay.ts');
      return replay({ input: s(args, 'input'), expected: s(args, 'expected') });
    },
  },
];
