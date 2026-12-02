import { z } from 'zod';
import { hoopLegacyCareerRoleSchema } from './hoop-legacy-league.ts';
import { playerIdSchema } from './ids.ts';

/**
 * V1.5 rookie opportunity facts. Draft investment shapes the initial role, the
 * team's evaluation runway, and how quickly a trial can expand; the saved
 * rotation audition records the short trial and its review evidence.
 */
export const hoopLegacyDraftTierSchema = z.enum([
  'lottery',
  'first-round',
  'second-round',
  'undrafted',
]);
export type HoopLegacyDraftTier = z.infer<typeof hoopLegacyDraftTierSchema>;

export const hoopLegacyContractSecuritySchema = z.enum([
  'guaranteed',
  'partial',
  'non-guaranteed',
  'two-way',
  'camp',
]);
export type HoopLegacyContractSecurity = z.infer<typeof hoopLegacyContractSecuritySchema>;

export const hoopLegacyRookieInvestmentSchema = z
  .object({
    tier: hoopLegacyDraftTierSchema,
    contractSecurity: hoopLegacyContractSecuritySchema,
    /** Controlled games the team keeps evaluating a rough start before judging the role. */
    evaluationRunwayGames: z.number().int().min(0).max(82),
    /** Share of development attention, higher for earlier picks. */
    developmentPriority: z.number().int().min(0).max(100),
  })
  .strict();
export type HoopLegacyRookieInvestment = z.infer<typeof hoopLegacyRookieInvestmentSchema>;

export const hoopLegacyDepthCompetitorSchema = z
  .object({
    playerId: playerIdSchema,
    displayName: z.string().min(1).max(96),
    overall: z.number().int().min(0).max(100),
    minutesPerGame: z.number().min(0).max(48),
    available: z.boolean(),
  })
  .strict();
export type HoopLegacyDepthCompetitor = z.infer<typeof hoopLegacyDepthCompetitorSchema>;

export const hoopLegacyOpeningKindSchema = z.enum([
  'open-job',
  'injury',
  'thin-depth',
  'versatile-cover',
  'crowded',
  'no-role',
]);
export type HoopLegacyOpeningKind = z.infer<typeof hoopLegacyOpeningKindSchema>;

export const hoopLegacyAuditionCriterionSchema = z.enum([
  'ball-security',
  'shot-creation',
  'spacing',
  'perimeter-defense',
  'rebounding',
  'rim-protection',
]);
export type HoopLegacyAuditionCriterion = z.infer<typeof hoopLegacyAuditionCriterionSchema>;

export const hoopLegacySlotGroupSchema = z.enum(['G', 'F', 'C']);
export type HoopLegacySlotGroup = z.infer<typeof hoopLegacySlotGroupSchema>;

export const hoopLegacyRookieOutlookSchema = z
  .object({
    investment: hoopLegacyRookieInvestmentSchema,
    /** Realistic minute range for the current depth chart and health. */
    projectedMinutesLow: z.number().min(0).max(48),
    projectedMinutesHigh: z.number().min(0).max(48),
    /** The slot group the staff is evaluating the rookie at. */
    positionGroup: hoopLegacySlotGroupSchema,
    playablePositionGroups: z.array(hoopLegacySlotGroupSchema).min(1).max(3),
    opening: hoopLegacyOpeningKindSchema,
    openingReason: z.string().min(1).max(200),
    /** The healthy or established players directly ahead at the position. */
    ahead: z.array(hoopLegacyDepthCompetitorSchema).max(8),
    /** Basketball actions the staff evaluates in the rotation trial. */
    evaluation: z.array(hoopLegacyAuditionCriterionSchema).min(1).max(2),
    /** What the athlete can do to earn more. */
    earnMore: z.string().min(1).max(200),
  })
  .strict()
  .superRefine((outlook, context) => {
    if (outlook.projectedMinutesLow > outlook.projectedMinutesHigh) {
      context.addIssue({
        code: 'custom',
        path: ['projectedMinutesLow'],
        message: 'a projected minute range must not be inverted',
      });
    }
    if (!outlook.playablePositionGroups.includes(outlook.positionGroup)) {
      context.addIssue({
        code: 'custom',
        path: ['positionGroup'],
        message: 'the evaluated group must be one the athlete can play',
      });
    }
  });
export type HoopLegacyRookieOutlook = z.infer<typeof hoopLegacyRookieOutlookSchema>;

export const hoopLegacyAuditionVerdictSchema = z.enum(['expand', 'extend', 'end']);
export type HoopLegacyAuditionVerdict = z.infer<typeof hoopLegacyAuditionVerdictSchema>;

export const hoopLegacyAuditionStatusSchema = z.enum(['active', 'completed']);
export type HoopLegacyAuditionStatus = z.infer<typeof hoopLegacyAuditionStatusSchema>;

export const hoopLegacyAuditionEventSchema = z
  .object({
    action: z.enum(['start', 'expand', 'extend', 'end']),
    atFixtureIndex: z
      .number()
      .int()
      .min(0)
      .max(82 * 15),
    atIso: z.iso.datetime(),
    gamesObserved: z.number().int().nonnegative().max(82),
    roleAfter: hoopLegacyCareerRoleSchema,
    reason: z.string().min(1).max(240),
  })
  .strict();
export type HoopLegacyAuditionEvent = z.infer<typeof hoopLegacyAuditionEventSchema>;

export const hoopLegacyAuditionOutcomeSchema = z
  .object({
    verdict: hoopLegacyAuditionVerdictSchema,
    gamesObserved: z.number().int().nonnegative().max(82),
    minutesPerGame: z.number().min(0).max(48),
    /** Role-relevant production per 36 minutes, from the controlled boxes. */
    athleteScore: z.number().min(0),
    bestCompetitorScore: z.number().min(0).nullable(),
    performanceRatio: z.number().min(0).nullable(),
    reason: z.string().min(1).max(240),
    roleAfter: hoopLegacyCareerRoleSchema,
  })
  .strict();
export type HoopLegacyAuditionOutcome = z.infer<typeof hoopLegacyAuditionOutcomeSchema>;

export const hoopLegacyRotationAuditionSchema = z
  .object({
    auditionId: z.string().min(1).max(96),
    seasonKey: z.string().min(1).max(16),
    status: hoopLegacyAuditionStatusSchema,
    opening: hoopLegacyOpeningKindSchema,
    openingReason: z.string().min(1).max(200),
    evaluation: z.array(hoopLegacyAuditionCriterionSchema).min(1).max(2),
    competitorPlayerIds: z.array(playerIdSchema).min(1).max(3),
    /** Role the athlete held before the trial and returns to when it ends. */
    baselineRole: hoopLegacyCareerRoleSchema,
    /** Workload and assignment the trial asks the rotation for. */
    trialRole: hoopLegacyCareerRoleSchema,
    startedAtFixtureIndex: z
      .number()
      .int()
      .min(0)
      .max(82 * 15),
    startedAtIso: z.iso.datetime(),
    /** Total controlled games observed before the next review. */
    reviewAfterGames: z.number().int().min(1).max(82),
    extensionsUsed: z.number().int().min(0).max(4),
    maxExtensions: z.number().int().min(0).max(4),
    /** Draft investment runway the review thresholds use. */
    evaluationRunwayGames: z.number().int().min(0).max(82),
    /** Committed fixture cursor that bounded the last completed review. */
    reviewedThroughFixtureIndex: z
      .number()
      .int()
      .min(0)
      .max(82 * 15)
      .nullable(),
    history: z.array(hoopLegacyAuditionEventSchema).min(1).max(8),
    outcome: hoopLegacyAuditionOutcomeSchema.nullable(),
  })
  .strict()
  .superRefine((audition, context) => {
    if (audition.extensionsUsed > audition.maxExtensions) {
      context.addIssue({
        code: 'custom',
        path: ['extensionsUsed'],
        message: 'an audition cannot use more extensions than it allows',
      });
    }
    if (audition.status === 'completed' && audition.outcome === null) {
      context.addIssue({
        code: 'custom',
        path: ['outcome'],
        message: 'a completed audition must record its review outcome',
      });
    }
    if (audition.status === 'active' && audition.outcome !== null) {
      context.addIssue({
        code: 'custom',
        path: ['outcome'],
        message: 'an active audition cannot keep a completed outcome',
      });
    }
    if (new Set(audition.competitorPlayerIds).size !== audition.competitorPlayerIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['competitorPlayerIds'],
        message: 'an audition cannot repeat a competitor',
      });
    }
  });
export type HoopLegacyRotationAudition = z.infer<typeof hoopLegacyRotationAuditionSchema>;
