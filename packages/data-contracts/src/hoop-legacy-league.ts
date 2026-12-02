import { z } from 'zod';
import { fullCourtAvailabilitySchema } from './full-court-league.ts';
import {
  HOOP_LEGACY_OFFSEASON_PLAN_CATALOG_VERSION,
  hoopLegacyOffseasonPlanSelectionSchema,
} from './hoop-legacy-offseason-plan.ts';
import {
  HOOP_LEGACY_CONTRACT_MAX_YEARS,
  HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
} from './hoop-legacy-constants.ts';
import { hoopLegacyPlayerTotalsSchema } from './hoop-legacy-totals.ts';
import {
  hoopLegacyDevelopmentCapsSchema,
  hoopLegacyOriginStoryProfileFactSchema,
  hoopLegacyRiseProfileFactSchema,
  hoopLegacyRiseRatingKeySchema,
} from './hoop-legacy-career-entry.ts';
import {
  HOOP_LEGACY_LEAGUE_SCHEMA_VERSION,
  HOOP_LEGACY_OFFSEASON_COMMAND_SCHEMA_VERSION,
  HOOP_LEGACY_SEASON_EDITION_SCHEMA_VERSION,
} from './hoop-legacy-versions.ts';
import {
  commandIdSchema,
  franchiseIdSchema,
  idSchema,
  playerIdSchema,
  seasonKeySchema,
} from './ids.ts';
import { playerVersionIdSchema } from './season-identity.ts';
import { NBA_TEAM_COUNT } from './nba-league-format.ts';
import {
  REQUIRED_RATING_KEYS,
  simulationPlayerSchema,
  simulationRatingsSchema,
} from './simulation.ts';

/** A basic V1 contract. The salary cap and bonuses are later milestones. */
export const hoopLegacyContractSchema = z
  .object({
    yearsRemaining: z.number().int().min(0).max(HOOP_LEGACY_CONTRACT_MAX_YEARS),
    annualSalary: z.number().int().nonnegative(),
  })
  .strict();
export type HoopLegacyContract = z.infer<typeof hoopLegacyContractSchema>;

export const hoopLegacyCareerRoleAssignmentSchema = z.enum([
  'starter',
  'rotation',
  'bench',
  'reserve',
]);
export const hoopLegacyCareerRoleSchema = z
  .object({
    assignment: hoopLegacyCareerRoleAssignmentSchema,
    minutesPerGame: z.number().min(0).max(48),
  })
  .strict();
export type HoopLegacyCareerRole = z.infer<typeof hoopLegacyCareerRoleSchema>;

export const HOOP_LEGACY_DEVELOPMENT_FOCUSES = [
  ...REQUIRED_RATING_KEYS,
  'scoring',
  'shooting',
  'playmaking',
  'defense',
  'rebounding',
  'athleticism',
] as const;
export const hoopLegacyDevelopmentFocusSchema = z.enum(HOOP_LEGACY_DEVELOPMENT_FOCUSES);
export type HoopLegacyDevelopmentFocus = z.infer<typeof hoopLegacyDevelopmentFocusSchema>;

export const hoopLegacyDevelopmentPlanSchema = z
  .object({ focus: hoopLegacyDevelopmentFocusSchema })
  .strict();
export type HoopLegacyDevelopmentPlan = z.infer<typeof hoopLegacyDevelopmentPlanSchema>;

export const hoopLegacyDevelopmentStateSchema = z
  .object({
    bankedPoints: z.number().int().nonnegative(),
    plan: hoopLegacyDevelopmentPlanSchema.nullable(),
  })
  .strict();
export type HoopLegacyDevelopmentState = z.infer<typeof hoopLegacyDevelopmentStateSchema>;

/**
 * The canonical live roster row after the first offseason. It owns current
 * ratings, age, contract, availability, and development state. Historical
 * editions live in season edition records, not here.
 */
export const hoopLegacyPlayerStateSchema = z
  .object({
    player: simulationPlayerSchema,
    personId: idSchema,
    age: z.number().int().min(18).max(60),
    contract: hoopLegacyContractSchema,
    potentialOverall: z.number().int().min(0).max(100).nullable(),
    /**
     * V1.5 per-attribute development caps. Optional so leagues saved before the
     * Rise builder still parse; an absent value means the overall ceiling is the
     * only growth limit, exactly as before.
     */
    developmentCaps: hoopLegacyDevelopmentCapsSchema.optional(),
    availability: fullCourtAvailabilitySchema.nullable(),
    development: hoopLegacyDevelopmentStateSchema,
  })
  .strict()
  .superRefine((state, context) => {
    if (state.availability !== null && state.availability.playerId !== state.player.playerId) {
      context.addIssue({
        code: 'custom',
        path: ['availability', 'playerId'],
        message: 'availability must belong to the roster player',
      });
    }
    if (state.potentialOverall !== null && state.potentialOverall < (state.player.overall ?? 0)) {
      context.addIssue({
        code: 'custom',
        path: ['potentialOverall'],
        message: 'a player ceiling cannot be below the current overall',
      });
    }
  });
export type HoopLegacyPlayerState = z.infer<typeof hoopLegacyPlayerStateSchema>;

export const hoopLegacyTeamStateSchema = z
  .object({
    franchiseId: franchiseIdSchema,
    roster: z
      .array(hoopLegacyPlayerStateSchema)
      .min(5)
      .max(HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM),
  })
  .strict()
  .superRefine((team, context) => {
    const ids = new Set<string>();
    for (const [index, player] of team.roster.entries()) {
      if (ids.has(player.player.playerId)) {
        context.addIssue({
          code: 'custom',
          path: ['roster', index, 'playerId'],
          message: `team repeats player ${player.player.playerId}`,
        });
      }
      ids.add(player.player.playerId);
    }
  });
export type HoopLegacyTeamState = z.infer<typeof hoopLegacyTeamStateSchema>;

/** Canonical league roster state. It becomes the sole live owner after turnover. */
export const hoopLegacyRosterLeagueSchema = z
  .object({
    version: z.literal(HOOP_LEGACY_LEAGUE_SCHEMA_VERSION),
    teams: z.array(hoopLegacyTeamStateSchema).length(NBA_TEAM_COUNT),
    freeAgents: z
      .array(hoopLegacyPlayerStateSchema)
      .max(HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM * NBA_TEAM_COUNT),
  })
  .strict()
  .superRefine((league, context) => {
    const franchiseIds = new Set<string>();
    const playerIds = new Set<string>();
    const personIds = new Set<string>();
    for (const [teamIndex, team] of league.teams.entries()) {
      if (franchiseIds.has(team.franchiseId)) {
        context.addIssue({
          code: 'custom',
          path: ['teams', teamIndex, 'franchiseId'],
          message: `league repeats franchise ${team.franchiseId}`,
        });
      }
      franchiseIds.add(team.franchiseId);
      for (const [playerIndex, player] of team.roster.entries()) {
        if (playerIds.has(player.player.playerId)) {
          context.addIssue({
            code: 'custom',
            path: ['teams', teamIndex, 'roster', playerIndex],
            message: `league repeats player ${player.player.playerId}`,
          });
        }
        playerIds.add(player.player.playerId);
        if (personIds.has(player.personId)) {
          context.addIssue({
            code: 'custom',
            path: ['teams', teamIndex, 'roster', playerIndex, 'personId'],
            message: `league repeats person ${player.personId}`,
          });
        }
        personIds.add(player.personId);
      }
    }
    for (const [index, player] of league.freeAgents.entries()) {
      if (playerIds.has(player.player.playerId)) {
        context.addIssue({
          code: 'custom',
          path: ['freeAgents', index],
          message: `free agency repeats rostered player ${player.player.playerId}`,
        });
      }
      playerIds.add(player.player.playerId);
    }
  });
export type HoopLegacyRosterLeague = z.infer<typeof hoopLegacyRosterLeagueSchema>;

export const hoopLegacyLeagueAdditionSourceSchema = z.enum(['draft', 'undrafted-signing']);
export const hoopLegacyLeagueAdditionSchema = z
  .object({
    franchiseId: franchiseIdSchema,
    personId: idSchema,
    player: simulationPlayerSchema,
    source: hoopLegacyLeagueAdditionSourceSchema,
    draftPick: z.number().int().min(1).nullable(),
    /**
     * V1.5 Rise caps recorded with the prospect. Optional so universes saved
     * before the Rise builder still parse.
     */
    developmentCaps: hoopLegacyDevelopmentCapsSchema.optional(),
    /** Rise path facts kept with the drafted rookie for the dossier and growth. */
    riseProfile: hoopLegacyRiseProfileFactSchema.optional(),
    /** Origin Stories starting breakers kept with the drafted rookie. */
    originStoryProfile: hoopLegacyOriginStoryProfileFactSchema.optional(),
  })
  .strict()
  .superRefine((addition, context) => {
    if (addition.player.playerVersionId === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['player', 'playerVersionId'],
        message: 'a league addition needs a stable player version id',
      });
    }
    if ((addition.source === 'draft') !== (addition.draftPick !== null)) {
      context.addIssue({
        code: 'custom',
        path: ['draftPick'],
        message: 'only drafted additions carry a draft pick',
      });
    }
  });
export type HoopLegacyLeagueAddition = z.infer<typeof hoopLegacyLeagueAdditionSchema>;

/** v1 keeps the shipped first-season overlay; v2 is the canonical live league. */
export const hoopLegacyLeagueSchema = z.discriminatedUnion('version', [
  z
    .object({
      version: z.literal(1),
      additions: z
        .array(hoopLegacyLeagueAdditionSchema)
        .max(HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM * NBA_TEAM_COUNT),
    })
    .strict(),
  hoopLegacyRosterLeagueSchema,
]);
export type HoopLegacyLeague = z.infer<typeof hoopLegacyLeagueSchema>;

export type HoopLegacyRosterTeam = z.infer<typeof hoopLegacyTeamStateSchema>;

export const hoopLegacyRosterMoveKindSchema = z.enum([
  'trade',
  'waiver',
  'roster-cut',
  'contract-expired',
  'retired',
  'rookie-signed',
  'free-agent-signed',
  're-signed',
]);
export type HoopLegacyRosterMoveKind = z.infer<typeof hoopLegacyRosterMoveKindSchema>;

export const hoopLegacyRosterMoveRecordSchema = z
  .object({
    seasonKey: seasonKeySchema,
    kind: hoopLegacyRosterMoveKindSchema,
    playerId: playerIdSchema,
    personId: idSchema,
    fromFranchiseId: franchiseIdSchema.nullable(),
    toFranchiseId: franchiseIdSchema.nullable(),
    contract: hoopLegacyContractSchema.nullable(),
    reason: z.string().min(1).max(64).nullable(),
  })
  .strict();
export type HoopLegacyRosterMoveRecord = z.infer<typeof hoopLegacyRosterMoveRecordSchema>;

export const hoopLegacyPlayerEditionSchema = z
  .object({
    seasonKey: seasonKeySchema,
    franchiseId: franchiseIdSchema,
    playerId: playerIdSchema,
    personId: idSchema,
    playerVersionId: playerVersionIdSchema.optional(),
    age: z.number().int().min(0).max(99),
    overall: z.number().int().min(0).max(100),
    ratings: simulationRatingsSchema,
    regularSeason: hoopLegacyPlayerTotalsSchema,
    playoffs: hoopLegacyPlayerTotalsSchema.optional(),
  })
  .strict();
export type HoopLegacyPlayerEdition = z.infer<typeof hoopLegacyPlayerEditionSchema>;

export const hoopLegacyRookieRecordSchema = z
  .object({
    playerId: playerIdSchema,
    displayName: z.string().min(1).max(96),
    overall: z.number().int().min(0).max(100),
    potentialOverall: z.number().int().min(0).max(100),
    age: z.number().int().min(18).max(60),
  })
  .strict();
export type HoopLegacyRookieRecord = z.infer<typeof hoopLegacyRookieRecordSchema>;

export const hoopLegacyRetirementRecordSchema = z
  .object({
    playerId: playerIdSchema,
    personId: idSchema,
    franchiseId: franchiseIdSchema,
    age: z.number().int().min(0).max(99),
    overall: z.number().int().min(0).max(100),
    reason: z.enum(['natural', 'voluntary']),
    seasonKey: seasonKeySchema,
    contract: hoopLegacyContractSchema,
  })
  .strict();
export type HoopLegacyRetirementRecord = z.infer<typeof hoopLegacyRetirementRecordSchema>;

export const hoopLegacyTrainingCampSkillSchema = z
  .object({
    rating: hoopLegacyRiseRatingKeySchema,
    before: z.number().int().min(0).max(100),
    after: z.number().int().min(0).max(100),
    cap: z.number().int().min(0).max(100),
    headroomBefore: z.number().int().min(0).max(100),
  })
  .strict();
export type HoopLegacyTrainingCampSkill = z.infer<typeof hoopLegacyTrainingCampSkillSchema>;

export const hoopLegacyTrainingCampRatingChangeSchema = z
  .object({
    rating: hoopLegacyRiseRatingKeySchema,
    before: z.number().int().min(0).max(100),
    after: z.number().int().min(0).max(100),
  })
  .strict();
export type HoopLegacyTrainingCampRatingChange = z.infer<
  typeof hoopLegacyTrainingCampRatingChangeSchema
>;

/**
 * The saved result of the controlled athlete's offseason plan. The completed
 * season's edition carries it so the camp reveal and every later read replay
 * the same actual changes, health state, and role context.
 */
export const hoopLegacyTrainingCampOutcomeSchema = z
  .object({
    catalogVersion: z.literal(HOOP_LEGACY_OFFSEASON_PLAN_CATALOG_VERSION),
    plan: hoopLegacyOffseasonPlanSelectionSchema,
    targetedSkills: z.array(hoopLegacyTrainingCampSkillSchema),
    ratingChanges: z.array(hoopLegacyTrainingCampRatingChangeSchema),
    overallBefore: z.number().int().min(0).max(100),
    overallAfter: z.number().int().min(0).max(100),
    ageBefore: z.number().int().min(0).max(99),
    ageAfter: z.number().int().min(0).max(99),
    development: z
      .object({
        pointsEarned: z.number().int().nonnegative(),
        pointsSpent: z.number().int().nonnegative(),
        pointsRemaining: z.number().int().nonnegative(),
      })
      .strict(),
    healthBefore: fullCourtAvailabilitySchema,
    healthAfter: fullCourtAvailabilitySchema,
    recoveryDays: z.number().int().nonnegative(),
    roleBefore: hoopLegacyCareerRoleSchema.nullable(),
    roleAfter: hoopLegacyCareerRoleSchema.nullable(),
    team: z
      .object({
        franchiseId: franchiseIdSchema.nullable(),
        depthRank: z.number().int().min(1).nullable(),
        playersAheadAtPosition: z.number().int().nonnegative(),
      })
      .strict(),
    rationale: z.string().min(1).max(512),
    tradeoff: z.string().min(1).max(512),
  })
  .strict()
  .superRefine((outcome, context) => {
    const targeted = new Set<string>();
    for (const [index, skill] of outcome.targetedSkills.entries()) {
      if (targeted.has(skill.rating)) {
        context.addIssue({
          code: 'custom',
          path: ['targetedSkills', index, 'rating'],
          message: `the training camp repeats ${skill.rating}`,
        });
      }
      targeted.add(skill.rating);
    }
    const changed = new Set<string>();
    for (const [index, change] of outcome.ratingChanges.entries()) {
      if (changed.has(change.rating)) {
        context.addIssue({
          code: 'custom',
          path: ['ratingChanges', index, 'rating'],
          message: `the training camp repeats the change for ${change.rating}`,
        });
      }
      changed.add(change.rating);
    }
    if (outcome.team.franchiseId === null && outcome.team.depthRank !== null) {
      context.addIssue({
        code: 'custom',
        path: ['team', 'depthRank'],
        message: 'a player without a team has no depth rank',
      });
    }
  });
export type HoopLegacyTrainingCampOutcome = z.infer<typeof hoopLegacyTrainingCampOutcomeSchema>;

/**
 * Immutable completed-season archive. It keeps the per-player editions, the
 * auditable movement log, and the rookies/retirements for that season while the
 * historical game facts remain in the game stores.
 */
export const hoopLegacySeasonEditionSchema = z
  .object({
    schemaVersion: z.literal(HOOP_LEGACY_SEASON_EDITION_SCHEMA_VERSION),
    editionId: idSchema,
    universeId: idSchema,
    seasonKey: seasonKeySchema,
    seasonNumber: z.number().int().min(1),
    nextSeasonKey: seasonKeySchema,
    completedAtIso: z.iso.datetime(),
    summaryId: idSchema,
    championFranchiseId: franchiseIdSchema,
    runnerUpFranchiseId: franchiseIdSchema,
    editions: z.array(hoopLegacyPlayerEditionSchema).min(1),
    moves: z.array(hoopLegacyRosterMoveRecordSchema),
    rookies: z.array(hoopLegacyRookieRecordSchema),
    retirements: z.array(hoopLegacyRetirementRecordSchema),
    freeAgentIds: z.array(playerIdSchema),
    /**
     * The controlled athlete's applied offseason plan and actual training-camp
     * result. Optional so editions saved before the plan catalog still parse.
     */
    trainingCamp: hoopLegacyTrainingCampOutcomeSchema.nullable().optional(),
  })
  .strict()
  .superRefine((edition, context) => {
    if (edition.nextSeasonKey === edition.seasonKey) {
      context.addIssue({
        code: 'custom',
        path: ['nextSeasonKey'],
        message: 'a completed season must advance to a different season',
      });
    }
    const ids = new Set<string>();
    for (const [index, player] of edition.editions.entries()) {
      if (ids.has(player.playerId)) {
        context.addIssue({
          code: 'custom',
          path: ['editions', index, 'playerId'],
          message: `season edition repeats player ${player.playerId}`,
        });
      }
      ids.add(player.playerId);
      if (player.seasonKey !== edition.seasonKey) {
        context.addIssue({
          code: 'custom',
          path: ['editions', index, 'seasonKey'],
          message: 'a player edition must belong to the completed season',
        });
      }
    }
    for (const [index, retirement] of edition.retirements.entries()) {
      if (retirement.seasonKey !== edition.seasonKey) {
        context.addIssue({
          code: 'custom',
          path: ['retirements', index, 'seasonKey'],
          message: 'a retirement must belong to the completed season',
        });
      }
    }
  });
export type HoopLegacySeasonEdition = z.infer<typeof hoopLegacySeasonEditionSchema>;

export const hoopLegacyCareerContractChoiceSchema = z.enum(['re-sign', 'test-free-agency']);
export type HoopLegacyCareerContractChoice = z.infer<typeof hoopLegacyCareerContractChoiceSchema>;

export const hoopLegacyOffseasonCareerChoiceSchema = z
  .object({
    voluntaryRetirement: z.boolean(),
    developmentPlan: hoopLegacyDevelopmentPlanSchema.nullable(),
    /** V1.5 named summer plan; omitted keeps the legacy development behavior. */
    plan: hoopLegacyOffseasonPlanSelectionSchema.nullable().optional(),
    manualUpgrade: z
      .object({
        focus: hoopLegacyDevelopmentFocusSchema,
        points: z.number().int().min(0).max(12),
      })
      .strict()
      .nullable(),
    contractChoice: hoopLegacyCareerContractChoiceSchema.nullable(),
  })
  .strict();
export type HoopLegacyOffseasonCareerChoice = z.infer<typeof hoopLegacyOffseasonCareerChoiceSchema>;

export const hoopLegacyTradeRequestSchema = z
  .object({
    firstFranchiseId: franchiseIdSchema,
    secondFranchiseId: franchiseIdSchema,
    firstPlayerIds: z.array(playerIdSchema),
    secondPlayerIds: z.array(playerIdSchema),
  })
  .strict();
export type HoopLegacyTradeRequest = z.infer<typeof hoopLegacyTradeRequestSchema>;

export const hoopLegacyWaiverRequestSchema = z
  .object({
    franchiseId: franchiseIdSchema,
    playerId: playerIdSchema,
  })
  .strict();
export type HoopLegacyWaiverRequest = z.infer<typeof hoopLegacyWaiverRequestSchema>;

export const hoopLegacyOffseasonCommandSchema = z
  .object({
    schemaVersion: z.literal(HOOP_LEGACY_OFFSEASON_COMMAND_SCHEMA_VERSION),
    universeId: idSchema,
    /** Revision of the completed season checkpoint the command was issued against. */
    expectedRevision: z.number().int().nonnegative(),
    expectedSeasonKey: seasonKeySchema,
    commandId: commandIdSchema,
    committedAtIso: z.iso.datetime(),
    career: hoopLegacyOffseasonCareerChoiceSchema.nullable(),
    trades: z.array(hoopLegacyTradeRequestSchema).max(30),
    waivers: z.array(hoopLegacyWaiverRequestSchema).max(30),
  })
  .strict();
export type HoopLegacyOffseasonCommand = z.infer<typeof hoopLegacyOffseasonCommandSchema>;

export const hoopLegacyOffseasonReceiptSchema = z
  .object({
    commandId: commandIdSchema,
    universeId: idSchema,
    revisionBefore: z.number().int().nonnegative(),
    revisionAfter: z.number().int().positive(),
    completedSeasonKey: seasonKeySchema,
    nextSeasonKey: seasonKeySchema,
    editionId: idSchema,
    summaryId: idSchema,
    championFranchiseId: franchiseIdSchema,
    careerOutcome: z.enum(['active', 'free-agent', 'retired']).nullable(),
    movedPlayerIds: z.array(playerIdSchema),
    retiredPlayerIds: z.array(playerIdSchema),
    rookiePlayerIds: z.array(playerIdSchema),
    committedAtIso: z.iso.datetime(),
  })
  .strict()
  .superRefine((receipt, context) => {
    if (receipt.revisionAfter !== receipt.revisionBefore + 1) {
      context.addIssue({
        code: 'custom',
        path: ['revisionAfter'],
        message: 'an offseason must advance one revision',
      });
    }
    if (receipt.nextSeasonKey === receipt.completedSeasonKey) {
      context.addIssue({
        code: 'custom',
        path: ['nextSeasonKey'],
        message: 'an offseason must advance the season key',
      });
    }
  });
export type HoopLegacyOffseasonReceipt = z.infer<typeof hoopLegacyOffseasonReceiptSchema>;
