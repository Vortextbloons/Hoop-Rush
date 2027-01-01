import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { franchiseIdSchema, playerIdSchema, seasonKeySchema } from './ids.ts';
import { _idString } from './universe-core.ts';
import { franchisePrepIdSchema, franchiseSchemeIdSchema } from './universe-systems.ts';

export const universeTrainingIntensitySchema = z.enum(['light', 'standard', 'heavy']);
export type UniverseTrainingIntensity = z.infer<typeof universeTrainingIntensitySchema>;

export const UNIVERSE_ROLE_EXPECTATIONS = ['star', 'starter', 'sixth-man', 'rotation', 'development'] as const;
export const universeRoleExpectationSchema = z.enum(UNIVERSE_ROLE_EXPECTATIONS);
export type UniverseRoleExpectation = z.infer<typeof universeRoleExpectationSchema>;

/** A role/minutes promise made to a player (e.g. on signing). Keyed by playerId on the state. */
export const UNIVERSE_STARTING_FIVE_SIZE = 5 as const;
export const UNIVERSE_MAX_PLAYER_MINUTES = 48 as const;
export const UNIVERSE_MINUTE_TOTAL = 240 as const;

export const universeRolePromiseSchema = z.object({
  teamId: franchiseIdSchema,
  role: universeRoleExpectationSchema,
  minutes: z.number().int().min(0).max(UNIVERSE_MAX_PLAYER_MINUTES).optional(),
  /**
   * Season year the promise was made and the last season it covers.
   * Promises are season commitments, not lifetime contracts: once
   * `seasonYear` passes `expiresSeasonYear` the commitment concludes
   * (see syncUniverseCoaching). Absent on promises made before the
   * lifecycle existed; those are treated as already-concluded only
   * after evaluation stamps them (see morale).
   */
  madeSeasonYear: z.number().int().min(1900).max(2100).optional(),
  expiresSeasonYear: z.number().int().min(1900).max(2100).optional(),
});
export type UniverseRolePromise = z.infer<typeof universeRolePromiseSchema>;

export const UNIVERSE_TRAINING_FOCUSES = ['shooting', 'defense', 'playmaking', 'rebounding', 'athleticism', 'iq'] as const;
export const universeTrainingFocusSchema = z.enum(UNIVERSE_TRAINING_FOCUSES);
export type UniverseTrainingFocus = z.infer<typeof universeTrainingFocusSchema>;

export const UNIVERSE_OFFSEASON_PROGRAMS = ['skills', 'strength', 'recovery', 'chemistry'] as const;
export const universeOffseasonProgramSchema = z.enum(UNIVERSE_OFFSEASON_PROGRAMS);
export type UniverseOffseasonProgram = z.infer<typeof universeOffseasonProgramSchema>;

/** Persisted per-team scheme fit (grown each offseason by reps); keyed by teamId on coaching. */
export const universeSchemeFitStateSchema = z.object({
  teamId: franchiseIdSchema,
  schemeId: franchiseSchemeIdSchema,
  fitByPlayer: z.record(_idString, z.number().min(5).max(99)),
  seasonsInScheme: z.number().int().min(0),
  lastSeasonYear: z.number().int(),
});
export type UniverseSchemeFitState = z.infer<typeof universeSchemeFitStateSchema>;

export const universeCoachingSchema = z
  .object({
    startingFive: z.array(playerIdSchema).max(UNIVERSE_STARTING_FIVE_SIZE).optional(),
    minuteTargets: z.record(_idString, z.number().int().min(0).max(UNIVERSE_MAX_PLAYER_MINUTES)).optional(),
    developmentPlayerId: playerIdSchema.nullable().optional(),
    trainingIntensity: universeTrainingIntensitySchema.optional(),
    trainingFocus: universeTrainingFocusSchema.nullable().optional(),
    offseasonProgram: universeOffseasonProgramSchema.nullable().optional(),
    /** Installed team system; omitted on legacy saves until the user saves a plan. */
    schemeId: franchiseSchemeIdSchema.optional(),
    /** Pre-game opponent prep; omitted means the staff chooses automatically. */
    prepId: franchisePrepIdSchema.optional(),
    /** Persisted scheme fit per team; omitted on legacy saves (rebuilt from roster). */
    schemeFitByTeam: z.record(_idString, universeSchemeFitStateSchema).optional(),
  })
  .superRefine((coaching, ctx) => {
    if (coaching.startingFive !== undefined && new Set(coaching.startingFive).size !== coaching.startingFive.length) {
      addIssue(ctx, ['startingFive'], 'startingFive cannot repeat a player');
    }
  });
export type FranchiseUniverseCoaching = z.infer<typeof universeCoachingSchema>;

export const UNIVERSE_MANDATE_KINDS = [
  'win-championship',
  'reach-conference-finals',
  'win-total',
  'make-playoffs',
  'win-titles',
  'win-playoff-series',
  'reach-finals',
] as const;
export const hotSeatMandateKindSchema = z.enum(UNIVERSE_MANDATE_KINDS);
export const hotSeatMandateSchema = z.object({
  kind: hotSeatMandateKindSchema,
  label: z.string().min(1).max(96),
  description: z.string().min(1).max(240),
  targetWins: z.number().int().min(0).max(500).nullable(),
  targetPlayoffs: z.number().int().min(0).max(5).nullable(),
  targetTitles: z.number().int().min(0).max(5).nullable().optional(),
  targetSeriesWins: z.number().int().min(0).max(20).nullable().optional(),
});
export type HotSeatMandate = z.infer<typeof hotSeatMandateSchema>;

export const universeStretchBadgeSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(48),
  detail: z.string().min(1).max(160),
  earnedSeasonKey: seasonKeySchema,
});
export type UniverseStretchBadge = z.infer<typeof universeStretchBadgeSchema>;

export const universeHeaderSchema = z.object({
  clockYears: z.number().int().min(1).max(5),
  startedSeasonYear: z.number().int().min(1900).max(2100),
  tradeDeadlineSlot: z.number().int().min(50).max(55),
  ownerMandate: hotSeatMandateSchema,
  stretchBadge: universeStretchBadgeSchema.nullable(),
  stretchBadges: z.array(universeStretchBadgeSchema).max(20).default([]),
  scenarioId: z.string().min(1).max(64).optional(),
});
export type UniverseHeader = z.infer<typeof universeHeaderSchema>;

export const _ledgerEntryBase = { entryId: z.string().min(1).max(96), seasonKey: seasonKeySchema };
