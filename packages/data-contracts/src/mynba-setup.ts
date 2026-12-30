import { z } from 'zod';
import { franchiseIdSchema, playerIdSchema, seasonKeySchema } from './ids.ts';
import { hotSeatScenarioIdSchema } from './hot-seat.ts';
import { addIssue } from './validation-issue.ts';

export const MYNBA_SETUP_KINDS = ['franchise', 'hot-seat', 'historical', 'fantasy-draft'] as const;

/**
 * How a MyNBA run starts. Every variant shares the Hot Seat league state and
 * gameplay; `kind` selects the starting conditions and challenge rules.
 */
export const myNbaSetupSchema = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('franchise'),
      seasonKey: seasonKeySchema,
      userTeamId: franchiseIdSchema,
    }),
    z.object({
      kind: z.literal('hot-seat'),
      scenarioId: hotSeatScenarioIdSchema,
    }),
    z.object({
      kind: z.literal('historical'),
      scenarioId: z.string().min(1).max(64),
    }),
    z.object({
      kind: z.literal('fantasy-draft'),
      seasonKey: seasonKeySchema,
      userTeamId: franchiseIdSchema,
      playerIds: z.array(playerIdSchema).min(1),
    }),
  ])
  .superRefine((setup, ctx) => {
    if (setup.kind !== 'fantasy-draft') return;
    if (new Set(setup.playerIds).size !== setup.playerIds.length) {
      addIssue(ctx, ['playerIds'], 'playerIds cannot repeat');
    }
  });

export type MyNbaSetup = z.infer<typeof myNbaSetupSchema>;
export type MyNbaSetupKind = MyNbaSetup['kind'];
export type MyNbaFranchiseSetup = Extract<MyNbaSetup, { kind: 'franchise' }>;
export type MyNbaHotSeatSetup = Extract<MyNbaSetup, { kind: 'hot-seat' }>;
export type MyNbaHistoricalSetup = Extract<MyNbaSetup, { kind: 'historical' }>;
export type MyNbaFantasyDraftSetup = Extract<MyNbaSetup, { kind: 'fantasy-draft' }>;
