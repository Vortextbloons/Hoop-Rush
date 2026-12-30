import { z } from 'zod';
import { playerIdSchema, seedSchema } from './ids.ts';
import { summaryRatingsSchema } from './player-season.ts';
import { positionUnionSchema } from './positions.ts';
import {
  REQUIRED_RATING_KEYS,
  simulationRatingsSchema,
  simulationTendenciesSchema,
} from './simulation.ts';
import { addIssue } from './validation-issue.ts';

export const PLAYER_PROGRESSION_VERSION = 'player-progression-v1';

export const PROGRESSION_TRAJECTORIES = [
  'Prodigy',
  'Steady',
  'Late Bloomer',
  'Boom-or-Bust',
  'Ageless Ironman',
] as const;
export const progressionTrajectorySchema = z.enum(PROGRESSION_TRAJECTORIES);
export type ProgressionTrajectory = z.infer<typeof progressionTrajectorySchema>;

export const progressionMentorshipSchema = z.enum(['none', 'standard', 'elite']);
export type ProgressionMentorship = z.infer<typeof progressionMentorshipSchema>;

export const progressionRoleSchema = z.enum(['star', 'starter', 'rotation', 'bench']);
export type ProgressionRole = z.infer<typeof progressionRoleSchema>;

export const progressionSkillFamilySchema = z.enum([
  'athleticism',
  'shooting',
  'iq',
  'defense',
  'rebounding',
]);
export type ProgressionSkillFamily = z.infer<typeof progressionSkillFamilySchema>;

export const PROGRESSION_TENDENCY_KEYS = [
  'usageRate',
  'passRate',
  'shotRate',
  'driveRate',
  'postUpRate',
  'rimFrequency',
  'shortMidFrequency',
  'longMidFrequency',
  'cornerThreeFrequency',
  'aboveBreakThreeFrequency',
  'threePointRate',
  'freeThrowRate',
  'turnoverRate',
  'isolationRate',
  'pickAndRollBallHandlerRate',
  'pickAndRollRollManRate',
  'spotUpRate',
  'transitionRate',
  'cutRate',
  'foulRate',
  'stealAttemptRate',
  'blockAttemptRate',
  'crashOffensiveGlassRate',
] as const satisfies readonly (keyof z.infer<typeof simulationTendenciesSchema>)[];
export const progressionTendencyKeySchema = z.enum(PROGRESSION_TENDENCY_KEYS);
export type ProgressionTendencyKey = z.infer<typeof progressionTendencyKeySchema>;

export const progressionRatingKeySchema = z.enum(REQUIRED_RATING_KEYS);
export type ProgressionRatingKey = z.infer<typeof progressionRatingKeySchema>;

export const progressionPlayerInputSchema = z
  .object({
    playerId: playerIdSchema,
    displayName: z.string().min(1).max(96),
    positions: positionUnionSchema,
    age: z.number().int().min(16).max(50),
    ratings: simulationRatingsSchema,
    tendencies: simulationTendenciesSchema,
    minutesPerGame: z.number().min(0).max(48),
    mentorship: progressionMentorshipSchema.optional(),
    trajectory: progressionTrajectorySchema.optional(),
    role: progressionRoleSchema.optional(),
    peakOverall: z.number().min(0).max(100).optional(),
    potentialOverall: z.number().min(0).max(100).optional(),
    baselineSummary: summaryRatingsSchema.optional(),
  })
  .strict();
export type ProgressionPlayerInput = z.infer<typeof progressionPlayerInputSchema>;

export const playerProgressionOptionsSchema = z
  .object({
    seed: seedSchema,
    years: z.number().int().min(1).max(30),
    minutesByYear: z.array(z.number().min(0).max(48)).min(1).max(30).optional(),
  })
  .strict();
export type PlayerProgressionOptions = z.infer<typeof playerProgressionOptionsSchema>;

export const progressionFamilyScoresSchema = z
  .object({
    athleticism: z.number().min(0).max(100),
    shooting: z.number().min(0).max(100),
    iq: z.number().min(0).max(100),
    defense: z.number().min(0).max(100),
    rebounding: z.number().min(0).max(100),
  })
  .strict();
export type ProgressionFamilyScores = z.infer<typeof progressionFamilyScoresSchema>;

export const progressionFamilyDeltasSchema = z
  .object({
    athleticism: z.number().min(-100).max(100),
    shooting: z.number().min(-100).max(100),
    iq: z.number().min(-100).max(100),
    defense: z.number().min(-100).max(100),
    rebounding: z.number().min(-100).max(100),
  })
  .strict();
export type ProgressionFamilyDeltas = z.infer<typeof progressionFamilyDeltasSchema>;

export const progressionTendencyShiftSchema = z
  .object({
    tendency: progressionTendencyKeySchema,
    delta: z.number().min(-100).max(100),
  })
  .strict();
export type ProgressionTendencyShift = z.infer<typeof progressionTendencyShiftSchema>;

export const progressionYearRowSchema = z
  .object({
    year: z.number().int().min(0).max(30),
    age: z.number().int().min(16).max(90),
    overall: z.number().int().min(0).max(100),
    offense: z.number().int().min(0).max(100),
    defense: z.number().int().min(0).max(100),
    minutesPerGame: z.number().min(0).max(48),
    mentorship: progressionMentorshipSchema,
    role: progressionRoleSchema,
    ratings: simulationRatingsSchema,
    tendencies: simulationTendenciesSchema,
    familyScores: progressionFamilyScoresSchema,
    familyDeltas: progressionFamilyDeltasSchema,
    overallDelta: z.number().min(-100).max(100),
    topTendencyShift: progressionTendencyShiftSchema.nullable(),
    retired: z.boolean(),
  })
  .strict();
export type ProgressionYearRow = z.infer<typeof progressionYearRowSchema>;

export const progressionRetirementSchema = z
  .object({
    year: z.number().int().min(1).max(30),
    age: z.number().int().min(16).max(90),
    overall: z.number().int().min(0).max(100),
    probability: z.number().min(0).max(1),
  })
  .strict();
export type ProgressionRetirement = z.infer<typeof progressionRetirementSchema>;

export const playerProgressionResultSchema = z
  .object({
    schemaVersion: z.literal(PLAYER_PROGRESSION_VERSION),
    playerId: playerIdSchema,
    displayName: z.string().min(1).max(96),
    positions: positionUnionSchema,
    startingAge: z.number().int().min(16).max(50),
    trajectory: progressionTrajectorySchema,
    peakOverall: z.number().min(0).max(100),
    potentialOverall: z.number().min(0).max(100),
    rows: z.array(progressionYearRowSchema).min(2),
    retirement: progressionRetirementSchema.nullable(),
    retirementYear: z.number().int().min(1).max(30).nullable(),
  })
  .strict()
  .superRefine((result, context) => {
    if (result.retirementYear !== (result.retirement?.year ?? null)) {
      addIssue(context, ['retirementYear'], 'retirementYear must match retirement.year');
    }
    const first = result.rows[0];
    if (first === undefined || first.year !== 0 || first.age !== result.startingAge) {
      addIssue(context, ['rows', 0], 'first progression row must be the year-zero baseline');
    }
    for (let index = 1; index < result.rows.length; index += 1) {
      const previous = result.rows[index - 1];
      const current = result.rows[index];
      if (
        previous !== undefined &&
        current !== undefined &&
        (current.year !== index || current.age !== previous.age + 1)
      ) {
        addIssue(
          context,
          ['rows', index],
          'progression rows must advance by one year and one year of age',
        );
      }
    }
    const last = result.rows[result.rows.length - 1];
    if (last !== undefined && result.retirement !== null && !last.retired) {
      addIssue(context, ['rows', result.rows.length - 1], 'final row must mark retirement');
    }
  });
export type PlayerProgressionResult = z.infer<typeof playerProgressionResultSchema>;

export const progressionSanitySummarySchema = z
  .object({
    ok: z.boolean(),
    playerCount: z.number().int().positive(),
    playerSeasons: z.number().int().nonnegative(),
    maxOverall: z.number().int().min(0).max(100),
    highOverallSeasons: z.number().int().nonnegative(),
    highOverallShare: z.number().min(0).max(1),
    playersReaching95: z.number().int().nonnegative(),
    averageOverallInitial: z.number().min(0).max(100),
    averageOverallFinal: z.number().min(0).max(100),
    averageOverallDrift: z.number().min(-100).max(100),
    rookieCount: z.number().int().nonnegative(),
    rookieBreakoutCount: z.number().int().nonnegative(),
    rookieBreakoutRate: z.number().min(0).max(1),
    rookieBreakoutThreshold: z.number().int().positive(),
    flags: z.array(z.string()),
  })
  .strict();
export type ProgressionSanitySummary = z.infer<typeof progressionSanitySummarySchema>;
