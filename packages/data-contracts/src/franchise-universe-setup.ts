import { z } from 'zod';
import { franchiseIdSchema, playerIdSchema, seasonKeySchema } from './ids.ts';
import { universeStartableScenarioIdSchema } from './universe.ts';
import { addIssue } from './validation-issue.ts';

export const UNIVERSE_SETUP_KINDS = ['franchise', 'hot-seat', 'fantasy-draft'] as const;

/** Optional injury-frequency preset (0–150, league default 100) seeded at run creation. */
const injuryFrequencySchema = z.number().int().min(0).max(150).optional();

/**
 * How a MyNBA run starts. Every variant shares the Hot Seat league state and
 * gameplay; `kind` selects the starting conditions and challenge rules.
 */
export const universeSetupSchema = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('franchise'),
      seasonKey: seasonKeySchema,
      userTeamId: franchiseIdSchema,
      injuryFrequency: injuryFrequencySchema,
    }),
    z.object({
      kind: z.literal('hot-seat'),
      scenarioId: universeStartableScenarioIdSchema,
      injuryFrequency: injuryFrequencySchema,
    }),
    z.object({
      kind: z.literal('fantasy-draft'),
      seasonKey: seasonKeySchema,
      userTeamId: franchiseIdSchema,
      playerIds: z.array(playerIdSchema).min(1),
      injuryFrequency: injuryFrequencySchema,
    }),
  ])
  .superRefine((setup, ctx) => {
    if (setup.kind !== 'fantasy-draft') return;
    if (new Set(setup.playerIds).size !== setup.playerIds.length) {
      addIssue(ctx, ['playerIds'], 'playerIds cannot repeat');
    }
  });

export type UniverseSetup = z.infer<typeof universeSetupSchema>;
export type UniverseSetupKind = UniverseSetup['kind'];
export type UniverseFranchiseSetup = Extract<UniverseSetup, { kind: 'franchise' }>;
export type UniverseUniverseSetup = Extract<UniverseSetup, { kind: 'hot-seat' }>;
export type UniverseFantasyDraftSetup = Extract<UniverseSetup, { kind: 'fantasy-draft' }>;
