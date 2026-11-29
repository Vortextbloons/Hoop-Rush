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
import { NBA_REGULAR_SEASON_GAMES_PER_TEAM, NBA_TEAM_COUNT } from './nba-league-format.ts';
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

export const HOOP_LEGACY_SEASON_FIXTURE_COUNT =
  (NBA_TEAM_COUNT * NBA_REGULAR_SEASON_GAMES_PER_TEAM) / 2;
export const HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM = 20;

/**
 * V1 uses the NBA's two-round, 30-team draft: 60 selections. The class is
 * deliberately larger so a genuine undrafted outcome exists for the controlled
 * prospect and the league still has undrafted players.
 */
export const HOOP_LEGACY_DRAFT_CLASS_SIZE = 75;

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
    heightInches: z.number().int().min(60).max(96),
    weightLbs: z.number().int().min(120).max(400),
    ratings: simulationRatingsSchema,
    tendencies: simulationTendenciesSchema.partial().optional(),
    playerId: playerIdSchema.optional(),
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
    heightInches: z.number().int().min(60).max(96).nullable(),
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
]);
export type HoopLegacyCareerPlacement = z.infer<typeof hoopLegacyCareerPlacementSchema>;

export const hoopLegacyCareerSchema = z
  .object({
    careerId: idSchema,
    controlledPlayerId: playerIdSchema,
    controlledPersonId: idSchema,
    controlledPlayerVersionId: playerVersionIdSchema,
    draftId: idSchema,
    status: z.enum(['awaiting-signing', 'active']),
    placement: hoopLegacyCareerPlacementSchema.nullable(),
    role: hoopLegacyCareerRoleSchema.nullable(),
    pendingOffers: z.array(hoopLegacyUndraftedOfferSchema).max(5),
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
    } else {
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

export const hoopLegacyLeagueAdditionSourceSchema = z.enum(['draft', 'undrafted-signing']);
export const hoopLegacyLeagueAdditionSchema = z
  .object({
    franchiseId: franchiseIdSchema,
    personId: idSchema,
    player: simulationPlayerSchema,
    source: hoopLegacyLeagueAdditionSourceSchema,
    draftPick: z.number().int().min(1).nullable(),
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

export const hoopLegacyLeagueSchema = z
  .object({
    version: z.literal(1),
    additions: z
      .array(hoopLegacyLeagueAdditionSchema)
      .max(HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM * NBA_TEAM_COUNT),
  })
  .strict();
export type HoopLegacyLeague = z.infer<typeof hoopLegacyLeagueSchema>;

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
    if (!universe.pinnedProfile.seasons.includes(universe.seasonKey)) {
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
    const additions = universe.league?.additions ?? [];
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

    const career = universe.career ?? null;
    if (career !== null) {
      if (universe.league === undefined) {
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
      const controlledAddition = additions.find(
        (addition) => addition.player.playerId === career.controlledPlayerId,
      );
      if (career.status === 'active') {
        if (controlledAddition === undefined) {
          context.addIssue({
            code: 'custom',
            path: ['career', 'controlledPlayerId'],
            message: 'an active career requires the controlled player on a live roster',
          });
        } else {
          if (placement !== null && controlledAddition.franchiseId !== placement.franchiseId) {
            context.addIssue({
              code: 'custom',
              path: ['league', 'additions'],
              message: 'the controlled player is assigned to a different franchise',
            });
          }
          if (
            controlledAddition.personId !== career.controlledPersonId ||
            controlledAddition.player.playerVersionId !== career.controlledPlayerVersionId
          ) {
            context.addIssue({
              code: 'custom',
              path: ['career'],
              message: 'career person and version ids must match the live roster addition',
            });
          }
        }
      } else if (controlledAddition !== undefined) {
        context.addIssue({
          code: 'custom',
          path: ['league', 'additions'],
          message: 'an unsigned career cannot already hold a live roster assignment',
        });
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
  .min(5)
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
    homeFranchiseId: franchiseIdSchema,
    awayFranchiseId: franchiseIdSchema,
    winnerFranchiseId: franchiseIdSchema,
    homePoints: z.number().int().nonnegative(),
    awayPoints: z.number().int().nonnegative(),
    overtimePeriods: z.number().int().min(0).max(8),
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

const hoopLegacyCareerCommandReceiptBaseSchema = z.object({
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
export type HoopLegacyCareerCommandReceipt =
  HoopLegacyStartCareerReceipt | HoopLegacyUndraftedSigningReceipt;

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
    const additions = universe.league?.additions ?? [];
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
    const additions = universe.league?.additions ?? [];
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
    const signedAdditions = additions.filter((addition) => addition.source === 'undrafted-signing');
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
  });
export type HoopLegacyUndraftedSigningCommitInput = z.infer<
  typeof hoopLegacyUndraftedSigningCommitInputSchema
>;
