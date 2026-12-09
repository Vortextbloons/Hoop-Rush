import { z } from 'zod';
import {
  commandIdSchema,
  contentHashSchema,
  franchiseIdSchema,
  idSchema,
  playerIdSchema,
  seasonKeySchema,
  seedSchema,
} from './ids.ts';
import { eraSimulationProfileSchema } from './era-sim-profile.ts';
import { fullCourtPlayerGameStatsSchema } from './full-court-season.ts';
import { NBA_REGULAR_SEASON_GAMES_PER_TEAM } from './nba-league-format.ts';
import { modernRosterSchema, MODERN_ROSTER_VERSION } from './modern-roster.ts';
import { positionNormalizationVersionSchema, positionSchema } from './positions.ts';
import { portraitIdSchema } from './portraits.ts';
import { playerVersionIdSchema } from './season-identity.ts';
import {
  REQUIRED_RATING_KEYS,
  simulationPlayerSchema,
  simulationRatingsSchema,
  simulationTendenciesSchema,
  type SimulationTendencies,
} from './simulation.ts';
import {
  HOOP_LEGACY_CAREER_RULES_VERSION,
  HOOP_LEGACY_DRAFT_FACTS_SCHEMA_VERSION,
  HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
  HOOP_LEGACY_RULES_VERSION,
  HOOP_LEGACY_UNIVERSE_SCHEMA_VERSION,
} from './hoop-legacy-versions.ts';
import {
  HOOP_LEGACY_DRAFT_CLASS_SIZE,
  HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
} from './hoop-legacy-constants.ts';
import { hoopLegacyCareerRoleSchema, hoopLegacyLeagueSchema } from './hoop-legacy-league.ts';
import {
  hoopLegacyFixtureHealthSchema,
  hoopLegacyGameOutcomeSchema,
  hoopLegacyInjuryEventSchema,
} from './hoop-legacy-health.ts';
import {
  hoopLegacyCareerSetupSchema,
  hoopLegacyCareerSetupSelectionSchema,
  hoopLegacyDevelopmentCapsSchema,
  hoopLegacyOriginStoryProfileFactSchema,
  hoopLegacyRiseBackgroundSchema,
  hoopLegacyRiseProfileFactSchema,
  hoopLegacyRiseRatingKeySchema,
  hoopLegacyPreDraftChoicesSchema,
  hoopLegacyPreDraftReportSchema,
  hoopLegacyAgentPriorityFactSchema,
  hoopLegacyShowcaseResultSchema,
} from './hoop-legacy-career-entry.ts';
import {
  hoopLegacyAuditionVerdictSchema,
  hoopLegacyRookieInvestmentSchema,
  hoopLegacyRookieOutlookSchema,
  hoopLegacyRotationAuditionSchema,
} from './hoop-legacy-opportunity.ts';
import {
  hoopLegacyPositionAssignmentSchema,
  hoopLegacyPositionResponseSchema,
} from './hoop-legacy-position.ts';
import {
  hoopLegacyCapBreakerGrantSchema,
  hoopLegacyCapBreakerSpendCommandSchema,
  hoopLegacyEarnedCapBreakerActivitySchema,
  hoopLegacyEarnedCapBreakerCommandSchema,
} from './hoop-legacy-cap-breaker.ts';
import {
  HOOP_LEGACY_PLAYSTYLE_TENDENCY_KEYS,
  hoopLegacyPlaystyleCommandSchema,
  hoopLegacyPlaystyleTendenciesSchema,
  type HoopLegacyPlaystyleTendencies,
} from './hoop-legacy-playstyle.ts';

export {
  HOOP_LEGACY_DRAFT_CLASS_SIZE,
  HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
};

export const HOOP_LEGACY_ARCHETYPES = [
  'primaryCreator',
  'secondaryCreator',
  'floorSpacer',
  'rimRunner',
  'postAnchor',
  'glue',
] as const;
export const hoopLegacyArchetypeSchema = z.enum(HOOP_LEGACY_ARCHETYPES);
export type HoopLegacyArchetype = z.infer<typeof hoopLegacyArchetypeSchema>;

export const hoopLegacyProspectBuildSchema = z
  .object({
    displayName: z.string().min(1).max(96),
    age: z.number().int().min(1).max(99),
    positions: z.array(positionSchema).min(1).max(2),
    heightInches: z.number().int().min(59).max(96),
    weightLbs: z.number().int().min(120).max(400),
    ratings: simulationRatingsSchema,
    tendencies: simulationTendenciesSchema.partial().optional(),
    playerId: playerIdSchema.optional(),
    /**
     * Optional V1.5 Rise builder input. Omitted by the current web caller and
     * by fixture records, which keep the legacy builder behavior.
     */
    rise: z
      .object({
        background: hoopLegacyRiseBackgroundSchema,
        /**
         * Optional echo of the build's starting age. `age` on the build is
         * authoritative; when present this must match it, and the engine
         * reports a disagreement instead of silently preferring one.
         */
        age: z.number().int().min(1).max(99).optional(),
        standoutTool: hoopLegacyRiseRatingKeySchema.optional(),
        /**
         * One entry per allocation. Breakers may repeat the same attribute, so
         * only the count is capped; the engine rejects an allocation that cannot
         * add a full point.
         */
        capBreakers: z.array(hoopLegacyRiseRatingKeySchema).max(3).optional(),
      })
      .strict()
      .optional(),
    /**
     * Optional V1.5 Origin Stories starting-breaker allocation. Omitted by the
     * current web caller, which keeps the legacy story builder. Present means
     * the caller opted in: an empty allocation is eligible with three breakers
     * available on a standard story, and a custom story receives none.
     */
    originStory: z
      .object({
        /** One entry per allocation; repeats are legal and raise the same cap. */
        capBreakers: z.array(hoopLegacyRiseRatingKeySchema).max(3).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type HoopLegacyProspectBuild = z.infer<typeof hoopLegacyProspectBuildSchema>;

export const HOOP_LEGACY_SCOUT_TENDENCY_FIELDS = [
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
] as const satisfies readonly (keyof SimulationTendencies)[];
export const hoopLegacyScoutFieldSchema = z.enum([
  ...REQUIRED_RATING_KEYS,
  ...HOOP_LEGACY_SCOUT_TENDENCY_FIELDS,
]);
export type HoopLegacyScoutField = z.infer<typeof hoopLegacyScoutFieldSchema>;

export const hoopLegacyScoutEvidenceSchema = z
  .object({
    field: hoopLegacyScoutFieldSchema,
    value: z.number(),
  })
  .strict();
export type HoopLegacyScoutEvidence = z.infer<typeof hoopLegacyScoutEvidenceSchema>;

export const hoopLegacyScoutStrengthCodeSchema = z.enum([
  'elite-spacing',
  'plus-spacing',
  'interior-scoring',
  'playmaking',
  'perimeter-defense',
  'rim-protection',
  'glass-work',
  'athleticism',
  'free-throw-touch',
  'midrange-touch',
]);
export const hoopLegacyScoutWeaknessCodeSchema = z.enum([
  'no-three-point-range',
  'poor-free-throw',
  'turnover-risk',
  'foul-risk',
  'limited-playmaking',
  'weak-perimeter-defense',
  'weak-interior-defense',
  'poor-rebounding',
  'low-athleticism',
]);
export const hoopLegacyScoutConfidenceSchema = z.enum(['low', 'medium', 'high']);
export const hoopLegacyDraftRangeTierSchema = z.enum([
  'lottery',
  'first-round',
  'second-round',
  'undrafted',
]);

export const hoopLegacyPotentialEstimateSchema = z
  .object({
    low: z.number().int().min(0).max(100),
    high: z.number().int().min(0).max(100),
    confidence: hoopLegacyScoutConfidenceSchema,
    label: z.string().min(1).max(128),
  })
  .strict();
export const hoopLegacyDraftRangeEstimateSchema = z
  .object({
    lowPick: z.number().int().min(1),
    highPick: z.number().int().min(1),
    tier: hoopLegacyDraftRangeTierSchema,
    confidence: hoopLegacyScoutConfidenceSchema,
    couldGoUndrafted: z.boolean(),
    label: z.string().min(1).max(128),
  })
  .strict();
export const hoopLegacyScoutReportSchema = z
  .object({
    prospectId: playerIdSchema,
    displayName: z.string().min(1).max(96),
    age: z.number().int().min(0).max(99),
    positions: z.array(positionSchema).min(1).max(5),
    heightInches: z.number().int().min(59).max(96).nullable(),
    weightLbs: z.number().int().min(120).max(400).nullable(),
    archetype: hoopLegacyArchetypeSchema,
    overall: z.number().int().min(0).max(100),
    potential: hoopLegacyPotentialEstimateSchema,
    draftRange: hoopLegacyDraftRangeEstimateSchema,
    strengths: z.array(
      z
        .object({
          code: hoopLegacyScoutStrengthCodeSchema,
          evidence: z.array(hoopLegacyScoutEvidenceSchema).max(4),
        })
        .strict(),
    ),
    weaknesses: z.array(
      z
        .object({
          code: hoopLegacyScoutWeaknessCodeSchema,
          evidence: z.array(hoopLegacyScoutEvidenceSchema).max(4),
        })
        .strict(),
    ),
    estimateNote: z.string().min(1).max(512),
    /** Persisted V1.5 pre-draft facts, when the prospect chose a priority. */
    preDraft: z
      .object({
        agentPriority: hoopLegacyAgentPriorityFactSchema,
        showcase: hoopLegacyShowcaseResultSchema,
      })
      .strict()
      .optional(),
  })
  .strict();
export type HoopLegacyScoutReport = z.infer<typeof hoopLegacyScoutReportSchema>;

export const hoopLegacyProspectSchema = z
  .object({
    prospectId: playerIdSchema,
    player: simulationPlayerSchema,
    age: z.number().int().min(0).max(99),
    overall: z.number().int().min(0).max(100),
    truePotentialOverall: z.number().int().min(0).max(100),
    archetype: hoopLegacyArchetypeSchema,
    seed: seedSchema,
    /**
     * The builder's explicit primary position (the first build position). The
     * playable set stays in canonical order, so this field is the only durable
     * record of which playable position the athlete chose as primary. Optional
     * so prospects saved before it was recorded still parse; those saves use
     * the legacy fallback (the first canonical playable position) at read time.
     */
    primaryPosition: positionSchema.optional(),
    /** V1.5 per-attribute development caps; absent for legacy and generated prospects. */
    developmentCaps: hoopLegacyDevelopmentCapsSchema.optional(),
    /** Rise path, age, standout tool, and breakers, when the build recorded them. */
    riseProfile: hoopLegacyRiseProfileFactSchema.optional(),
    /** Origin Stories starting breakers, when the build opted into them. */
    originStoryProfile: hoopLegacyOriginStoryProfileFactSchema.optional(),
    /**
     * Permanent portrait assignment. Optional so universes saved before
     * portraits shipped still parse; readers fall back to
     * `assignedPortraitId`, which derives the same stable id.
     */
    portraitId: portraitIdSchema.optional(),
  })
  .strict()
  .superRefine((prospect, context) => {
    if (prospect.prospectId !== prospect.player.playerId) {
      context.addIssue({
        code: 'custom',
        path: ['prospectId'],
        message: 'a prospect id must match its player id',
      });
    }
    if (prospect.truePotentialOverall < prospect.overall) {
      context.addIssue({
        code: 'custom',
        path: ['truePotentialOverall'],
        message: 'a prospect ceiling cannot be below the current overall',
      });
    }
    if (
      prospect.primaryPosition !== undefined &&
      !prospect.player.positions.includes(prospect.primaryPosition)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['primaryPosition'],
        message: 'a prospect primary position must be one of its playable positions',
      });
    }
  });
export type HoopLegacyProspectFacts = z.infer<typeof hoopLegacyProspectSchema>;

export const hoopLegacyDraftOrderEntrySchema = z
  .object({
    pick: z.number().int().min(1),
    round: z.number().int().min(1),
    franchiseId: franchiseIdSchema,
  })
  .strict();
export const hoopLegacyDraftPickFactsSchema = z
  .object({
    pick: z.number().int().min(1),
    round: z.number().int().min(1),
    franchiseId: franchiseIdSchema,
    prospectId: playerIdSchema,
    readiness: z.number().int().min(0).max(100),
    upside: z.number().int().min(0).max(100),
    teamFit: z.number().int().min(0).max(100),
    score: z.number().int().min(0).max(100),
    preDraftAdjustment: z.number().int().min(-2).max(2).optional(),
  })
  .strict();
export type HoopLegacyDraftPickFacts = z.infer<typeof hoopLegacyDraftPickFactsSchema>;

export const hoopLegacyUndraftedContractKindSchema = z.enum(['two-way', 'training-camp']);
export type HoopLegacyUndraftedContractKind = z.infer<typeof hoopLegacyUndraftedContractKindSchema>;

export const hoopLegacyUndraftedOfferSchema = z
  .object({
    franchiseId: franchiseIdSchema,
    prospectId: playerIdSchema,
    contractKind: hoopLegacyUndraftedContractKindSchema,
    teamFit: z.number().int().min(0).max(100),
  })
  .strict();
export type HoopLegacyUndraftedOffer = z.infer<typeof hoopLegacyUndraftedOfferSchema>;

export const hoopLegacyDraftOutcomeSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('drafted'),
      pick: z.number().int().min(1),
      round: z.number().int().min(1),
      franchiseId: franchiseIdSchema,
    })
    .strict(),
  z.object({ kind: z.literal('undrafted') }).strict(),
]);
export type HoopLegacyDraftOutcome = z.infer<typeof hoopLegacyDraftOutcomeSchema>;

export const hoopLegacyDraftFactsSchema = z
  .object({
    factsVersion: z.literal(HOOP_LEGACY_DRAFT_FACTS_SCHEMA_VERSION),
    rulesVersion: z.string().min(1).max(64),
    creationRulesVersion: z.string().min(1).max(64),
    draftId: idSchema,
    seed: seedSchema,
    classSize: z.number().int().min(1),
    order: z.array(hoopLegacyDraftOrderEntrySchema).min(1),
    picks: z.array(hoopLegacyDraftPickFactsSchema),
    prospects: z.array(hoopLegacyProspectSchema).min(1),
    userProspectId: playerIdSchema,
    userOutcome: hoopLegacyDraftOutcomeSchema,
    undraftedOffers: z.array(hoopLegacyUndraftedOfferSchema).max(5),
    scouting: hoopLegacyScoutReportSchema,
    /** Additive so draft facts saved before the setup flow continue to parse. */
    setup: hoopLegacyCareerSetupSchema.optional(),
    /** Exact seeded combine/workout/interview result used for this draft. */
    preDraftReport: hoopLegacyPreDraftReportSchema.optional(),
    signedFranchiseId: franchiseIdSchema.nullable(),
    signedContractKind: hoopLegacyUndraftedContractKindSchema.nullable(),
    signedAtIso: z.iso.datetime().nullable(),
  })
  .strict()
  .superRefine((draft, context) => {
    if (draft.classSize !== draft.prospects.length) {
      context.addIssue({
        code: 'custom',
        path: ['classSize'],
        message: 'draft class size must match the stored prospect list',
      });
    }
    const prospectIds = new Set<string>();
    for (const prospect of draft.prospects) {
      if (prospectIds.has(prospect.prospectId)) {
        context.addIssue({
          code: 'custom',
          path: ['prospects'],
          message: `draft class repeats prospect ${prospect.prospectId}`,
        });
      }
      prospectIds.add(prospect.prospectId);
    }
    if (!prospectIds.has(draft.userProspectId)) {
      context.addIssue({
        code: 'custom',
        path: ['userProspectId'],
        message: 'the controlled prospect must belong to the stored draft class',
      });
    }
    const orderPicks = new Set<number>();
    for (const entry of draft.order) {
      if (orderPicks.has(entry.pick)) {
        context.addIssue({
          code: 'custom',
          path: ['order'],
          message: `draft order repeats pick ${String(entry.pick)}`,
        });
      }
      orderPicks.add(entry.pick);
    }
    for (const pick of draft.picks) {
      if (!orderPicks.has(pick.pick)) {
        context.addIssue({
          code: 'custom',
          path: ['picks'],
          message: `pick ${String(pick.pick)} is not in the stored draft order`,
        });
      }
      if (!prospectIds.has(pick.prospectId)) {
        context.addIssue({
          code: 'custom',
          path: ['picks'],
          message: `pick ${String(pick.pick)} names an unknown prospect`,
        });
      }
    }
    if (draft.scouting.prospectId !== draft.userProspectId) {
      context.addIssue({
        code: 'custom',
        path: ['scouting', 'prospectId'],
        message: 'scouting must describe the controlled prospect',
      });
    }
    if (draft.preDraftReport !== undefined) {
      const controlled = draft.prospects.find(
        (prospect) => prospect.prospectId === draft.userProspectId,
      );
      if (draft.preDraftReport.assessmentSeed !== draft.seed) {
        context.addIssue({
          code: 'custom',
          path: ['preDraftReport', 'assessmentSeed'],
          message: 'the assessment must use the draft seed',
        });
      }
      if (
        draft.preDraftReport.prospectId !== draft.userProspectId ||
        draft.preDraftReport.prospectSeed !== controlled?.seed
      ) {
        context.addIssue({
          code: 'custom',
          path: ['preDraftReport'],
          message: 'the assessment must belong to the controlled prospect',
        });
      }
      const orderFranchises = new Set(draft.order.map((entry) => entry.franchiseId));
      const readFranchises = new Set(
        draft.preDraftReport.teamReads.map((read) => read.franchiseId),
      );
      if (
        orderFranchises.size !== readFranchises.size ||
        [...orderFranchises].some((franchiseId) => !readFranchises.has(franchiseId))
      ) {
        context.addIssue({
          code: 'custom',
          path: ['preDraftReport', 'teamReads'],
          message: 'assessment team reads must match the draft franchises',
        });
      }
      const userPick = draft.picks.find((pick) => pick.prospectId === draft.userProspectId);
      if (userPick !== undefined) {
        const expectedAdjustment =
          draft.preDraftReport.teamReads.find((read) => read.franchiseId === userPick.franchiseId)
            ?.draftAdjustment ?? 0;
        if (userPick.preDraftAdjustment !== expectedAdjustment) {
          context.addIssue({
            code: 'custom',
            path: ['picks'],
            message: 'the controlled prospect pick must store its assessment adjustment',
          });
        }
      }
      if (
        draft.picks.some(
          (pick) =>
            pick.prospectId !== draft.userProspectId && pick.preDraftAdjustment !== undefined,
        )
      ) {
        context.addIssue({
          code: 'custom',
          path: ['picks'],
          message: 'the user assessment cannot adjust other prospects',
        });
      }
    } else if (draft.picks.some((pick) => pick.preDraftAdjustment !== undefined)) {
      context.addIssue({
        code: 'custom',
        path: ['picks'],
        message: 'a draft pick adjustment requires its stored assessment report',
      });
    }
    if ((draft.signedFranchiseId === null) !== (draft.signedAtIso === null)) {
      context.addIssue({
        code: 'custom',
        path: ['signedAtIso'],
        message: 'a signed draft must record both its franchise and signing time',
      });
    }
    if (draft.signedFranchiseId === null && draft.signedContractKind !== null) {
      context.addIssue({
        code: 'custom',
        path: ['signedContractKind'],
        message: 'a contract kind requires a signed franchise',
      });
    }
    if (draft.userOutcome.kind === 'drafted') {
      if (draft.undraftedOffers.length > 0) {
        context.addIssue({
          code: 'custom',
          path: ['undraftedOffers'],
          message: 'a drafted prospect cannot carry undrafted offers',
        });
      }
      const userPick = draft.picks.find((pick) => pick.prospectId === draft.userProspectId);
      if (
        userPick === undefined ||
        userPick.pick !== draft.userOutcome.pick ||
        userPick.round !== draft.userOutcome.round ||
        userPick.franchiseId !== draft.userOutcome.franchiseId
      ) {
        context.addIssue({
          code: 'custom',
          path: ['userOutcome'],
          message: 'the drafted outcome must match the recorded user pick',
        });
      }
    } else if (draft.picks.some((pick) => pick.prospectId === draft.userProspectId)) {
      context.addIssue({
        code: 'custom',
        path: ['userOutcome'],
        message: 'an undrafted prospect cannot also have a recorded pick',
      });
    }
  });
export type HoopLegacyDraftFacts = z.infer<typeof hoopLegacyDraftFactsSchema>;

/** One deterministic veteran free-agent offer the controlled athlete may accept. */
export const hoopLegacyFreeAgentOfferSchema = z
  .object({
    offerId: idSchema,
    franchiseId: franchiseIdSchema,
    yearsRemaining: z.number().int().min(1).max(10),
    annualSalary: z.number().int().nonnegative(),
    role: hoopLegacyCareerRoleSchema,
    /** Occasional explicit contract perk; accepting the offer grants one breaker. */
    perk: z.literal('cap-breaker').optional(),
  })
  .strict();
export type HoopLegacyFreeAgentOffer = z.infer<typeof hoopLegacyFreeAgentOfferSchema>;

export const hoopLegacyCareerPlacementSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('drafted'),
      pick: z.number().int().min(1),
      round: z.number().int().min(1),
      franchiseId: franchiseIdSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('signed'),
      franchiseId: franchiseIdSchema,
      contractKind: hoopLegacyUndraftedContractKindSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('free-agent'),
      franchiseId: franchiseIdSchema,
    })
    .strict(),
]);
export type HoopLegacyCareerPlacement = z.infer<typeof hoopLegacyCareerPlacementSchema>;

export const hoopLegacyCareerStatusSchema = z.enum([
  'awaiting-signing',
  'active',
  'free-agent',
  'retired',
]);
export type HoopLegacyCareerStatus = z.infer<typeof hoopLegacyCareerStatusSchema>;

/**
 * One saved unsigned-recovery tryout. The attempt is the evidence record: the
 * specialist skill worked on, the target team's honest fit, the score against
 * that team's bar, and whether the club declined or made a real offer.
 */
export const hoopLegacyUnsignedRecoveryAttemptSchema = z
  .object({
    attemptId: idSchema,
    commandId: commandIdSchema,
    seasonKey: seasonKeySchema,
    franchiseId: franchiseIdSchema,
    focusRating: hoopLegacyRiseRatingKeySchema,
    outcome: z.enum(['offer', 'declined']),
    fit: z.number().int().min(0).max(100),
    evidenceScore: z.number().int().min(0).max(100),
    bar: z.number().int().min(0).max(100),
    ratingBefore: z.number().int().min(0).max(100),
    ratingAfter: z.number().int().min(0).max(100),
    cap: z.number().int().min(0).max(100),
    overallBefore: z.number().int().min(0).max(100),
    overallAfter: z.number().int().min(0).max(100),
    offerId: idSchema.nullable(),
    reason: z.string().min(1).max(240),
    committedAtIso: z.iso.datetime(),
  })
  .strict()
  .superRefine((attempt, context) => {
    if (attempt.ratingAfter < attempt.ratingBefore || attempt.ratingAfter > attempt.cap) {
      context.addIssue({
        code: 'custom',
        path: ['ratingAfter'],
        message: 'tryout work can only raise the focus skill toward its cap',
      });
    }
    if (attempt.outcome === 'offer' && attempt.offerId === null) {
      context.addIssue({
        code: 'custom',
        path: ['offerId'],
        message: 'an accepted tryout must keep the offer it earned',
      });
    }
    if (attempt.outcome === 'declined' && attempt.offerId !== null) {
      context.addIssue({
        code: 'custom',
        path: ['offerId'],
        message: 'a declined tryout cannot keep an offer',
      });
    }
    if (attempt.evidenceScore >= attempt.bar !== (attempt.outcome === 'offer')) {
      context.addIssue({
        code: 'custom',
        path: ['evidenceScore'],
        message: 'the outcome must follow the evidence score against the team bar',
      });
    }
  });
export type HoopLegacyUnsignedRecoveryAttempt = z.infer<
  typeof hoopLegacyUnsignedRecoveryAttemptSchema
>;

export const hoopLegacyCareerRetirementSchema = z
  .object({
    seasonKey: seasonKeySchema,
    reason: z.enum(['natural', 'voluntary']),
    age: z.number().int().min(0).max(99),
    overall: z.number().int().min(0).max(100),
    franchiseId: franchiseIdSchema.nullable(),
    retiredAtIso: z.iso.datetime(),
  })
  .strict();
export type HoopLegacyCareerRetirement = z.infer<typeof hoopLegacyCareerRetirementSchema>;

export const hoopLegacyCareerSchema = z
  .object({
    careerId: idSchema,
    controlledPlayerId: playerIdSchema,
    controlledPersonId: idSchema,
    controlledPlayerVersionId: playerVersionIdSchema,
    draftId: idSchema,
    status: hoopLegacyCareerStatusSchema,
    placement: hoopLegacyCareerPlacementSchema.nullable(),
    role: hoopLegacyCareerRoleSchema.nullable(),
    /**
     * V1.5 draft investment. Optional so careers saved before draft position
     * shaped the initial role still parse; readers derive it from the placement.
     */
    investment: hoopLegacyRookieInvestmentSchema.optional(),
    /** Draft-night role outlook, refreshed from the live depth chart on read. */
    outlook: hoopLegacyRookieOutlookSchema.optional(),
    /** The durable short rotation trial; absent when no trial was ever started. */
    rotationAudition: hoopLegacyRotationAuditionSchema.nullable().optional(),
    /**
     * The builder's explicit primary position for the controlled athlete,
     * copied from the created prospect at career entry. Optional so careers
     * saved before it was recorded still parse; readers validate it against
     * the playable set and otherwise use the legacy fallback (the first
     * canonical playable position), which is also the only sensible read for
     * a one-position athlete.
     */
    primaryPosition: positionSchema.optional(),
    /**
     * V1.5 temporary position assignment. Optional so V1.5 saves written before
     * assignments still parse; the resolved response owns its short window.
     */
    positionAssignment: hoopLegacyPositionAssignmentSchema.nullable().optional(),
    pendingOffers: z.array(hoopLegacyUndraftedOfferSchema).max(5),
    /** Deterministic veteran offers while the controlled athlete is unsigned. */
    freeAgentOffers: z.array(hoopLegacyFreeAgentOfferSchema).max(5).optional(),
    /**
     * Saved unsigned-recovery tryouts. Optional so careers saved before the
     * recovery path still parse; each attempt is committed once with its command.
     */
    unsignedRecoveryAttempts: z.array(hoopLegacyUnsignedRecoveryAttemptSchema).max(24).optional(),
    /**
     * Durable career cap-breaker entitlements. A standard builder starts with
     * creation allocations; earned and contract breakers are persisted here and
     * spent exactly once. Optional so saves written before V1.5 career breakers
     * still parse.
     */
    capBreakerGrants: z.array(hoopLegacyCapBreakerGrantSchema).max(16).optional(),
    /** Present only after natural or voluntary retirement. */
    retirement: hoopLegacyCareerRetirementSchema.nullable().optional(),
    rulesVersion: z.literal(HOOP_LEGACY_CAREER_RULES_VERSION),
    startedAtIso: z.iso.datetime(),
  })
  .strict()
  .superRefine((career, context) => {
    if (career.status === 'awaiting-signing') {
      if (career.placement !== null || career.role !== null) {
        context.addIssue({
          code: 'custom',
          path: ['placement'],
          message: 'an unsigned career cannot have a placement or role',
        });
      }
      if (career.pendingOffers.length === 0) {
        context.addIssue({
          code: 'custom',
          path: ['pendingOffers'],
          message: 'an unsigned career must keep at least one required signing choice',
        });
      }
    } else if (career.status === 'active') {
      if (career.placement === null || career.role === null) {
        context.addIssue({
          code: 'custom',
          path: ['placement'],
          message: 'an active career needs a placement and role',
        });
      }
      if (career.pendingOffers.length > 0) {
        context.addIssue({
          code: 'custom',
          path: ['pendingOffers'],
          message: 'an active career must clear its signing choices',
        });
      }
      if ((career.freeAgentOffers ?? []).length > 0) {
        context.addIssue({
          code: 'custom',
          path: ['freeAgentOffers'],
          message: 'an active career must clear its free-agent offers',
        });
      }
    } else {
      if (career.placement !== null || career.role !== null) {
        context.addIssue({
          code: 'custom',
          path: ['placement'],
          message: 'a non-roster career cannot keep a placement or role',
        });
      }
      if (career.pendingOffers.length > 0) {
        context.addIssue({
          code: 'custom',
          path: ['pendingOffers'],
          message: 'a non-roster career must clear its signing choices',
        });
      }
      if (career.status !== 'free-agent' && (career.freeAgentOffers ?? []).length > 0) {
        context.addIssue({
          code: 'custom',
          path: ['freeAgentOffers'],
          message: 'only a free-agent career can keep veteran offers',
        });
      }
    }
    if (career.status === 'awaiting-signing' && (career.freeAgentOffers ?? []).length > 0) {
      context.addIssue({
        code: 'custom',
        path: ['freeAgentOffers'],
        message: 'an unsigned prospect keeps draft offers, not veteran offers',
      });
    }
    const offerFranchises = new Set<string>();
    for (const offer of career.freeAgentOffers ?? []) {
      if (offerFranchises.has(offer.franchiseId)) {
        context.addIssue({
          code: 'custom',
          path: ['freeAgentOffers'],
          message: `free-agent offers repeat ${offer.franchiseId}`,
        });
      }
      offerFranchises.add(offer.franchiseId);
    }
    const attemptKeys = new Set<string>();
    for (const attempt of career.unsignedRecoveryAttempts ?? []) {
      if (attemptKeys.has(attempt.attemptId) || attemptKeys.has(attempt.commandId)) {
        context.addIssue({
          code: 'custom',
          path: ['unsignedRecoveryAttempts'],
          message: 'a recovery tryout cannot be stored twice',
        });
      }
      attemptKeys.add(attempt.attemptId);
      attemptKeys.add(attempt.commandId);
    }
    const grantIds = new Set<string>();
    let earnedGrants = 0;
    for (const grant of career.capBreakerGrants ?? []) {
      if (grantIds.has(grant.grantId)) {
        context.addIssue({
          code: 'custom',
          path: ['capBreakerGrants'],
          message: `cap-breaker grants repeat ${grant.grantId}`,
        });
      }
      grantIds.add(grant.grantId);
      if (grant.source.kind === 'earned') earnedGrants += 1;
    }
    if (earnedGrants > 1) {
      context.addIssue({
        code: 'custom',
        path: ['capBreakerGrants'],
        message: 'a standard career can earn at most one cap breaker',
      });
    }
    if ((career.status === 'retired') !== (career.retirement != null)) {
      context.addIssue({
        code: 'custom',
        path: ['retirement'],
        message: 'only a retired career stores its retirement outcome',
      });
    }
    for (const offer of career.pendingOffers) {
      if (offer.prospectId !== career.controlledPlayerId) {
        context.addIssue({
          code: 'custom',
          path: ['pendingOffers'],
          message: 'signing offers must belong to the controlled prospect',
        });
      }
    }
  });
export type HoopLegacyCareer = z.infer<typeof hoopLegacyCareerSchema>;

export const hoopLegacyUniverseSourceSchema = z
  .object({
    provider: z.enum(['nba_api', 'stints-derived']),
    seasonKey: seasonKeySchema,
    snapshotAt: z.iso.datetime(),
    rawRosterHash: contentHashSchema,
    rosterVersion: z.literal(MODERN_ROSTER_VERSION),
    dataVersion: z.string().min(1).max(64),
    ratingsVersion: z.string().min(1).max(64),
    positionNormalizationVersion: positionNormalizationVersionSchema,
  })
  .strict();
export type HoopLegacyUniverseSource = z.infer<typeof hoopLegacyUniverseSourceSchema>;

export const hoopLegacyScheduledFixtureSchema = z
  .object({
    fixtureId: idSchema,
    scheduleOrder: z
      .number()
      .int()
      .min(0)
      .max(HOOP_LEGACY_SEASON_FIXTURE_COUNT - 1),
    homeFranchiseId: franchiseIdSchema,
    awayFranchiseId: franchiseIdSchema,
  })
  .strict()
  .refine((fixture) => fixture.homeFranchiseId !== fixture.awayFranchiseId, {
    message: 'a fixture must have two distinct franchises',
  });
export type HoopLegacyScheduledFixture = z.infer<typeof hoopLegacyScheduledFixtureSchema>;

export const hoopLegacyUniverseSchema = z
  .object({
    schemaVersion: z.literal(HOOP_LEGACY_UNIVERSE_SCHEMA_VERSION),
    universeId: idSchema,
    universeKind: z.enum(['standard', 'custom']),
    seasonKey: seasonKeySchema,
    /** One-based count of the active season; omitted means the first season. */
    seasonNumber: z.number().int().min(1).optional(),
    source: hoopLegacyUniverseSourceSchema,
    rulesVersion: z.literal(HOOP_LEGACY_RULES_VERSION),
    seed: seedSchema,
    revision: z.number().int().nonnegative(),
    nextFixtureIndex: z.number().int().min(0).max(HOOP_LEGACY_SEASON_FIXTURE_COUNT),
    pinnedRoster: modernRosterSchema,
    pinnedProfile: eraSimulationProfileSchema,
    /**
     * Live V1 roster overlay. The pinned roster is the immutable source
     * snapshot; drafted and signed rookies are additions on top of it.
     */
    league: hoopLegacyLeagueSchema.optional(),
    career: hoopLegacyCareerSchema.nullable().optional(),
    fixtures: z.array(hoopLegacyScheduledFixtureSchema).length(HOOP_LEGACY_SEASON_FIXTURE_COUNT),
    createdAtIso: z.iso.datetime(),
  })
  .strict()
  .superRefine((universe, context) => {
    if (universe.revision < universe.nextFixtureIndex) {
      context.addIssue({
        code: 'custom',
        path: ['revision'],
        message: 'universe revision cannot be behind the committed fixture cursor',
      });
    }
    const source = universe.source;
    const roster = universe.pinnedRoster;
    if (
      universe.seasonKey === roster.source.seasonKey &&
      !universe.pinnedProfile.seasons.includes(universe.seasonKey)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['pinnedProfile', 'seasons'],
        message: 'the pinned simulation profile must cover the universe season',
      });
    }
    for (const [field, value] of Object.entries({
      provider: roster.source.provider,
      seasonKey: roster.source.seasonKey,
      snapshotAt: roster.source.snapshotAt,
      rawRosterHash: roster.source.rawRosterHash,
      rosterVersion: roster.rosterVersion,
      dataVersion: roster.dataVersion,
      ratingsVersion: roster.ratingsVersion,
      positionNormalizationVersion: roster.positionNormalizationVersion,
    })) {
      if (source[field as keyof HoopLegacyUniverseSource] !== value) {
        context.addIssue({
          code: 'custom',
          path: ['source', field],
          message: 'source metadata must match the pinned roster',
        });
      }
    }

    const franchiseIds = new Set(roster.franchises.map((franchise) => franchise.franchiseId));
    for (const [franchiseIndex, franchise] of roster.franchises.entries()) {
      if (franchise.players.length > HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM) {
        context.addIssue({
          code: 'custom',
          path: ['pinnedRoster', 'franchises', franchiseIndex, 'players'],
          message: `a pinned roster cannot exceed ${String(HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM)} players per franchise`,
        });
      }
    }

    const livePlayerIds = new Set<string>();
    const rosterCountByFranchise = new Map<string, number>();
    for (const franchise of roster.franchises) {
      rosterCountByFranchise.set(franchise.franchiseId, franchise.players.length);
      for (const player of franchise.players) {
        if (livePlayerIds.has(player.playerId)) {
          context.addIssue({
            code: 'custom',
            path: ['pinnedRoster'],
            message: `pinned roster repeats player ${player.playerId}`,
          });
        }
        livePlayerIds.add(player.playerId);
      }
    }
    const league = universe.league ?? null;
    const additions = league?.version === 1 ? league.additions : [];
    const canonicalTeams = league?.version === 2 ? league.teams : null;
    const canonicalPlayerTeam = new Map<
      string,
      {
        readonly franchiseId: string;
        readonly personId: string;
        readonly playerVersionId: string | undefined;
      }
    >();
    if (canonicalTeams !== null) {
      for (const [teamIndex, team] of canonicalTeams.entries()) {
        if (!franchiseIds.has(team.franchiseId)) {
          context.addIssue({
            code: 'custom',
            path: ['league', 'teams', teamIndex, 'franchiseId'],
            message: `canonical roster references unknown franchise ${team.franchiseId}`,
          });
        }
        if (team.roster.length > HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM) {
          context.addIssue({
            code: 'custom',
            path: ['league', 'teams', teamIndex, 'roster'],
            message: `${team.franchiseId} cannot exceed ${String(HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM)} live roster players`,
          });
        }
        for (const player of team.roster) {
          const existing = canonicalPlayerTeam.get(player.player.playerId);
          if (existing !== undefined) {
            context.addIssue({
              code: 'custom',
              path: ['league', 'teams', teamIndex, 'roster'],
              message: `canonical roster repeats player ${player.player.playerId}`,
            });
            continue;
          }
          canonicalPlayerTeam.set(player.player.playerId, {
            franchiseId: team.franchiseId,
            personId: player.personId,
            playerVersionId: player.player.playerVersionId,
          });
        }
      }
      for (const player of league?.version === 2 ? league.freeAgents : []) {
        if (canonicalPlayerTeam.has(player.player.playerId)) {
          context.addIssue({
            code: 'custom',
            path: ['league', 'freeAgents'],
            message: `free agency repeats rostered player ${player.player.playerId}`,
          });
        }
      }
    } else {
      for (const [additionIndex, addition] of additions.entries()) {
        if (!franchiseIds.has(addition.franchiseId)) {
          context.addIssue({
            code: 'custom',
            path: ['league', 'additions', additionIndex, 'franchiseId'],
            message: `league addition references unknown franchise ${addition.franchiseId}`,
          });
        }
        if (livePlayerIds.has(addition.player.playerId)) {
          context.addIssue({
            code: 'custom',
            path: ['league', 'additions', additionIndex, 'player', 'playerId'],
            message: `league repeats player ${addition.player.playerId}`,
          });
        }
        livePlayerIds.add(addition.player.playerId);
        const count = (rosterCountByFranchise.get(addition.franchiseId) ?? 0) + 1;
        rosterCountByFranchise.set(addition.franchiseId, count);
        if (count > HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM) {
          context.addIssue({
            code: 'custom',
            path: ['league', 'additions', additionIndex],
            message: `${addition.franchiseId} cannot exceed ${String(HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM)} live roster players`,
          });
        }
      }
    }

    const career = universe.career ?? null;
    if (career !== null) {
      if (league === null) {
        context.addIssue({
          code: 'custom',
          path: ['league'],
          message: 'a career requires the live league roster overlay',
        });
      }
      const placement = career.placement;
      if (placement !== null && !franchiseIds.has(placement.franchiseId)) {
        context.addIssue({
          code: 'custom',
          path: ['career', 'placement', 'franchiseId'],
          message: `career placement references unknown franchise ${placement.franchiseId}`,
        });
      }
      if (career.retirement != null && career.retirement.franchiseId !== null) {
        if (!franchiseIds.has(career.retirement.franchiseId)) {
          context.addIssue({
            code: 'custom',
            path: ['career', 'retirement', 'franchiseId'],
            message: 'career retirement references an unknown franchise',
          });
        }
      }
      const canonical = canonicalPlayerTeam.get(career.controlledPlayerId);
      const addition = additions.find(
        (candidate) => candidate.player.playerId === career.controlledPlayerId,
      );
      const liveTeamId = canonical?.franchiseId ?? addition?.franchiseId ?? null;
      const livePersonId = canonical?.personId ?? addition?.personId ?? null;
      const liveVersionId = canonical?.playerVersionId ?? addition?.player.playerVersionId ?? null;
      if (career.status === 'active') {
        if (liveTeamId === null) {
          context.addIssue({
            code: 'custom',
            path: ['career', 'controlledPlayerId'],
            message: 'an active career requires the controlled player on a live roster',
          });
        } else {
          if (placement !== null && liveTeamId !== placement.franchiseId) {
            context.addIssue({
              code: 'custom',
              path: ['league'],
              message: 'the controlled player is assigned to a different franchise',
            });
          }
          if (
            livePersonId !== career.controlledPersonId ||
            liveVersionId !== career.controlledPlayerVersionId
          ) {
            context.addIssue({
              code: 'custom',
              path: ['career'],
              message: 'career person and version ids must match the live roster assignment',
            });
          }
        }
      } else if (liveTeamId !== null) {
        context.addIssue({
          code: 'custom',
          path: ['league'],
          message: 'an inactive career cannot hold a live roster assignment',
        });
      }
      if (career.status === 'free-agent') {
        const freeAgent =
          league?.version === 2
            ? league.freeAgents.find(
                (candidate) => candidate.player.playerId === career.controlledPlayerId,
              )
            : undefined;
        if (freeAgent === undefined) {
          context.addIssue({
            code: 'custom',
            path: ['league', 'freeAgents'],
            message: 'a free-agent career must keep the controlled player in free agency',
          });
        }
        for (const [index, offer] of (career.freeAgentOffers ?? []).entries()) {
          if (!franchiseIds.has(offer.franchiseId)) {
            context.addIssue({
              code: 'custom',
              path: ['career', 'freeAgentOffers', index, 'franchiseId'],
              message: `free-agent offer references unknown franchise ${offer.franchiseId}`,
            });
          }
        }
      }
    }

    const fixtureIds = new Set<string>();
    const appearances = new Map([...franchiseIds].map((franchiseId) => [franchiseId, 0]));
    for (const [index, fixture] of universe.fixtures.entries()) {
      if (fixtureIds.has(fixture.fixtureId)) {
        context.addIssue({
          code: 'custom',
          path: ['fixtures', index, 'fixtureId'],
          message: `duplicate fixture ${fixture.fixtureId}`,
        });
      }
      fixtureIds.add(fixture.fixtureId);
      if (fixture.scheduleOrder !== index) {
        context.addIssue({
          code: 'custom',
          path: ['fixtures', index, 'scheduleOrder'],
          message: 'fixture schedule order must be contiguous and match array order',
        });
      }
      for (const franchiseId of [fixture.homeFranchiseId, fixture.awayFranchiseId]) {
        if (!franchiseIds.has(franchiseId)) {
          context.addIssue({
            code: 'custom',
            path: ['fixtures', index],
            message: `fixture references unknown franchise ${franchiseId}`,
          });
        }
        appearances.set(franchiseId, (appearances.get(franchiseId) ?? 0) + 1);
      }
    }
    for (const [franchiseId, count] of appearances) {
      if (count !== NBA_REGULAR_SEASON_GAMES_PER_TEAM) {
        context.addIssue({
          code: 'custom',
          path: ['fixtures'],
          message: `${franchiseId} must have ${String(NBA_REGULAR_SEASON_GAMES_PER_TEAM)} scheduled games`,
        });
      }
    }
  });
export type HoopLegacyUniverse = z.infer<typeof hoopLegacyUniverseSchema>;

const hoopLegacyTeamGameStatsSchema = z
  .object({
    franchiseId: franchiseIdSchema,
    points: z.number().int().nonnegative(),
    possessions: z.number().int().nonnegative(),
    periods: z.array(z.number().int().nonnegative()).min(4).max(12),
  })
  .strict();

const hoopLegacyGamePlayerStatsSideSchema = z
  .array(fullCourtPlayerGameStatsSchema)
  .max(HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM)
  .superRefine((players, context) => {
    const ids = new Set<string>();
    for (const [index, player] of players.entries()) {
      if (ids.has(player.playerId)) {
        context.addIssue({
          code: 'custom',
          path: [index, 'playerId'],
          message: `player ${player.playerId} appears more than once on one side`,
        });
      }
      ids.add(player.playerId);
    }
  });

export const hoopLegacyGameFactsSchema = z
  .object({
    factsVersion: z.literal(HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION),
    fixtureId: idSchema,
    scheduleOrder: z
      .number()
      .int()
      .min(0)
      .max(HOOP_LEGACY_SEASON_FIXTURE_COUNT - 1),
    seasonKey: seasonKeySchema,
    /** Absolute league day for this fixture; schedules never restart inside a season. */
    dayOffset: z.number().int().nonnegative(),
    homeFranchiseId: franchiseIdSchema,
    awayFranchiseId: franchiseIdSchema,
    winnerFranchiseId: franchiseIdSchema,
    homePoints: z.number().int().nonnegative(),
    awayPoints: z.number().int().nonnegative(),
    overtimePeriods: z.number().int().min(0).max(8),
    outcome: hoopLegacyGameOutcomeSchema,
    /** Sides that could not field five available players. Empty for a played game. */
    forfeitFranchiseIds: z.array(franchiseIdSchema).max(2),
    health: hoopLegacyFixtureHealthSchema,
    /** Time-loss injuries drawn from this completed game. */
    injuries: z.array(hoopLegacyInjuryEventSchema),
    teamStats: z
      .object({ home: hoopLegacyTeamGameStatsSchema, away: hoopLegacyTeamGameStatsSchema })
      .strict(),
    playerStats: z
      .object({
        home: hoopLegacyGamePlayerStatsSideSchema,
        away: hoopLegacyGamePlayerStatsSideSchema,
      })
      .strict(),
  })
  .strict()
  .superRefine((facts, context) => {
    if (facts.homeFranchiseId === facts.awayFranchiseId) {
      context.addIssue({
        code: 'custom',
        message: 'a game cannot include the same franchise twice',
      });
    }
    if (facts.homePoints === facts.awayPoints) {
      context.addIssue({ code: 'custom', message: 'a completed game cannot end tied' });
    }
    const winner =
      facts.homePoints > facts.awayPoints ? facts.homeFranchiseId : facts.awayFranchiseId;
    if (facts.winnerFranchiseId !== winner) {
      context.addIssue({
        code: 'custom',
        path: ['winnerFranchiseId'],
        message: 'winner disagrees with score',
      });
    }
    if (
      facts.teamStats.home.franchiseId !== facts.homeFranchiseId ||
      facts.teamStats.away.franchiseId !== facts.awayFranchiseId ||
      facts.teamStats.home.points !== facts.homePoints ||
      facts.teamStats.away.points !== facts.awayPoints
    ) {
      context.addIssue({
        code: 'custom',
        path: ['teamStats'],
        message: 'team facts must match the fixture and score',
      });
    }
    const playerIds = [...facts.playerStats.home, ...facts.playerStats.away].map(
      (player) => player.playerId,
    );
    if (new Set(playerIds).size !== playerIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['playerStats'],
        message: 'a player cannot appear on both sides of one game',
      });
    }
    const forfeiting = new Set(facts.forfeitFranchiseIds);
    if (forfeiting.size !== facts.forfeitFranchiseIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['forfeitFranchiseIds'],
        message: 'a forfeit cannot repeat the same franchise',
      });
    }
    for (const forfeitId of forfeiting) {
      if (forfeitId !== facts.homeFranchiseId && forfeitId !== facts.awayFranchiseId) {
        context.addIssue({
          code: 'custom',
          path: ['forfeitFranchiseIds'],
          message: `forfeit references unknown franchise ${forfeitId}`,
        });
      }
    }
    if (facts.health.home.teamId !== facts.homeFranchiseId) {
      context.addIssue({
        code: 'custom',
        path: ['health', 'home', 'teamId'],
        message: 'home health must belong to the home franchise',
      });
    }
    if (facts.health.away.teamId !== facts.awayFranchiseId) {
      context.addIssue({
        code: 'custom',
        path: ['health', 'away', 'teamId'],
        message: 'away health must belong to the away franchise',
      });
    }
    for (const side of ['home', 'away'] as const) {
      if (facts.health[side].throughDay !== facts.dayOffset) {
        context.addIssue({
          code: 'custom',
          path: ['health', side, 'throughDay'],
          message: 'health must be current through the game day',
        });
      }
    }
    for (const [index, injury] of facts.injuries.entries()) {
      if (injury.teamId !== facts.homeFranchiseId && injury.teamId !== facts.awayFranchiseId) {
        context.addIssue({
          code: 'custom',
          path: ['injuries', index, 'teamId'],
          message: 'an injury must belong to one of the fixture teams',
        });
      }
      if (injury.onsetDay !== facts.dayOffset) {
        context.addIssue({
          code: 'custom',
          path: ['injuries', index, 'onsetDay'],
          message: 'an injury must occur on the game day',
        });
      }
    }
    if (facts.outcome === 'played') {
      if (facts.forfeitFranchiseIds.length > 0) {
        context.addIssue({
          code: 'custom',
          path: ['forfeitFranchiseIds'],
          message: 'a played game cannot record a forfeit',
        });
      }
      for (const side of ['home', 'away'] as const) {
        if (facts.playerStats[side].length < 5) {
          context.addIssue({
            code: 'custom',
            path: ['playerStats', side],
            message: 'a played game needs at least five player lines per side',
          });
        }
      }
      return;
    }
    if (facts.forfeitFranchiseIds.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['forfeitFranchiseIds'],
        message: 'a forfeit must name the short-handed side',
      });
    }
    if (facts.playerStats.home.length > 0 || facts.playerStats.away.length > 0) {
      context.addIssue({
        code: 'custom',
        path: ['playerStats'],
        message: 'a forfeit does not create player box stats',
      });
    }
    if (facts.injuries.length > 0) {
      context.addIssue({
        code: 'custom',
        path: ['injuries'],
        message: 'a forfeit does not draw new injuries',
      });
    }
    const homeForfeited = forfeiting.has(facts.homeFranchiseId);
    const awayForfeited = forfeiting.has(facts.awayFranchiseId);
    if (homeForfeited && awayForfeited) {
      if (facts.winnerFranchiseId !== facts.homeFranchiseId) {
        context.addIssue({
          code: 'custom',
          path: ['winnerFranchiseId'],
          message: 'a double forfeit is settled by the home side',
        });
      }
    } else if (homeForfeited && facts.winnerFranchiseId !== facts.awayFranchiseId) {
      context.addIssue({
        code: 'custom',
        path: ['winnerFranchiseId'],
        message: 'the non-forfeiting side must win',
      });
    } else if (awayForfeited && facts.winnerFranchiseId !== facts.homeFranchiseId) {
      context.addIssue({
        code: 'custom',
        path: ['winnerFranchiseId'],
        message: 'the non-forfeiting side must win',
      });
    }
    const loserPoints =
      facts.winnerFranchiseId === facts.homeFranchiseId ? facts.awayPoints : facts.homePoints;
    if (loserPoints !== 0) {
      context.addIssue({
        code: 'custom',
        path: ['homePoints'],
        message: 'a forfeit awards no points to the short-handed side',
      });
    }
  });
export type HoopLegacyGameFacts = z.infer<typeof hoopLegacyGameFactsSchema>;

export const hoopLegacyFixtureCommitInputSchema = z
  .object({
    universeId: idSchema,
    expectedRevision: z.number().int().nonnegative(),
    commandId: commandIdSchema,
    facts: hoopLegacyGameFactsSchema,
  })
  .strict();
export type HoopLegacyFixtureCommitInput = z.infer<typeof hoopLegacyFixtureCommitInputSchema>;

export const hoopLegacyFixtureCommitReceiptSchema = z
  .object({
    commandId: commandIdSchema,
    universeId: idSchema,
    fixtureId: idSchema,
    scheduleOrder: z
      .number()
      .int()
      .min(0)
      .max(HOOP_LEGACY_SEASON_FIXTURE_COUNT - 1),
    revisionBefore: z.number().int().nonnegative(),
    revisionAfter: z.number().int().positive(),
    nextFixtureIndex: z.number().int().positive().max(HOOP_LEGACY_SEASON_FIXTURE_COUNT),
  })
  .strict()
  .refine((receipt) => receipt.revisionAfter === receipt.revisionBefore + 1, {
    message: 'a fixture commit must advance one revision',
  });
export type HoopLegacyFixtureCommitReceipt = z.infer<typeof hoopLegacyFixtureCommitReceiptSchema>;

export const hoopLegacyStartCareerCommandSchema = z
  .object({
    universeId: idSchema,
    /** Revision of the committed checkpoint the command was issued against. */
    expectedRevision: z.number().int().nonnegative(),
    commandId: commandIdSchema,
    build: hoopLegacyProspectBuildSchema,
    /** Omitted by older Rise callers; application treats it as Rise. */
    setup: hoopLegacyCareerSetupSelectionSchema.optional(),
    /** Omitted choices use the application’s stable default assessment. */
    preDraftChoices: hoopLegacyPreDraftChoicesSchema.optional(),
    /** Face chosen during creation; omitted uses the identity's stable assignment. */
    portraitId: portraitIdSchema.optional(),
    startedAtIso: z.iso.datetime(),
  })
  .strict();
export type HoopLegacyStartCareerCommand = z.infer<typeof hoopLegacyStartCareerCommandSchema>;

export const hoopLegacyUndraftedSigningCommandSchema = z
  .object({
    universeId: idSchema,
    expectedRevision: z.number().int().nonnegative(),
    commandId: commandIdSchema,
    draftId: idSchema,
    franchiseId: franchiseIdSchema,
    contractKind: hoopLegacyUndraftedContractKindSchema,
    signedAtIso: z.iso.datetime(),
  })
  .strict();
export type HoopLegacyUndraftedSigningCommand = z.infer<
  typeof hoopLegacyUndraftedSigningCommandSchema
>;

/**
 * Declines every recorded undrafted offer without signing. The athlete enters
 * the canonical free-agent market with the exact draft identity, which is the
 * same unsigned state the recovery tryout path already serves.
 */
export const hoopLegacyUndraftedDeclineCommandSchema = z
  .object({
    universeId: idSchema,
    expectedRevision: z.number().int().nonnegative(),
    commandId: commandIdSchema,
    draftId: idSchema,
    declinedAtIso: z.iso.datetime(),
  })
  .strict();
export type HoopLegacyUndraftedDeclineCommand = z.infer<
  typeof hoopLegacyUndraftedDeclineCommandSchema
>;

export const hoopLegacyCareerCommandReceiptBaseSchema = z.object({
  commandId: commandIdSchema,
  universeId: idSchema,
  revisionBefore: z.number().int().nonnegative(),
  revisionAfter: z.number().int().positive(),
  draftId: idSchema,
  careerId: idSchema,
  controlledPlayerId: playerIdSchema,
});

export const hoopLegacyStartCareerReceiptSchema = hoopLegacyCareerCommandReceiptBaseSchema
  .extend({
    outcomeKind: z.enum(['drafted', 'undrafted']),
    placementFranchiseId: franchiseIdSchema.nullable(),
  })
  .strict()
  .refine((receipt) => receipt.revisionAfter === receipt.revisionBefore + 1, {
    message: 'a career entry must advance one revision',
  });
export type HoopLegacyStartCareerReceipt = z.infer<typeof hoopLegacyStartCareerReceiptSchema>;

export const hoopLegacyUndraftedSigningReceiptSchema = hoopLegacyCareerCommandReceiptBaseSchema
  .extend({
    franchiseId: franchiseIdSchema,
    contractKind: hoopLegacyUndraftedContractKindSchema,
  })
  .strict()
  .refine((receipt) => receipt.revisionAfter === receipt.revisionBefore + 1, {
    message: 'an undrafted signing must advance one revision',
  });
export type HoopLegacyUndraftedSigningReceipt = z.infer<
  typeof hoopLegacyUndraftedSigningReceiptSchema
>;

export const hoopLegacyUndraftedDeclineReceiptSchema = hoopLegacyCareerCommandReceiptBaseSchema
  .extend({
    declinedAtIso: z.iso.datetime(),
  })
  .strict()
  .refine((receipt) => receipt.revisionAfter === receipt.revisionBefore + 1, {
    message: 'an undrafted decline must advance one revision',
  });
export type HoopLegacyUndraftedDeclineReceipt = z.infer<
  typeof hoopLegacyUndraftedDeclineReceiptSchema
>;

export const hoopLegacyFreeAgentSigningReceiptSchema = hoopLegacyCareerCommandReceiptBaseSchema
  .extend({
    offerId: idSchema,
    franchiseId: franchiseIdSchema,
    yearsRemaining: z.number().int().min(1).max(10),
    annualSalary: z.number().int().nonnegative(),
    /** Present when the accepted offer carried the rare cap-breaker perk. */
    capBreakerGrantId: idSchema.optional(),
  })
  .strict()
  .refine((receipt) => receipt.revisionAfter === receipt.revisionBefore + 1, {
    message: 'a free-agent signing must advance one revision',
  });
export type HoopLegacyFreeAgentSigningReceipt = z.infer<
  typeof hoopLegacyFreeAgentSigningReceiptSchema
>;

export const hoopLegacyEarnedCapBreakerReceiptSchema = hoopLegacyCareerCommandReceiptBaseSchema
  .extend({
    seasonKey: seasonKeySchema,
    grantId: idSchema,
    activity: hoopLegacyEarnedCapBreakerActivitySchema,
    label: z.string().min(1).max(160),
  })
  .strict()
  .refine((receipt) => receipt.revisionAfter === receipt.revisionBefore + 1, {
    message: 'an earned cap breaker must advance one revision',
  });
export type HoopLegacyEarnedCapBreakerReceipt = z.infer<
  typeof hoopLegacyEarnedCapBreakerReceiptSchema
>;

export const hoopLegacyCapBreakerSpendReceiptSchema = hoopLegacyCareerCommandReceiptBaseSchema
  .extend({
    seasonKey: seasonKeySchema,
    grantId: idSchema,
    rating: hoopLegacyRiseRatingKeySchema,
    capBefore: z.number().int().min(0).max(100),
    capAfter: z.number().int().min(0).max(100),
    /** Current rating after the spend; a cap breaker never moves it. */
    current: z.number().int().min(0).max(100),
    /** Effective overall after the spend; a cap breaker never moves it. */
    overall: z.number().int().min(0).max(100),
  })
  .strict()
  .refine((receipt) => receipt.revisionAfter === receipt.revisionBefore + 1, {
    message: 'spending a cap breaker must advance one revision',
  })
  .refine((receipt) => receipt.capAfter === receipt.capBefore + 1, {
    message: 'spending a cap breaker must raise exactly one cap point',
  })
  .refine((receipt) => receipt.capAfter <= 99, {
    message: 'a cap breaker cannot raise a cap above the 99 ceiling',
  });
export type HoopLegacyCapBreakerSpendReceipt = z.infer<
  typeof hoopLegacyCapBreakerSpendReceiptSchema
>;

export const hoopLegacyPlaystyleReceiptSchema = hoopLegacyCareerCommandReceiptBaseSchema
  .extend({
    /** Values before the update, for exactly the controls that changed. */
    tendenciesBefore: hoopLegacyPlaystyleTendenciesSchema,
    /** Values after the update, for exactly the controls that changed. */
    tendenciesAfter: hoopLegacyPlaystyleTendenciesSchema,
    /** Controlled athlete's overall; a style change never moves it. */
    overall: z.number().int().min(0).max(100),
    committedAtIso: z.iso.datetime(),
  })
  .strict()
  .refine((receipt) => receipt.revisionAfter === receipt.revisionBefore + 1, {
    message: 'a playstyle update must advance one revision',
  })
  .superRefine((receipt, context) => {
    const beforeKeys = HOOP_LEGACY_PLAYSTYLE_TENDENCY_KEYS.filter(
      (key) => receipt.tendenciesBefore[key] !== undefined,
    );
    const afterKeys = HOOP_LEGACY_PLAYSTYLE_TENDENCY_KEYS.filter(
      (key) => receipt.tendenciesAfter[key] !== undefined,
    );
    if (beforeKeys.join(',') !== afterKeys.join(',')) {
      context.addIssue({
        code: 'custom',
        path: ['tendenciesAfter'],
        message: 'a playstyle receipt must record the same controls before and after',
      });
      return;
    }
    if (beforeKeys.every((key) => receipt.tendenciesBefore[key] === receipt.tendenciesAfter[key])) {
      context.addIssue({
        code: 'custom',
        path: ['tendenciesAfter'],
        message: 'a playstyle receipt must change at least one tendency',
      });
    }
  });
export type HoopLegacyPlaystyleReceipt = z.infer<typeof hoopLegacyPlaystyleReceiptSchema>;

export const hoopLegacyUnsignedRecoveryReceiptSchema = hoopLegacyCareerCommandReceiptBaseSchema
  .extend({
    seasonKey: seasonKeySchema,
    attemptId: idSchema,
    franchiseId: franchiseIdSchema,
    focusRating: hoopLegacyRiseRatingKeySchema,
    outcome: z.enum(['offer', 'declined']),
    offerId: idSchema.nullable(),
    ratingBefore: z.number().int().min(0).max(100),
    ratingAfter: z.number().int().min(0).max(100),
    cap: z.number().int().min(0).max(100),
    overallBefore: z.number().int().min(0).max(100),
    overallAfter: z.number().int().min(0).max(100),
    committedAtIso: z.iso.datetime(),
  })
  .strict()
  .refine((receipt) => receipt.revisionAfter === receipt.revisionBefore + 1, {
    message: 'an unsigned-recovery tryout must advance one revision',
  });
export type HoopLegacyUnsignedRecoveryReceipt = z.infer<
  typeof hoopLegacyUnsignedRecoveryReceiptSchema
>;

export type HoopLegacyCareerCommandReceipt =
  | HoopLegacyStartCareerReceipt
  | HoopLegacyUndraftedSigningReceipt
  | HoopLegacyUndraftedDeclineReceipt
  | HoopLegacyFreeAgentSigningReceipt
  | HoopLegacyRotationAuditionReceipt
  | HoopLegacyPositionAssignmentReceipt
  | HoopLegacyEarnedCapBreakerReceipt
  | HoopLegacyCapBreakerSpendReceipt
  | HoopLegacyPlaystyleReceipt
  | HoopLegacyUnsignedRecoveryReceipt;

export const hoopLegacyStartCareerCommitInputSchema = z
  .object({
    command: hoopLegacyStartCareerCommandSchema,
    universe: hoopLegacyUniverseSchema,
    draft: hoopLegacyDraftFactsSchema,
  })
  .strict()
  .superRefine((input, context) => {
    const { command, universe, draft } = input;
    if (command.universeId !== universe.universeId) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'universeId'],
        message: 'the command and universe must name the same universe',
      });
    }
    if (universe.revision !== command.expectedRevision + 1) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'revision'],
        message: 'a career entry must advance exactly one revision',
      });
    }
    if (universe.career === null || universe.career === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career'],
        message: 'a career entry must store its career state',
      });
    } else if (universe.career.draftId !== draft.draftId) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career', 'draftId'],
        message: 'career state must reference the stored draft',
      });
    }
    if (draft.seed !== universe.seed) {
      context.addIssue({
        code: 'custom',
        path: ['draft', 'seed'],
        message: 'a draft must use the universe seed',
      });
    }
    if (draft.setup !== undefined) {
      const selection = command.setup ?? { mode: 'rise' as const };
      if (draft.setup.mode !== selection.mode) {
        context.addIssue({
          code: 'custom',
          path: ['draft', 'setup', 'mode'],
          message: 'saved setup must match the start-career selection',
        });
      } else if (
        selection.mode === 'origin-stories' &&
        draft.setup.mode === 'origin-stories' &&
        (draft.setup.story.id !== selection.storyId ||
          draft.setup.objectiveIds.length !== (selection.objectiveIds?.length ?? 0) ||
          draft.setup.objectiveIds.some(
            (objectiveId, index) => objectiveId !== selection.objectiveIds?.[index],
          ))
      ) {
        context.addIssue({
          code: 'custom',
          path: ['draft', 'setup'],
          message: 'saved origin story and objectives must match the start-career selection',
        });
      }
      if (draft.setup.universeClassification !== universe.universeKind) {
        context.addIssue({
          code: 'custom',
          path: ['draft', 'setup', 'universeClassification'],
          message: 'saved setup classification must match the universe',
        });
      }
      const controlled = draft.prospects.find(
        (prospect) => prospect.prospectId === draft.userProspectId,
      );
      if (draft.setup.buildProvenance.portraitId !== (controlled?.portraitId ?? null)) {
        context.addIssue({
          code: 'custom',
          path: ['draft', 'setup', 'buildProvenance', 'portraitId'],
          message: 'saved portrait provenance must match the controlled prospect',
        });
      }
    }
    if (
      draft.preDraftReport !== undefined &&
      command.preDraftChoices !== undefined &&
      (draft.preDraftReport.choices.workoutFocus !== command.preDraftChoices.workoutFocus ||
        draft.preDraftReport.choices.interviewRole !== command.preDraftChoices.interviewRole)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['draft', 'preDraftReport', 'choices'],
        message: 'the stored assessment must match the accepted choices',
      });
    }
    if (draft.signedFranchiseId !== null || draft.signedAtIso !== null) {
      context.addIssue({
        code: 'custom',
        path: ['draft'],
        message: 'a career entry draft cannot already be signed',
      });
    }
    if (draft.userOutcome.kind === 'drafted') {
      if (universe.career?.status !== 'active' || universe.career.placement?.kind !== 'drafted') {
        context.addIssue({
          code: 'custom',
          path: ['universe', 'career'],
          message: 'a drafted prospect must receive an active roster placement',
        });
      } else if (
        universe.career.placement.pick !== draft.userOutcome.pick ||
        universe.career.placement.round !== draft.userOutcome.round ||
        universe.career.placement.franchiseId !== draft.userOutcome.franchiseId
      ) {
        context.addIssue({
          code: 'custom',
          path: ['universe', 'career', 'placement'],
          message: 'career placement must match the recorded draft outcome',
        });
      }
    } else if (universe.career?.status !== 'awaiting-signing') {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career', 'status'],
        message: 'an undrafted prospect must stop at a required signing decision',
      });
    }
    if (universe.career !== null && universe.career !== undefined) {
      if (universe.career.controlledPlayerId !== draft.userProspectId) {
        context.addIssue({
          code: 'custom',
          path: ['universe', 'career', 'controlledPlayerId'],
          message: 'career state must control the drafted prospect',
        });
      }
      if (
        universe.career.pendingOffers.length !== draft.undraftedOffers.length ||
        universe.career.pendingOffers.some(
          (offer, index) => offer.franchiseId !== draft.undraftedOffers[index]?.franchiseId,
        )
      ) {
        context.addIssue({
          code: 'custom',
          path: ['universe', 'career', 'pendingOffers'],
          message: 'career signing choices must match the stored draft offers',
        });
      }
    }
    const league = universe.league;
    if (league?.version === 2) {
      /**
       * A canonical entry exists only when draft-night room-making was needed.
       * Every pick must still be applied exactly once: rostered by its picking
       * team, or released into free agency to make room for a teammate's pick.
       */
      const teamByPlayer = new Map<string, string>();
      for (const team of league.teams) {
        for (const state of team.roster) {
          teamByPlayer.set(state.player.playerId, team.franchiseId);
        }
      }
      const freeAgentIds = new Set(league.freeAgents.map((state) => state.player.playerId));
      for (const pick of draft.picks) {
        const teamId = teamByPlayer.get(pick.prospectId);
        if (teamId === pick.franchiseId) continue;
        if (teamId === undefined && freeAgentIds.has(pick.prospectId)) continue;
        context.addIssue({
          code: 'custom',
          path: ['universe', 'league'],
          message: 'career entry must apply every recorded draft pick to the live league',
        });
      }
    } else {
      const additions = league?.version === 1 ? league.additions : [];
      const picksByProspect = new Map(draft.picks.map((pick) => [pick.prospectId, pick]));
      for (const addition of additions) {
        const pick = picksByProspect.get(addition.player.playerId);
        if (
          addition.source !== 'draft' ||
          pick === undefined ||
          pick.franchiseId !== addition.franchiseId ||
          pick.pick !== addition.draftPick
        ) {
          context.addIssue({
            code: 'custom',
            path: ['universe', 'league', 'additions'],
            message: 'every career-entry addition must match a recorded draft pick',
          });
        }
      }
      if (additions.length !== draft.picks.length) {
        context.addIssue({
          code: 'custom',
          path: ['universe', 'league', 'additions'],
          message: 'career entry must apply every recorded draft pick to the live league',
        });
      }
    }
  });
export type HoopLegacyStartCareerCommitInput = z.infer<
  typeof hoopLegacyStartCareerCommitInputSchema
>;

export const hoopLegacyUndraftedSigningCommitInputSchema = z
  .object({
    command: hoopLegacyUndraftedSigningCommandSchema,
    universe: hoopLegacyUniverseSchema,
    draft: hoopLegacyDraftFactsSchema,
  })
  .strict()
  .superRefine((input, context) => {
    const { command, universe, draft } = input;
    if (command.universeId !== universe.universeId) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'universeId'],
        message: 'the command and universe must name the same universe',
      });
    }
    if (universe.revision !== command.expectedRevision + 1) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'revision'],
        message: 'a signing must advance exactly one revision',
      });
    }
    if (draft.draftId !== command.draftId) {
      context.addIssue({
        code: 'custom',
        path: ['draft', 'draftId'],
        message: 'the command must name the stored draft',
      });
    }
    const career = universe.career ?? null;
    const careerPlacement = career?.placement ?? null;
    if (career === null || career.status !== 'active' || careerPlacement?.kind !== 'signed') {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career'],
        message: 'a signing must leave an active career',
      });
    } else if (
      careerPlacement.franchiseId !== command.franchiseId ||
      careerPlacement.contractKind !== command.contractKind
    ) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career', 'placement'],
        message: 'career placement must match the accepted signing',
      });
    }
    if (
      draft.signedFranchiseId !== command.franchiseId ||
      draft.signedContractKind !== command.contractKind ||
      draft.signedAtIso === null
    ) {
      context.addIssue({
        code: 'custom',
        path: ['draft'],
        message: 'the stored draft must record the accepted signing',
      });
    }
    if (draft.userOutcome.kind !== 'undrafted') {
      context.addIssue({
        code: 'custom',
        path: ['draft', 'userOutcome'],
        message: 'a signing is only available on the undrafted path',
      });
    }
    if (
      !draft.undraftedOffers.some(
        (offer) =>
          offer.franchiseId === command.franchiseId && offer.contractKind === command.contractKind,
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['command'],
        message: 'the accepted signing must be one of the recorded offers',
      });
    }
    const league = universe.league;
    if (league?.version === 2) {
      const teamByPlayer = new Map<string, string>();
      for (const team of league.teams) {
        for (const state of team.roster) {
          teamByPlayer.set(state.player.playerId, team.franchiseId);
        }
      }
      const freeAgentIds = new Set(league.freeAgents.map((state) => state.player.playerId));
      for (const pick of draft.picks) {
        const teamId = teamByPlayer.get(pick.prospectId);
        if (teamId === pick.franchiseId) continue;
        if (teamId === undefined && freeAgentIds.has(pick.prospectId)) continue;
        context.addIssue({
          code: 'custom',
          path: ['universe', 'league'],
          message: 'stored draft additions must cover every recorded draft pick',
        });
      }
      if (
        career === null ||
        careerPlacement === null ||
        teamByPlayer.get(career.controlledPlayerId) !== careerPlacement.franchiseId
      ) {
        context.addIssue({
          code: 'custom',
          path: ['universe', 'league'],
          message: 'a signing must add exactly the controlled player to the accepted team',
        });
      }
    } else {
      const additions = league?.version === 1 ? league.additions : [];
      const picksByProspect = new Map(draft.picks.map((pick) => [pick.prospectId, pick]));
      const draftAdditions = additions.filter((addition) => addition.source === 'draft');
      for (const addition of draftAdditions) {
        const pick = picksByProspect.get(addition.player.playerId);
        if (
          pick === undefined ||
          pick.franchiseId !== addition.franchiseId ||
          pick.pick !== addition.draftPick
        ) {
          context.addIssue({
            code: 'custom',
            path: ['universe', 'league', 'additions'],
            message: 'stored draft additions must match the recorded draft picks',
          });
        }
      }
      if (draftAdditions.length !== draft.picks.length) {
        context.addIssue({
          code: 'custom',
          path: ['universe', 'league', 'additions'],
          message: 'stored draft additions must cover every recorded draft pick',
        });
      }
      const signedAdditions = additions.filter(
        (addition) => addition.source === 'undrafted-signing',
      );
      const signedAddition = signedAdditions[0];
      if (
        signedAdditions.length !== 1 ||
        signedAddition === undefined ||
        signedAddition.player.playerId !== career?.controlledPlayerId ||
        signedAddition.franchiseId !== careerPlacement?.franchiseId
      ) {
        context.addIssue({
          code: 'custom',
          path: ['universe', 'league', 'additions'],
          message: 'a signing must add exactly the controlled player to the accepted team',
        });
      }
    }
  });
export type HoopLegacyUndraftedSigningCommitInput = z.infer<
  typeof hoopLegacyUndraftedSigningCommitInputSchema
>;

/**
 * One declined-offer transition. The draft facts do not change: the recorded
 * offers stay as evidence, the career clears them, and the athlete enters the
 * canonical free-agent pool under the same person and version identity.
 */
export const hoopLegacyUndraftedDeclineCommitInputSchema = z
  .object({
    command: hoopLegacyUndraftedDeclineCommandSchema,
    universe: hoopLegacyUniverseSchema,
    receipt: hoopLegacyUndraftedDeclineReceiptSchema,
  })
  .strict()
  .superRefine((input, context) => {
    const { command, universe, receipt } = input;
    if (command.universeId !== universe.universeId || receipt.universeId !== universe.universeId) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'universeId'],
        message: 'the command, receipt, and universe must name the same universe',
      });
    }
    if (universe.revision !== command.expectedRevision + 1) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'revision'],
        message: 'an undrafted decline must advance exactly one revision',
      });
    }
    const career = universe.career ?? null;
    if (
      receipt.commandId !== command.commandId ||
      receipt.revisionBefore !== command.expectedRevision ||
      receipt.revisionAfter !== command.expectedRevision + 1 ||
      career === null ||
      receipt.controlledPlayerId !== career.controlledPlayerId ||
      receipt.draftId !== career.draftId ||
      receipt.declinedAtIso !== command.declinedAtIso
    ) {
      context.addIssue({
        code: 'custom',
        path: ['receipt'],
        message: 'the receipt must record this command and its one-revision advance',
      });
    }
    if (career === null || career.status !== 'free-agent') {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career'],
        message: 'a decline must leave an unsigned free-agent career',
      });
      return;
    }
    if (career.draftId !== command.draftId) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career', 'draftId'],
        message: 'the decline command must name the stored draft',
      });
    }
    if (career.placement !== null || career.role !== null || career.pendingOffers.length > 0) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career'],
        message: 'a declined career cannot keep placement, role, or signing choices',
      });
    }
    const league = universe.league;
    if (league?.version !== 2) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'league'],
        message: 'a decline must enter the canonical free-agent market',
      });
      return;
    }
    const freeAgent = league.freeAgents.find(
      (candidate) => candidate.player.playerId === career.controlledPlayerId,
    );
    if (
      freeAgent === undefined ||
      freeAgent.personId !== career.controlledPersonId ||
      freeAgent.player.playerVersionId !== career.controlledPlayerVersionId
    ) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'league', 'freeAgents'],
        message: 'the declined athlete must be in free agency under his saved identity',
      });
    }
    if (
      league.teams.some((team) =>
        team.roster.some((state) => state.player.playerId === career.controlledPlayerId),
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'league', 'teams'],
        message: 'a declined athlete cannot also hold a live roster assignment',
      });
    }
  });
export type HoopLegacyUndraftedDeclineCommitInput = z.infer<
  typeof hoopLegacyUndraftedDeclineCommitInputSchema
>;

/**
 * Starts or resolves the saved rotation audition. The command carries no
 * evidence: the review recomputes it from the committed boxes at the saved
 * cursor, so a reload or retry reaches the same decision.
 */
export const hoopLegacyRotationAuditionCommandSchema = z
  .object({
    universeId: idSchema,
    expectedRevision: z.number().int().nonnegative(),
    commandId: commandIdSchema,
    seasonKey: seasonKeySchema,
    action: z.enum(['start', 'review']),
    decision: hoopLegacyAuditionVerdictSchema.nullable(),
    committedAtIso: z.iso.datetime(),
  })
  .strict()
  .superRefine((command, context) => {
    if (command.action === 'start' && command.decision !== null) {
      context.addIssue({
        code: 'custom',
        path: ['decision'],
        message: 'starting an audition has no review decision',
      });
    }
    if (command.action === 'review' && command.decision === null) {
      context.addIssue({
        code: 'custom',
        path: ['decision'],
        message: 'reviewing an audition needs a decision',
      });
    }
  });
export type HoopLegacyRotationAuditionCommand = z.infer<
  typeof hoopLegacyRotationAuditionCommandSchema
>;

export const hoopLegacyRotationAuditionReceiptSchema = hoopLegacyCareerCommandReceiptBaseSchema
  .extend({
    seasonKey: seasonKeySchema,
    action: z.enum(['start', 'review']),
    auditionId: z.string().min(1).max(96),
    decision: hoopLegacyAuditionVerdictSchema.nullable(),
    roleBefore: hoopLegacyCareerRoleSchema,
    roleAfter: hoopLegacyCareerRoleSchema,
    gamesObserved: z.number().int().nonnegative().max(82),
    reason: z.string().min(1).max(240),
  })
  .strict()
  .refine((receipt) => receipt.revisionAfter === receipt.revisionBefore + 1, {
    message: 'a rotation audition command must advance one revision',
  });
export type HoopLegacyRotationAuditionReceipt = z.infer<
  typeof hoopLegacyRotationAuditionReceiptSchema
>;

export const hoopLegacyRotationAuditionCommitInputSchema = z
  .object({
    command: hoopLegacyRotationAuditionCommandSchema,
    universe: hoopLegacyUniverseSchema,
    receipt: hoopLegacyRotationAuditionReceiptSchema,
  })
  .strict()
  .superRefine((input, context) => {
    const { command, universe, receipt } = input;
    if (command.universeId !== universe.universeId) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'universeId'],
        message: 'the command and universe must name the same universe',
      });
    }
    if (universe.revision !== command.expectedRevision + 1) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'revision'],
        message: 'a rotation audition command must advance exactly one revision',
      });
    }
    if (
      receipt.commandId !== command.commandId ||
      receipt.universeId !== command.universeId ||
      receipt.action !== command.action ||
      receipt.decision !== command.decision ||
      receipt.seasonKey !== command.seasonKey ||
      receipt.revisionBefore !== command.expectedRevision ||
      receipt.revisionAfter !== universe.revision
    ) {
      context.addIssue({
        code: 'custom',
        path: ['receipt'],
        message: 'the rotation audition receipt must describe its command',
      });
    }
    const career = universe.career ?? null;
    if (career === null || career.status !== 'active' || career.role === null) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career'],
        message: 'a rotation audition needs an active career role',
      });
    } else if (career.rotationAudition === null || career.rotationAudition === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career', 'rotationAudition'],
        message: 'a rotation audition command must store its trial',
      });
    } else if (
      career.rotationAudition.auditionId !== receipt.auditionId ||
      career.rotationAudition.seasonKey !== receipt.seasonKey ||
      career.role.minutesPerGame !== receipt.roleAfter.minutesPerGame ||
      career.role.assignment !== receipt.roleAfter.assignment
    ) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career'],
        message: 'the stored trial and role must match the audition receipt',
      });
    }
    if (career !== null && career.controlledPlayerId !== receipt.controlledPlayerId) {
      context.addIssue({
        code: 'custom',
        path: ['receipt', 'controlledPlayerId'],
        message: 'the receipt must describe the controlled athlete',
      });
    }
  });
export type HoopLegacyRotationAuditionCommitInput = z.infer<
  typeof hoopLegacyRotationAuditionCommitInputSchema
>;

/**
 * Responds to one saved temporary position assignment. The offer itself is
 * derived from the queued pregame decision, so the command names only its stable
 * identity and the player's answer; the coach's reply is recomputed from roster
 * fit and stored with the short window.
 */
export const hoopLegacyPositionAssignmentCommandSchema = z
  .object({
    universeId: idSchema,
    expectedRevision: z.number().int().nonnegative(),
    commandId: commandIdSchema,
    seasonKey: seasonKeySchema,
    offerId: idSchema,
    response: hoopLegacyPositionResponseSchema,
    committedAtIso: z.iso.datetime(),
  })
  .strict();
export type HoopLegacyPositionAssignmentCommand = z.infer<
  typeof hoopLegacyPositionAssignmentCommandSchema
>;

export const hoopLegacyPositionAssignmentReceiptSchema = hoopLegacyCareerCommandReceiptBaseSchema
  .extend({
    seasonKey: seasonKeySchema,
    offerId: idSchema,
    response: hoopLegacyPositionResponseSchema,
    positionBefore: positionSchema,
    positionAfter: positionSchema.nullable(),
    roleBefore: hoopLegacyCareerRoleSchema,
    roleAfter: hoopLegacyCareerRoleSchema,
    throughScheduleOrder: z
      .number()
      .int()
      .min(0)
      .max(82 * 15),
    coachResponse: z.string().min(1).max(280),
  })
  .strict()
  .refine((receipt) => receipt.revisionAfter === receipt.revisionBefore + 1, {
    message: 'a position assignment command must advance one revision',
  });
export type HoopLegacyPositionAssignmentReceipt = z.infer<
  typeof hoopLegacyPositionAssignmentReceiptSchema
>;

export const hoopLegacyPositionAssignmentCommitInputSchema = z
  .object({
    command: hoopLegacyPositionAssignmentCommandSchema,
    universe: hoopLegacyUniverseSchema,
    receipt: hoopLegacyPositionAssignmentReceiptSchema,
  })
  .strict()
  .superRefine((input, context) => {
    const { command, universe, receipt } = input;
    if (command.universeId !== universe.universeId) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'universeId'],
        message: 'the command and universe must name the same universe',
      });
    }
    if (universe.revision !== command.expectedRevision + 1) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'revision'],
        message: 'a position assignment command must advance exactly one revision',
      });
    }
    if (
      receipt.commandId !== command.commandId ||
      receipt.universeId !== command.universeId ||
      receipt.offerId !== command.offerId ||
      receipt.response !== command.response ||
      receipt.seasonKey !== command.seasonKey ||
      receipt.revisionBefore !== command.expectedRevision ||
      receipt.revisionAfter !== universe.revision
    ) {
      context.addIssue({
        code: 'custom',
        path: ['receipt'],
        message: 'the position assignment receipt must describe its command',
      });
    }
    const career = universe.career ?? null;
    const assignment = career?.positionAssignment ?? null;
    if (career === null || career.status !== 'active' || career.role === null) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career'],
        message: 'a position assignment needs an active career role',
      });
    } else if (assignment === null) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career', 'positionAssignment'],
        message: 'a position assignment command must store its response',
      });
    } else if (
      assignment.assignmentId !== receipt.offerId ||
      assignment.response !== receipt.response ||
      assignment.assignedPosition !== receipt.positionAfter ||
      assignment.roleAfter.minutesPerGame !== receipt.roleAfter.minutesPerGame ||
      assignment.roleAfter.assignment !== receipt.roleAfter.assignment ||
      assignment.throughScheduleOrder !== receipt.throughScheduleOrder ||
      career.role.minutesPerGame !== receipt.roleAfter.minutesPerGame ||
      career.role.assignment !== receipt.roleAfter.assignment
    ) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career'],
        message: 'the stored assignment and role must match the position assignment receipt',
      });
    }
    if (career !== null && career.controlledPlayerId !== receipt.controlledPlayerId) {
      context.addIssue({
        code: 'custom',
        path: ['receipt', 'controlledPlayerId'],
        message: 'the receipt must describe the controlled athlete',
      });
    }
  });
export type HoopLegacyPositionAssignmentCommitInput = z.infer<
  typeof hoopLegacyPositionAssignmentCommitInputSchema
>;

function cappedPlayerFactsOf(
  universe: HoopLegacyUniverse,
  playerId: string,
): {
  readonly caps: Readonly<Record<string, number>>;
  readonly ratings: Readonly<Record<string, number>>;
  readonly overall?: number;
} | null {
  const league = universe.league ?? null;
  if (league === null) return null;
  if (league.version === 1) {
    const addition = league.additions.find((candidate) => candidate.player.playerId === playerId);
    if (addition === undefined) return null;
    return {
      caps: addition.developmentCaps ?? {},
      ratings: addition.player.ratings,
      ...(addition.player.overall === undefined ? {} : { overall: addition.player.overall }),
    };
  }
  const player =
    league.teams
      .flatMap((team) => team.roster)
      .find((candidate) => candidate.player.playerId === playerId) ??
    league.freeAgents.find((candidate) => candidate.player.playerId === playerId);
  if (player === undefined) return null;
  return {
    caps: player.developmentCaps ?? {},
    ratings: player.player.ratings,
    ...(player.player.overall === undefined ? {} : { overall: player.player.overall }),
  };
}

function playstylePlayerFactsOf(
  universe: HoopLegacyUniverse,
  playerId: string,
): {
  readonly tendencies: SimulationTendencies;
  readonly overall?: number;
} | null {
  const league = universe.league ?? null;
  if (league === null) return null;
  if (league.version === 1) {
    const addition = league.additions.find((candidate) => candidate.player.playerId === playerId);
    if (addition === undefined) return null;
    return {
      tendencies: addition.player.tendencies,
      ...(addition.player.overall === undefined ? {} : { overall: addition.player.overall }),
    };
  }
  const player =
    league.teams
      .flatMap((team) => team.roster)
      .find((candidate) => candidate.player.playerId === playerId) ??
    league.freeAgents.find((candidate) => candidate.player.playerId === playerId);
  if (player === undefined) return null;
  return {
    tendencies: player.player.tendencies,
    ...(player.player.overall === undefined ? {} : { overall: player.player.overall }),
  };
}

/**
 * Claims one earned breaker from the completed current season. The grant must
 * be the single earned grant on the career and must match the receipt.
 */
export const hoopLegacyEarnedCapBreakerCommitInputSchema = z
  .object({
    command: hoopLegacyEarnedCapBreakerCommandSchema,
    universe: hoopLegacyUniverseSchema,
    receipt: hoopLegacyEarnedCapBreakerReceiptSchema,
  })
  .strict()
  .superRefine((input, context) => {
    const { command, universe, receipt } = input;
    if (command.universeId !== universe.universeId) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'universeId'],
        message: 'the command and universe must name the same universe',
      });
    }
    if (universe.revision !== command.expectedRevision + 1) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'revision'],
        message: 'an earned cap breaker must advance exactly one revision',
      });
    }
    if (
      receipt.commandId !== command.commandId ||
      receipt.universeId !== command.universeId ||
      receipt.seasonKey !== command.seasonKey ||
      receipt.revisionBefore !== command.expectedRevision ||
      receipt.revisionAfter !== universe.revision
    ) {
      context.addIssue({
        code: 'custom',
        path: ['receipt'],
        message: 'the earned cap-breaker receipt must describe its command',
      });
    }
    if (universe.seasonKey !== command.seasonKey) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'seasonKey'],
        message: 'the earned breaker must belong to the current completed season',
      });
    }
    const career = universe.career ?? null;
    if (career === null || career.status === 'retired') {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career'],
        message: 'an earned cap breaker needs a live career',
      });
      return;
    }
    if (career.controlledPlayerId !== receipt.controlledPlayerId) {
      context.addIssue({
        code: 'custom',
        path: ['receipt', 'controlledPlayerId'],
        message: 'the receipt must describe the controlled athlete',
      });
    }
    const earned = (career.capBreakerGrants ?? []).filter(
      (grant) => grant.source.kind === 'earned',
    );
    const grant = earned.find((candidate) => candidate.grantId === receipt.grantId);
    if (earned.length !== 1 || grant === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career', 'capBreakerGrants'],
        message: 'an earned breaker must store exactly one earned grant',
      });
      return;
    }
    if (
      grant.source.kind !== 'earned' ||
      grant.source.seasonKey !== receipt.seasonKey ||
      grant.source.activity !== receipt.activity ||
      grant.label !== receipt.label ||
      grant.spent !== null
    ) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career', 'capBreakerGrants'],
        message: 'the stored earned grant must match its receipt',
      });
    }
  });
export type HoopLegacyEarnedCapBreakerCommitInput = z.infer<
  typeof hoopLegacyEarnedCapBreakerCommitInputSchema
>;

/** Spends one saved grant on one attribute cap without touching ratings or OVR. */
export const hoopLegacyCapBreakerSpendCommitInputSchema = z
  .object({
    command: hoopLegacyCapBreakerSpendCommandSchema,
    universe: hoopLegacyUniverseSchema,
    receipt: hoopLegacyCapBreakerSpendReceiptSchema,
  })
  .strict()
  .superRefine((input, context) => {
    const { command, universe, receipt } = input;
    if (command.universeId !== universe.universeId) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'universeId'],
        message: 'the command and universe must name the same universe',
      });
    }
    if (universe.revision !== command.expectedRevision + 1) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'revision'],
        message: 'spending a cap breaker must advance exactly one revision',
      });
    }
    if (
      receipt.commandId !== command.commandId ||
      receipt.universeId !== command.universeId ||
      receipt.grantId !== command.grantId ||
      receipt.rating !== command.rating ||
      receipt.seasonKey !== universe.seasonKey ||
      receipt.revisionBefore !== command.expectedRevision ||
      receipt.revisionAfter !== universe.revision
    ) {
      context.addIssue({
        code: 'custom',
        path: ['receipt'],
        message: 'the cap-breaker spend receipt must describe its command',
      });
    }
    const career = universe.career ?? null;
    if (career === null || career.status === 'retired' || career.status === 'awaiting-signing') {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career'],
        message: 'spending a cap breaker needs a signed career',
      });
      return;
    }
    if (career.controlledPlayerId !== receipt.controlledPlayerId) {
      context.addIssue({
        code: 'custom',
        path: ['receipt', 'controlledPlayerId'],
        message: 'the receipt must describe the controlled athlete',
      });
    }
    const grant = (career.capBreakerGrants ?? []).find(
      (candidate) => candidate.grantId === receipt.grantId,
    );
    if (grant === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career', 'capBreakerGrants'],
        message: 'the spent grant is missing from the career',
      });
      return;
    }
    if (
      grant.spent === null ||
      grant.spent.rating !== receipt.rating ||
      grant.spent.commandId !== command.commandId ||
      grant.spent.revisionAfter !== universe.revision ||
      grant.spent.capBefore !== receipt.capBefore ||
      grant.spent.capAfter !== receipt.capAfter
    ) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career', 'capBreakerGrants'],
        message: 'the spent grant must match its receipt',
      });
    }
    const player = cappedPlayerFactsOf(universe, career.controlledPlayerId);
    if (player === null) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'league'],
        message: 'the controlled athlete is missing from the live league',
      });
      return;
    }
    if (player.caps[receipt.rating] !== receipt.capAfter) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'league'],
        message: 'the spent grant must raise the selected development cap by one',
      });
    }
    if (player.ratings[receipt.rating] !== receipt.current) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'league'],
        message: 'spending a cap breaker cannot move a current rating',
      });
    }
    if (player.overall !== undefined && player.overall !== receipt.overall) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'league'],
        message: 'spending a cap breaker cannot move the effective overall',
      });
    }
  });
export type HoopLegacyCapBreakerSpendCommitInput = z.infer<
  typeof hoopLegacyCapBreakerSpendCommitInputSchema
>;

/**
 * Stores one playstyle update: the controlled athlete's live roster tendencies
 * change to the receipt values and nothing else in the universe moves. Draft
 * facts live in their own record and keep the creation-time evidence.
 */
export const hoopLegacyPlaystyleCommitInputSchema = z
  .object({
    command: hoopLegacyPlaystyleCommandSchema,
    universe: hoopLegacyUniverseSchema,
    receipt: hoopLegacyPlaystyleReceiptSchema,
  })
  .strict()
  .superRefine((input, context) => {
    const { command, universe, receipt } = input;
    if (command.universeId !== universe.universeId) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'universeId'],
        message: 'the command and universe must name the same universe',
      });
    }
    if (universe.revision !== command.expectedRevision + 1) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'revision'],
        message: 'a playstyle update must advance exactly one revision',
      });
    }
    if (
      receipt.commandId !== command.commandId ||
      receipt.universeId !== command.universeId ||
      receipt.committedAtIso !== command.committedAtIso ||
      receipt.revisionBefore !== command.expectedRevision ||
      receipt.revisionAfter !== universe.revision
    ) {
      context.addIssue({
        code: 'custom',
        path: ['receipt'],
        message: 'the playstyle receipt must describe its command',
      });
    }
    const career = universe.career ?? null;
    if (career === null || (career.status !== 'active' && career.status !== 'free-agent')) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career'],
        message: 'a playstyle update needs a signed career on a live roster',
      });
      return;
    }
    if (career.controlledPlayerId !== receipt.controlledPlayerId) {
      context.addIssue({
        code: 'custom',
        path: ['receipt', 'controlledPlayerId'],
        message: 'the receipt must describe the controlled athlete',
      });
    }
    for (const key of HOOP_LEGACY_PLAYSTYLE_TENDENCY_KEYS) {
      const after = receipt.tendenciesAfter[key];
      if (after !== undefined && command.tendencies[key] !== after) {
        context.addIssue({
          code: 'custom',
          path: ['receipt', 'tendenciesAfter', key],
          message: 'a playstyle receipt must store the commanded values',
        });
      }
    }
    const player = playstylePlayerFactsOf(universe, career.controlledPlayerId);
    if (player === null) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'league'],
        message: 'the controlled athlete is missing from the live league',
      });
      return;
    }
    for (const key of HOOP_LEGACY_PLAYSTYLE_TENDENCY_KEYS) {
      const after = receipt.tendenciesAfter[key];
      if (after !== undefined && player.tendencies[key] !== after) {
        context.addIssue({
          code: 'custom',
          path: ['universe', 'league'],
          message: 'the stored tendencies must match the playstyle receipt',
        });
      }
    }
    if (player.overall !== undefined && player.overall !== receipt.overall) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'league'],
        message: 'a playstyle update cannot move the effective overall',
      });
    }
  });
export type HoopLegacyPlaystyleCommitInput = z.infer<typeof hoopLegacyPlaystyleCommitInputSchema>;

/** The receipt only records controls whose value actually changed. */
export function hoopLegacyPlaystyleChangeOf(input: {
  readonly current: Readonly<HoopLegacyPlaystyleTendencies>;
  readonly tendencies: Readonly<HoopLegacyPlaystyleTendencies>;
}): {
  readonly before: HoopLegacyPlaystyleTendencies;
  readonly after: HoopLegacyPlaystyleTendencies;
} {
  const before: HoopLegacyPlaystyleTendencies = {};
  const after: HoopLegacyPlaystyleTendencies = {};
  for (const key of HOOP_LEGACY_PLAYSTYLE_TENDENCY_KEYS) {
    const wanted = input.tendencies[key];
    if (wanted !== undefined && wanted !== input.current[key]) {
      before[key] = input.current[key];
      after[key] = wanted;
    }
  }
  return { before, after };
}
