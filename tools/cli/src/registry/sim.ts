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
