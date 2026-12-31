import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { franchiseIdSchema, playerIdSchema, seasonKeySchema } from './ids.ts';
import { _idString } from './hot-seat-core.ts';
import { franchisePrepIdSchema, franchiseSchemeIdSchema } from './hot-seat-franchise.ts';

export const hotSeatTrainingIntensitySchema = z.enum(['light', 'standard', 'heavy']);
export type HotSeatTrainingIntensity = z.infer<typeof hotSeatTrainingIntensitySchema>;

export const HOT_SEAT_ROLE_EXPECTATIONS = [
  'star',
  'starter',
  'sixth-man',
  'rotation',
  'development',
] as const;
export const hotSeatRoleExpectationSchema = z.enum(HOT_SEAT_ROLE_EXPECTATIONS);
export type HotSeatRoleExpectation = z.infer<typeof hotSeatRoleExpectationSchema>;

/** A role/minutes promise made to a player (e.g. on signing). Keyed by playerId on the state. */
export const HOT_SEAT_STARTING_FIVE_SIZE = 5 as const;
export const HOT_SEAT_MAX_PLAYER_MINUTES = 48 as const;
export const HOT_SEAT_MINUTE_TOTAL = 240 as const;

export const hotSeatRolePromiseSchema = z.object({
  teamId: franchiseIdSchema,
  role: hotSeatRoleExpectationSchema,
  minutes: z.number().int().min(0).max(HOT_SEAT_MAX_PLAYER_MINUTES).optional(),
});
export type HotSeatRolePromise = z.infer<typeof hotSeatRolePromiseSchema>;

export const HOT_SEAT_TRAINING_FOCUSES = [
  'shooting',
  'defense',
  'playmaking',
  'rebounding',
  'athleticism',
  'iq',
] as const;
export const hotSeatTrainingFocusSchema = z.enum(HOT_SEAT_TRAINING_FOCUSES);
export type HotSeatTrainingFocus = z.infer<typeof hotSeatTrainingFocusSchema>;

export const HOT_SEAT_OFFSEASON_PROGRAMS = ['skills', 'strength', 'recovery', 'chemistry'] as const;
export const hotSeatOffseasonProgramSchema = z.enum(HOT_SEAT_OFFSEASON_PROGRAMS);
export type HotSeatOffseasonProgram = z.infer<typeof hotSeatOffseasonProgramSchema>;

export const hotSeatCoachingSchema = z
  .object({
    startingFive: z.array(playerIdSchema).max(HOT_SEAT_STARTING_FIVE_SIZE).optional(),
    minuteTargets: z
      .record(_idString, z.number().int().min(0).max(HOT_SEAT_MAX_PLAYER_MINUTES))
      .optional(),
    developmentPlayerId: playerIdSchema.nullable().optional(),
    trainingIntensity: hotSeatTrainingIntensitySchema.optional(),
    trainingFocus: hotSeatTrainingFocusSchema.nullable().optional(),
    offseasonProgram: hotSeatOffseasonProgramSchema.nullable().optional(),
    /** Installed team system; omitted on legacy saves until the user saves a plan. */
    schemeId: franchiseSchemeIdSchema.optional(),
    /** Pre-game opponent prep; omitted means the staff chooses automatically. */
    prepId: franchisePrepIdSchema.optional(),
  })
  .superRefine((coaching, ctx) => {
    if (
      coaching.startingFive !== undefined &&
      new Set(coaching.startingFive).size !== coaching.startingFive.length
    ) {
      addIssue(ctx, ['startingFive'], 'startingFive cannot repeat a player');
    }
  });
export type HotSeatCoaching = z.infer<typeof hotSeatCoachingSchema>;

export const HOT_SEAT_MANDATE_KINDS = [
  'win-championship',
  'reach-conference-finals',
  'win-total',
  'make-playoffs',
  'win-titles',
  'win-playoff-series',
  'reach-finals',
] as const;
export const hotSeatMandateKindSchema = z.enum(HOT_SEAT_MANDATE_KINDS);
export type HotSeatMandateKind = z.infer<typeof hotSeatMandateKindSchema>;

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

export const hotSeatStretchBadgeSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(48),
  detail: z.string().min(1).max(160),
  earnedSeasonKey: seasonKeySchema,
});
export type HotSeatStretchBadge = z.infer<typeof hotSeatStretchBadgeSchema>;

export const hotSeatHeaderSchema = z.object({
  clockYears: z.number().int().min(1).max(5),
  startedSeasonYear: z.number().int().min(1900).max(2100),
  tradeDeadlineSlot: z.number().int().min(50).max(55),
  ownerMandate: hotSeatMandateSchema,
  stretchBadge: hotSeatStretchBadgeSchema.nullable(),
  stretchBadges: z.array(hotSeatStretchBadgeSchema).max(20).default([]),
  scenarioId: z.string().min(1).max(64).optional(),
});
export type HotSeatHeader = z.infer<typeof hotSeatHeaderSchema>;

export const _ledgerEntryBase = {
  entryId: z.string().min(1).max(96),
  seasonKey: seasonKeySchema,
};
