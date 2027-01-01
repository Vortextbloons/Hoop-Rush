import { z } from 'zod';
import { franchiseIdSchema, playerIdSchema, seasonKeySchema } from './ids.ts';
import { positionSchema, positionUnionSchema } from './positions.ts';
import { leaguePlayoffFinishSchema } from './league-playoffs.ts';
import { progressionTrajectorySchema } from './player-progression.ts';
import { offseasonContractTypeSchema } from './offseason.ts';
import { REQUIRED_RATING_KEYS, REQUIRED_TENDENCY_KEYS, simulationRatingsSchema, simulationTendenciesSchema } from './simulation.ts';
import { universeContractOptionTypeSchema } from './universe-player.ts';
import { universeSettingsSchema } from './universe-settings.ts';
import { REBUILD_RUSH_SCENARIO_IDS, _nonnegativeInt, _shortName } from './universe-core.ts';

export const REBUILD_RUSH_GRADES = ['S+', 'S', 'A', 'B', 'C', 'D', 'F'] as const;
export const rebuildRushGradeSchema = z.enum(REBUILD_RUSH_GRADES);
export type RebuildRushGrade = z.infer<typeof rebuildRushGradeSchema>;

const hexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .max(7);

/** Reusable player archetype templates implemented by the engine library. */
export const REBUILD_RUSH_PLAYER_TEMPLATES = [
  'tryout-bum',
  'aging-max-veteran',
  'aging-overpaid-starter',
  'aging-overpaid-role-player',
  'young-rotation-flyer',
  'young-minimum-flyer',
  'undersized-star',
  'undersized-sniper',
  'undersized-creator',
  'undersized-chaser',
  'undersized-forward',
  'undersized-big',
] as const;
export const rebuildRushPlayerTemplateSchema = z.enum(REBUILD_RUSH_PLAYER_TEMPLATES);
export type RebuildRushPlayerTemplate = z.infer<typeof rebuildRushPlayerTemplateSchema>;

const ratingOverrideShape = Object.fromEntries(
  REQUIRED_RATING_KEYS.map((key) => [key, z.number().int().min(20).max(99).optional()]),
) as Record<(typeof REQUIRED_RATING_KEYS)[number], z.ZodOptional<z.ZodNumber>>;
export const rebuildRushRatingOverridesSchema = z.object(ratingOverrideShape).strict();
export type RebuildRushRatingOverrides = z.infer<typeof rebuildRushRatingOverridesSchema>;

const tendencyOverrideShape = Object.fromEntries(
  REQUIRED_TENDENCY_KEYS.map((key) => [key, z.number().min(0).max(100).optional()]),
) as Record<(typeof REQUIRED_TENDENCY_KEYS)[number], z.ZodOptional<z.ZodNumber>>;
export const rebuildRushTendencyOverridesSchema = z.object(tendencyOverrideShape).strict();
export type RebuildRushTendencyOverrides = z.infer<typeof rebuildRushTendencyOverridesSchema>;

export const rebuildRushPlayerAppearanceSchema = z
  .object({
    skinTone: z.enum(['light', 'medium', 'tan', 'brown', 'deep']).optional(),
    hairColor: z.enum(['black', 'dark-brown', 'brown', 'blonde', 'red', 'gray']).optional(),
    hairStyle: z.enum(['short-fade', 'buzz-cut', 'locs', 'braids', 'curls', 'afro', 'swept-back', 'bald', 'waves']).optional(),
    faceGear: z.enum(['none', 'terry-headband', 'ninja-headband', 'rec-spec-goggles', 'tinted-shades', 'nose-tape', 'earring']).optional(),
    build: z.enum(['guard', 'wing', 'big']).optional(),
    region: z.enum(['north-american', 'african', 'european', 'mediterranean', 'latino', 'east-asian', 'pacific-islander']).optional(),
  })
  .strict();
export type RebuildRushPlayerAppearance = z.infer<typeof rebuildRushPlayerAppearanceSchema>;

export const rebuildRushPlayerContractSchema = z.object({
  salaryDollars: _nonnegativeInt,
  yearsRemaining: z.number().int().min(1).max(5),
  optionType: universeContractOptionTypeSchema,
  rookieScale: z.boolean(),
  birdRights: z.boolean(),
  contractType: offseasonContractTypeSchema.optional(),
  noTradeClause: z.boolean().optional(),
});
export type RebuildRushPlayerContract = z.infer<typeof rebuildRushPlayerContractSchema>;

const contentPlayerRefSchema = z
  .string()
  .min(1)
  .max(32)
  .regex(/^[a-z0-9][a-z0-9-]*$/);

const contentPlayerIdSchema = z
  .string()
  .min(1)
  .max(32)
  .regex(/^[a-z0-9][a-z0-9-]*$/);

function validatePlayablePositions(
  player: { readonly position: string; readonly playablePositions: readonly string[] },
  ctx: z.RefinementCtx,
): void {
  if (!player.playablePositions.includes(player.position)) {
    ctx.addIssue({ code: 'custom', path: ['playablePositions'], message: 'playablePositions must include the primary position' });
  }
  if (new Set(player.playablePositions).size !== player.playablePositions.length) {
    ctx.addIssue({ code: 'custom', path: ['playablePositions'], message: 'playablePositions cannot repeat' });
  }
}

const customPlayerShape = {
  /** Stable content id, unique within the scenario (also used in condition references). */
  id: contentPlayerIdSchema,
  displayName: _shortName,
  nickname: z.string().min(1).max(64).nullable().optional(),
  position: positionSchema,
  playablePositions: z.array(positionSchema).min(1).max(5),
  heightInches: z.number().int().min(60).max(96),
  weightLbs: z.number().int().min(120).max(400),
  age: z.number().int().min(18).max(45),
  template: rebuildRushPlayerTemplateSchema,
  /** When set, detailed ratings are shifted so the derived summary matches this target. */
  overallTarget: z.number().int().min(20).max(100).optional(),
  ratings: rebuildRushRatingOverridesSchema.optional(),
  tendencies: rebuildRushTendencyOverridesSchema.optional(),
  potentialOverall: z.number().int().min(20).max(99).optional(),
  trajectory: progressionTrajectorySchema.optional(),
  contract: rebuildRushPlayerContractSchema,
  isBadContract: z.boolean().optional(),
  origin: z.string().min(1).max(160),
  bio: z.string().min(1).max(420),
  personality: z.string().min(1).max(160),
  appearance: rebuildRushPlayerAppearanceSchema.optional(),
  /** Optional scenario group / identity metadata (e.g. a protected group). */
  group: contentPlayerRefSchema.optional(),
  scenarioIdentity: contentPlayerRefSchema.optional(),
} as const;

/** Fully authored fictional player. */
export const rebuildRushPlayerDefinitionSchema = z.object(customPlayerShape).superRefine(validatePlayablePositions);
export type RebuildRushPlayerDefinition = z.infer<typeof rebuildRushPlayerDefinitionSchema>;

export const REBUILD_RUSH_PLAYER_PLACEMENTS = ['move', 'copy', 'replace', 'clone'] as const;
export const rebuildRushPlayerPlacementSchema = z.enum(REBUILD_RUSH_PLAYER_PLACEMENTS);
export type RebuildRushPlayerPlacement = z.infer<typeof rebuildRushPlayerPlacementSchema>;

/** Historical or contemporary catalog import with optional authored overrides. */
export const rebuildRushSourcePlayerDefinitionSchema = z
  .object({
    id: contentPlayerIdSchema,
    source: z.enum(['historical', 'current']),
    sourcePlayerId: z.string().min(1).max(64),
    sourceSeasonKey: seasonKeySchema,
    sourceTeamId: franchiseIdSchema.optional(),
    placement: rebuildRushPlayerPlacementSchema.default('copy'),
    displayName: _shortName,
    position: positionSchema,
    playablePositions: z.array(positionSchema).min(1).max(5),
    age: z.number().int().min(18).max(45).optional(),
    heightInches: z.number().int().min(60).max(96).optional(),
    weightLbs: z.number().int().min(120).max(400).optional(),
    /** Displayed overall on the calibrated scale; also the calibration target when it differs from the catalog. */
    overallTarget: z.number().int().min(20).max(100),
    ratings: rebuildRushRatingOverridesSchema.optional(),
    tendencies: rebuildRushTendencyOverridesSchema.optional(),
    potentialOverall: z.number().int().min(20).max(99).optional(),
    trajectory: progressionTrajectorySchema.optional(),
    contract: rebuildRushPlayerContractSchema.optional(),
    durabilityRating: z.number().int().min(20).max(99).optional(),
    isBadContract: z.boolean().optional(),
    nickname: z.string().min(1).max(64).nullable().optional(),
    origin: z.string().min(1).max(160).optional(),
    bio: z.string().min(1).max(420).optional(),
    personality: z.string().min(1).max(160).optional(),
    appearance: rebuildRushPlayerAppearanceSchema.optional(),
    group: contentPlayerRefSchema.optional(),
    scenarioIdentity: contentPlayerRefSchema.optional(),
  })
  .superRefine(validatePlayablePositions);
export type RebuildRushSourcePlayerDefinition = z.infer<typeof rebuildRushSourcePlayerDefinitionSchema>;

/** Existing catalog player rebuilt with a full authored override set. */
export const rebuildRushModifiedPlayerDefinitionSchema = z
  .object({
    ...customPlayerShape,
    source: z.literal('modified'),
    sourcePlayerId: z.string().min(1).max(64),
    sourceSeasonKey: seasonKeySchema,
    sourceTeamId: franchiseIdSchema.optional(),
    placement: rebuildRushPlayerPlacementSchema.default('copy'),
  })
  .superRefine(validatePlayablePositions);
export type RebuildRushModifiedPlayerDefinition = z.infer<typeof rebuildRushModifiedPlayerDefinitionSchema>;

export const rebuildRushRosterPlayerDefinitionSchema = z.union([
  rebuildRushModifiedPlayerDefinitionSchema,
  rebuildRushSourcePlayerDefinitionSchema,
  rebuildRushPlayerDefinitionSchema,
]);
export type RebuildRushRosterPlayerDefinition = z.infer<typeof rebuildRushRosterPlayerDefinitionSchema>;

export const rebuildRushPickObligationSchema = z.object({
  kind: z.enum(['pick', 'swap', 'remove']),
  draftYear: z.number().int().min(1900).max(2100),
  round: z.union([z.literal(1), z.literal(2)]),
  originalTeamId: franchiseIdSchema.optional(),
  ownerTeamId: franchiseIdSchema.optional(),
  counterpartyTeamId: franchiseIdSchema.optional(),
  protection: z.enum(['unprotected', 'top-3', 'lottery']).optional(),
  note: z.string().min(1).max(240),
});
export type RebuildRushPickObligation = z.infer<typeof rebuildRushPickObligationSchema>;

const playerRefSchema = contentPlayerRefSchema;

/**
 * Declarative, reusable objective/bonus conditions. The engine owns one
 * evaluator per condition type; scenario definitions only choose and
 * parameterize them.
 */
export const rebuildRushConditionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('season-wins'), wins: z.number().int().min(1).max(82) }),
  z.object({ type: z.literal('make-playoffs') }),
  z.object({ type: z.literal('win-playoff-series'), count: z.number().int().min(1).max(16) }),
  z.object({ type: z.literal('reach-conference-finals') }),
  z.object({ type: z.literal('retain-original-player') }),
  z.object({ type: z.literal('drafted-player-overall'), overall: z.number().int().min(40).max(99) }),
  z.object({ type: z.literal('season-below-luxury-tax') }),
  z.object({ type: z.literal('season-winning-record') }),
  z.object({
    type: z.literal('own-first-round-picks'),
    count: z.number().int().min(1).max(10),
    withinYears: z.number().int().min(1).max(10),
  }),
  z.object({ type: z.literal('playoff-series-below-tax'), count: z.number().int().min(1).max(8) }),
  z.object({ type: z.literal('never-trade-first-round-pick') }),
  z.object({ type: z.literal('trade-original-bad-contract-clean'), count: z.number().int().min(1).max(8) }),
  z.object({ type: z.literal('season-wins-below-cap'), wins: z.number().int().min(1).max(82) }),
  z.object({ type: z.literal('season-rebounding-rank'), rank: z.number().int().min(1).max(30) }),
  z.object({ type: z.literal('retain-player'), playerId: playerRefSchema }),
  z.object({
    type: z.literal('player-ppg'),
    playerId: playerRefSchema,
    ppg: z.number().min(1).max(50),
    minGames: z.number().int().min(1).max(82),
    minMpg: z.number().min(0).max(48),
  }),
  z.object({
    type: z.literal('playoff-series-win-original-position'),
    positions: z.array(positionSchema).min(1).max(5),
    count: z.number().int().min(1).max(12),
    minMinutes: z.number().min(1).max(48),
  }),
  z.object({
    type: z.literal('playoff-series-win-player-minutes'),
    playerId: playerRefSchema,
    minGames: z.number().int().min(1).max(7),
    minMpg: z.number().min(0).max(48),
  }),
  z.object({
    type: z.literal('single-game-stat'),
    playerId: playerRefSchema.optional(),
    group: playerRefSchema.optional(),
    stat: z.enum(['points', 'rebounds', 'assists']),
    min: z.number().int().min(1).max(120),
  }),
  z.object({
    type: z.literal('player-double-double'),
    playerId: playerRefSchema.optional(),
    group: playerRefSchema.optional(),
    count: z.number().int().min(1).max(82),
  }),
  z.object({ type: z.literal('win-championship-with-player'), playerId: playerRefSchema }),
  z.object({ type: z.literal('win-championship-with-group'), group: playerRefSchema, minCount: z.number().int().min(1).max(15) }),
  z.object({
    type: z.literal('group-player-ppg'),
    group: playerRefSchema,
    minCount: z.number().int().min(1).max(15),
    ppg: z.number().min(1).max(50),
    minGames: z.number().int().min(1).max(82),
    minMpg: z.number().min(0).max(48).optional(),
  }),
  z.object({
    type: z.literal('player-award'),
    playerId: playerRefSchema.optional(),
    group: playerRefSchema.optional(),
    teamScope: z.literal('user').optional(),
    awardId: z.enum([
      'mvp',
      'finals-mvp',
      'dpoy',
      'rookie-of-the-year',
      'sixth-man',
      'most-improved',
      'all-nba-first',
      'all-nba-second',
      'all-nba-third',
      'all-star',
    ]),
  }),
  z.object({
    type: z.literal('player-leads-league'),
    playerId: playerRefSchema.optional(),
    group: playerRefSchema.optional(),
    category: z.enum(['points', 'rebounds', 'assists']),
  }),
  z.object({ type: z.literal('rival-regular-season-wins'), rivalTeamId: franchiseIdSchema, count: z.number().int().min(1).max(200) }),
  z.object({ type: z.literal('finish-above-rival'), rivalTeamId: franchiseIdSchema }),
  z.object({ type: z.literal('beat-rival-by-margin'), rivalTeamId: franchiseIdSchema, margin: z.number().int().min(1).max(100) }),
  z.object({ type: z.literal('sweep-rival'), rivalTeamId: franchiseIdSchema, minWins: z.number().int().min(1).max(10).optional() }),
  z.object({ type: z.literal('rival-playoff-eliminations'), rivalTeamId: franchiseIdSchema, count: z.number().int().min(1).max(20) }),
  z.object({ type: z.literal('own-first-round-picks-single-draft'), count: z.number().int().min(1).max(10) }),
  z.object({ type: z.literal('cap-space-at-least'), dollars: _nonnegativeInt }),
  z.object({ type: z.literal('legal-roster') }),
  z.object({
    type: z.literal('developed-players-overall'),
    count: z.number().int().min(1).max(30),
    maxAcquiredOverall: z.number().int().min(20).max(99),
    targetOverall: z.number().int().min(40).max(99),
  }),
  z.object({
    type: z.literal('drafted-players-overall-count'),
    count: z.number().int().min(1).max(20),
    overall: z.number().int().min(40).max(99),
    round: z.union([z.literal(1), z.literal(2)]).optional(),
  }),
  z.object({ type: z.literal('cumulative-regular-season-wins'), wins: z.number().int().min(1).max(3000) }),
  z.object({ type: z.literal('win-championship-with-drafted-starters'), count: z.number().int().min(1).max(5) }),
  z.object({ type: z.literal('retain-group'), group: playerRefSchema, minCount: z.number().int().min(1).max(15) }),
]);
export type RebuildRushCondition = z.infer<typeof rebuildRushConditionSchema>;

const restrictionIdSchema = z
  .string()
  .min(1)
  .max(48)
  .regex(/^[a-z0-9][a-z0-9-]*$/);

const restrictionBaseShape = {
  id: restrictionIdSchema,
  label: z.string().min(1).max(96).optional(),
  description: z.string().min(1).max(280).optional(),
} as const;

export const REBUILD_RUSH_TRANSACTION_TYPES = ['trade', 'signing', 'waiver', 'extension'] as const;
export const rebuildRushTransactionTypeSchema = z.enum(REBUILD_RUSH_TRANSACTION_TYPES);
export type RebuildRushTransactionType = z.infer<typeof rebuildRushTransactionTypeSchema>;

/**
 * Declarative house rules. The engine's shared restriction evaluator owns
 * enforcement across manual commands, trade search, free agency, waivers,
 * the draft and every delegated/automated roster decision.
 */
export const rebuildRushRestrictionDefinitionSchema = z.discriminatedUnion('type', [
  z.object({ ...restrictionBaseShape, type: z.literal('protect-player'), playerId: playerRefSchema }),
  z.object({ ...restrictionBaseShape, type: z.literal('retain-group'), group: playerRefSchema, minCount: z.number().int().min(1).max(15) }),
  z.object({ ...restrictionBaseShape, type: z.literal('mandatory-starter'), playerId: playerRefSchema }),
  z.object({
    ...restrictionBaseShape,
    type: z.literal('minimum-minutes'),
    playerId: playerRefSchema,
    minutes: z.number().int().min(1).max(48),
  }),
  z.object({
    ...restrictionBaseShape,
    type: z.literal('trade-limit'),
    count: z.number().int().min(0).max(50),
    period: z.enum(['season', 'challenge']),
  }),
  z.object({ ...restrictionBaseShape, type: z.literal('block-trading-partner'), teamId: franchiseIdSchema }),
  z.object({
    ...restrictionBaseShape,
    type: z.literal('protect-draft-picks'),
    round: z.union([z.literal(1), z.literal(2)]),
    scope: z.enum(['own', 'all']),
  }),
  z.object({
    ...restrictionBaseShape,
    type: z.literal('acquisition-age-limit'),
    minAge: z.number().int().min(18).max(45).optional(),
    maxAge: z.number().int().min(18).max(45).optional(),
  }),
  z.object({
    ...restrictionBaseShape,
    type: z.literal('acquisition-overall-limit'),
    minOverall: z.number().int().min(20).max(99).optional(),
    maxOverall: z.number().int().min(20).max(99).optional(),
  }),
  z.object({
    ...restrictionBaseShape,
    type: z.literal('contract-limit'),
    maxSalaryDollars: _nonnegativeInt,
    appliesTo: z.enum(['external-signings', 'all-acquisitions']).optional(),
  }),
  z.object({ ...restrictionBaseShape, type: z.literal('waiver-restriction'), maxSalaryDollars: _nonnegativeInt }),
  z.object({
    ...restrictionBaseShape,
    type: z.literal('minimum-tenure'),
    seasons: z.number().int().min(1).max(10),
    draftedOnly: z.boolean().optional(),
  }),
  z.object({ ...restrictionBaseShape, type: z.literal('disable-transaction-type'), transactionType: rebuildRushTransactionTypeSchema }),
]);
export type RebuildRushRestrictionDefinition = z.infer<typeof rebuildRushRestrictionDefinitionSchema>;

export const rebuildRushOpponentDefinitionSchema = z.object({
  teamId: franchiseIdSchema,
  rosterMode: z.enum(['augment', 'replace']).default('augment'),
  roster: z.object({ players: z.array(rebuildRushRosterPlayerDefinitionSchema).min(1).max(15) }).strict(),
});
export type RebuildRushOpponentDefinition = z.infer<typeof rebuildRushOpponentDefinitionSchema>;

export const REBUILD_RUSH_LENGTH_CLASSES = ['quick-hit', 'sprint', 'rebuild', 'project', 'dynasty', 'epic'] as const;
export const rebuildRushLengthClassSchema = z.enum(REBUILD_RUSH_LENGTH_CLASSES);
export type RebuildRushLengthClass = z.infer<typeof rebuildRushLengthClassSchema>;

export const REBUILD_RUSH_CATEGORIES = ['rebuild', 'financial', 'rivalry', 'development', 'historical', 'experimental', 'comedy'] as const;
export const rebuildRushCategorySchema = z.enum(REBUILD_RUSH_CATEGORIES);
export type RebuildRushCategory = z.infer<typeof rebuildRushCategorySchema>;

export const rebuildRushRivalryDefinitionSchema = z.object({
  teamId: franchiseIdSchema,
  teamName: z.string().min(1).max(64).optional(),
  franchisePlayerId: playerRefSchema.optional(),
});
export type RebuildRushRivalryDefinition = z.infer<typeof rebuildRushRivalryDefinitionSchema>;

export const rebuildRushObjectiveDefinitionSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(48)
    .regex(/^[a-z0-9][a-z0-9-]*$/),
  label: z.string().min(1).max(96),
  description: z.string().min(1).max(240),
  condition: rebuildRushConditionSchema,
});
export type RebuildRushObjectiveDefinition = z.infer<typeof rebuildRushObjectiveDefinitionSchema>;

export const rebuildRushBonusDefinitionSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(48)
    .regex(/^[a-z0-9][a-z0-9-]*$/),
  label: z.string().min(1).max(96),
  description: z.string().min(1).max(280),
  points: z.number().int().min(1).max(20),
  condition: rebuildRushConditionSchema,
});
export type RebuildRushBonusDefinition = z.infer<typeof rebuildRushBonusDefinitionSchema>;

export const REBUILD_RUSH_GRADING_METRICS = [
  'speed',
  'team-performance',
  'draft-development',
  'financial-recovery',
  'draft-pick-capital',
  'playoff-run',
  'roster-balance-rebounding',
  'bonuses',
  'mandatory-objectives',
  'financial-flexibility',
  'rivalry-accounting',
  'superteam-production',
  'asset-empire',
  'talent-pipeline',
] as const;
export const rebuildRushGradingMetricSchema = z.enum(REBUILD_RUSH_GRADING_METRICS);
export type RebuildRushGradingMetric = z.infer<typeof rebuildRushGradingMetricSchema>;

export const rebuildRushGradingCategoryDefinitionSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(48)
    .regex(/^[a-z0-9][a-z0-9-]*$/),
  label: z.string().min(1).max(64),
  metric: rebuildRushGradingMetricSchema,
  maxPoints: z.number().int().min(1).max(100),
  description: z.string().min(1).max(280),
});
export type RebuildRushGradingCategoryDefinition = z.infer<typeof rebuildRushGradingCategoryDefinitionSchema>;

export const rebuildRushScenarioDefinitionSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: z.enum(REBUILD_RUSH_SCENARIO_IDS),
    contentVersion: z.number().int().min(1),
    title: z.string().min(1).max(96),
    tagline: z.string().min(1).max(160),
    premise: z.string().min(1).max(420),
    difficulty: z.enum(['Medium', 'Hard', 'Extreme']),
    /** Five-star difficulty band (absent on the original three launch definitions; fall back from `difficulty`). */
    difficultyStars: z.number().int().min(1).max(5).optional(),
    /** Expected completion length in seasons for the challenge contract. */
    targetSeasons: z.number().int().min(1).max(40).optional(),
    lengthClass: rebuildRushLengthClassSchema.optional(),
    category: rebuildRushCategorySchema.optional(),
    /** Immediate challenges can freeze outside season boundaries once every requirement is simultaneously true. */
    completion: z.enum(['season-end', 'immediate']).optional(),
    theme: z.object({ primary: hexColorSchema, secondary: hexColorSchema, accent: hexColorSchema }),
    team: z.object({
      teamId: franchiseIdSchema,
      teamName: _shortName,
      shortName: _shortName,
      abbreviation: z.string().min(2).max(8),
      conference: z.enum(['east', 'west']),
    }),
    season: z.object({ seasonYear: z.number().int().min(1900).max(2100), seasonKey: seasonKeySchema }),
    presentation: z.object({
      heroPlayerId: playerRefSchema,
      featuredPlayerIds: z.array(playerRefSchema).min(1).max(6),
      startingSituation: z.array(z.string().min(1).max(160)).min(1).max(6),
    }),
    expectedSeasons: z.object({ min: z.number().int().min(1).max(20), max: z.number().int().min(1).max(20) }),
    eliteSeasons: z.number().int().min(1).max(20),
    speedCurve: z.object({ eliteSeason: z.number().int().min(1).max(20), zeroSeason: z.number().int().min(1).max(40) }),
    lockedSettings: universeSettingsSchema,
    roster: z.object({ players: z.array(rebuildRushRosterPlayerDefinitionSchema).min(12).max(15) }).strict(),
    opponents: z.array(rebuildRushOpponentDefinitionSchema).max(6).default([]),
    restrictions: z.array(rebuildRushRestrictionDefinitionSchema).max(16).default([]),
    rivalry: rebuildRushRivalryDefinitionSchema.optional(),
    pickObligations: z.array(rebuildRushPickObligationSchema).max(30),
    objectives: z.array(rebuildRushObjectiveDefinitionSchema).min(1).max(8),
    bonuses: z.array(rebuildRushBonusDefinitionSchema).max(8),
    grading: z.object({ categories: z.array(rebuildRushGradingCategoryDefinitionSchema).min(1).max(8) }),
  })
  .superRefine((definition, ctx) => {
    const playerIds = new Set<string>();
    for (const player of definition.roster.players) {
      if (playerIds.has(player.id)) {
        ctx.addIssue({ code: 'custom', path: ['roster', 'players'], message: `duplicate player id ${player.id}` });
      }
      playerIds.add(player.id);
    }
    if (!playerIds.has(definition.presentation.heroPlayerId)) {
      ctx.addIssue({ code: 'custom', path: ['presentation', 'heroPlayerId'], message: 'heroPlayerId must be on the roster' });
    }
    for (const id of definition.presentation.featuredPlayerIds) {
      if (!playerIds.has(id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['presentation', 'featuredPlayerIds'],
          message: `featured player ${id} is not on the roster`,
        });
      }
    }
    const objectiveIds = new Set<string>();
    for (const objective of definition.objectives) {
      if (objectiveIds.has(objective.id)) {
        ctx.addIssue({ code: 'custom', path: ['objectives'], message: `duplicate objective id ${objective.id}` });
      }
      objectiveIds.add(objective.id);
    }
    const bonusIds = new Set<string>();
    for (const bonus of definition.bonuses) {
      if (bonusIds.has(bonus.id)) {
        ctx.addIssue({ code: 'custom', path: ['bonuses'], message: `duplicate bonus id ${bonus.id}` });
      }
      bonusIds.add(bonus.id);
    }
    const groups = new Set(definition.roster.players.map((player) => player.group).filter((group): group is string => group !== undefined));
    for (const condition of [
      ...definition.objectives.map((objective) => objective.condition),
      ...definition.bonuses.map((bonus) => bonus.condition),
    ]) {
      if ('playerId' in condition && condition.playerId !== undefined && !playerIds.has(condition.playerId)) {
        ctx.addIssue({ code: 'custom', path: ['objectives'], message: `condition references unknown player ${condition.playerId}` });
      }
      if ('group' in condition && condition.group !== undefined && !groups.has(condition.group)) {
        ctx.addIssue({ code: 'custom', path: ['objectives'], message: `condition references unknown group ${condition.group}` });
      }
    }
    const restrictionIds = new Set<string>();
    for (const restriction of definition.restrictions) {
      if (restrictionIds.has(restriction.id)) {
        ctx.addIssue({ code: 'custom', path: ['restrictions'], message: `duplicate restriction id ${restriction.id}` });
      }
      restrictionIds.add(restriction.id);
      if ('playerId' in restriction && !playerIds.has(restriction.playerId)) {
        ctx.addIssue({ code: 'custom', path: ['restrictions'], message: `restriction references unknown player ${restriction.playerId}` });
      }
      if ('group' in restriction && !groups.has(restriction.group)) {
        ctx.addIssue({ code: 'custom', path: ['restrictions'], message: `restriction references unknown group ${restriction.group}` });
      }
    }
    const opponentTeamIds = new Set<string>();
    for (const opponent of definition.opponents) {
      if (opponent.teamId === definition.team.teamId) {
        ctx.addIssue({ code: 'custom', path: ['opponents'], message: 'opponents cannot target the user team' });
      }
      if (opponentTeamIds.has(opponent.teamId)) {
        ctx.addIssue({ code: 'custom', path: ['opponents'], message: `duplicate opponent ${opponent.teamId}` });
      }
      opponentTeamIds.add(opponent.teamId);
      const opponentPlayerIds = new Set<string>();
      for (const player of opponent.roster.players) {
        if (opponentPlayerIds.has(player.id)) {
          ctx.addIssue({ code: 'custom', path: ['opponents'], message: `duplicate opponent player id ${player.id}` });
        }
        opponentPlayerIds.add(player.id);
      }
    }
    if (definition.rivalry !== undefined) {
      const rivalInConditions =
        definition.objectives.some(
          (objective) => 'rivalTeamId' in objective.condition && objective.condition.rivalTeamId === definition.rivalry?.teamId,
        ) ||
        definition.bonuses.some((bonus) => 'rivalTeamId' in bonus.condition && bonus.condition.rivalTeamId === definition.rivalry?.teamId);
      if (!rivalInConditions) {
        ctx.addIssue({ code: 'custom', path: ['rivalry'], message: 'rivalry team must be referenced by an objective or bonus' });
      }
    }
    const categoryIds = new Set<string>();
    let total = 0;
    for (const category of definition.grading.categories) {
      if (categoryIds.has(category.id)) {
        ctx.addIssue({ code: 'custom', path: ['grading', 'categories'], message: `duplicate grading category ${category.id}` });
      }
      categoryIds.add(category.id);
      total += category.maxPoints;
    }
    if (total !== 100) {
      ctx.addIssue({
        code: 'custom',
        path: ['grading', 'categories'],
        message: `grading categories must sum to 100 (got ${String(total)})`,
      });
    }
    const bonusCategory = definition.grading.categories.find((category) => category.metric === 'bonuses');
    if (definition.bonuses.length > 0 || bonusCategory !== undefined) {
      const bonusTotal = definition.bonuses.reduce((sum, bonus) => sum + bonus.points, 0);
      if (bonusCategory === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['grading', 'categories'],
          message: 'bonuses require a grading category with metric bonuses',
        });
      } else if (bonusCategory.maxPoints !== bonusTotal) {
        ctx.addIssue({
          code: 'custom',
          path: ['bonuses'],
          message: `bonus points (${String(bonusTotal)}) must equal the bonuses category maxPoints (${String(bonusCategory.maxPoints)})`,
        });
      }
    }
    if (definition.speedCurve.eliteSeason !== definition.eliteSeasons) {
      ctx.addIssue({ code: 'custom', path: ['speedCurve', 'eliteSeason'], message: 'speedCurve.eliteSeason must match eliteSeasons' });
    }
    if (definition.speedCurve.zeroSeason <= definition.speedCurve.eliteSeason) {
      ctx.addIssue({
        code: 'custom',
        path: ['speedCurve', 'zeroSeason'],
        message: 'speedCurve.zeroSeason must be greater than eliteSeason',
      });
    }
    if (definition.expectedSeasons.min > definition.expectedSeasons.max) {
      ctx.addIssue({ code: 'custom', path: ['expectedSeasons'], message: 'expectedSeasons.min cannot exceed max' });
    }
    // The roster must be able to cover all five positions with playable slots.
    const covered = new Set<string>();
    for (const player of definition.roster.players) {
      for (const position of player.playablePositions) covered.add(position);
    }
    for (const position of ['PG', 'SG', 'SF', 'PF', 'C'] as const) {
      if (!covered.has(position)) {
        ctx.addIssue({ code: 'custom', path: ['roster', 'players'], message: `roster has no playable ${position}` });
      }
    }
  });
export type RebuildRushScenarioDefinition = z.infer<typeof rebuildRushScenarioDefinitionSchema>;

/** Runtime copy of the scenario ids (single source in universe-core). */
export const REBUILD_RUSH_SCENARIO_DEFINITION_IDS = REBUILD_RUSH_SCENARIO_IDS;

// ---------------------------------------------------------------------------
// Persisted challenge state & completion result
// ---------------------------------------------------------------------------

export const rebuildRushOriginalPlayerSchema = z.object({
  playerId: playerIdSchema,
  contentId: z.string().min(1).max(32),
  displayName: _shortName,
  position: positionSchema,
  playablePositions: z.array(positionSchema).min(1).max(5),
  isBadContract: z.boolean(),
  group: contentPlayerRefSchema.optional(),
  scenarioIdentity: contentPlayerRefSchema.optional(),
  sourcePlayerId: z.string().min(1).max(64).optional(),
  sourceSeasonKey: seasonKeySchema.optional(),
});
export type RebuildRushOriginalPlayer = z.infer<typeof rebuildRushOriginalPlayerSchema>;

export const rebuildRushObjectiveProgressSchema = z.object({
  id: z.string().min(1).max(48),
  met: z.boolean(),
  value: z.number(),
  target: z.number(),
  detail: z.string().min(1).max(320),
  achievedSeasonKey: seasonKeySchema.nullable(),
});
export type RebuildRushObjectiveProgress = z.infer<typeof rebuildRushObjectiveProgressSchema>;

export const REBUILD_RUSH_BONUS_STATUSES = ['earned', 'on-track', 'unmet', 'permanently-missed'] as const;
export const rebuildRushBonusStatusSchema = z.enum(REBUILD_RUSH_BONUS_STATUSES);
export type RebuildRushBonusStatus = z.infer<typeof rebuildRushBonusStatusSchema>;

export const rebuildRushBonusProgressSchema = z.object({
  id: z.string().min(1).max(48),
  earned: z.boolean(),
  /** Explicit lifecycle state so UI can distinguish open, live-locked and missed rewards. */
  status: rebuildRushBonusStatusSchema.default('unmet'),
  points: z.number().int().min(0).max(20),
  value: z.number(),
  target: z.number(),
  detail: z.string().min(1).max(320),
  earnedSeasonKey: seasonKeySchema.nullable(),
});
export type RebuildRushBonusProgress = z.infer<typeof rebuildRushBonusProgressSchema>;

export const rebuildRushRestrictionSchema = z.object({
  id: z.string().min(1).max(48),
  label: z.string().min(1).max(96).optional(),
  violated: z.boolean(),
  detail: z.string().min(1).max(320),
  seasonKey: seasonKeySchema.nullable(),
});
export type RebuildRushRestriction = z.infer<typeof rebuildRushRestrictionSchema>;

export const REBUILD_RUSH_ACQUISITION_KINDS = ['original', 'draft', 'trade', 'free-agency', 'waiver', 'other'] as const;
export const rebuildRushAcquisitionKindSchema = z.enum(REBUILD_RUSH_ACQUISITION_KINDS);
export type RebuildRushAcquisitionKind = z.infer<typeof rebuildRushAcquisitionKindSchema>;

/** Compact development ledger entry for one player who has worn the user jersey. */
export const rebuildRushDevelopmentPlayerSchema = z.object({
  playerId: playerIdSchema,
  displayName: _shortName,
  acquisition: rebuildRushAcquisitionKindSchema,
  acquiredSeasonKey: seasonKeySchema,
  acquiredOverall: z.number().int().min(0).max(100),
  draftRound: z.union([z.literal(1), z.literal(2)]).nullable(),
  draftSeasonKey: seasonKeySchema.nullable(),
  peakOverall: z.number().int().min(0).max(100),
  peakSeasonKey: seasonKeySchema.nullable(),
});
export type RebuildRushDevelopmentPlayer = z.infer<typeof rebuildRushDevelopmentPlayerSchema>;

export const rebuildRushRivalrySeasonSchema = z.object({
  rivalTeamId: franchiseIdSchema,
  seasonKey: seasonKeySchema,
  regularWins: z.number().int().min(0).max(10),
  regularLosses: z.number().int().min(0).max(10),
  largestVictoryMargin: z.number().int().min(0).max(150),
  playoffWins: z.number().int().min(0).max(4),
  playoffLosses: z.number().int().min(0).max(4),
  eliminatedRival: z.boolean(),
});
export type RebuildRushRivalrySeason = z.infer<typeof rebuildRushRivalrySeasonSchema>;

export const rebuildRushSnapshotPlayerSchema = z.object({
  playerId: playerIdSchema,
  displayName: _shortName,
  age: z.number().int().min(18).max(45),
  overall: z.number().int().min(0).max(100),
  salaryDollars: _nonnegativeInt,
  yearsRemaining: z.number().int().min(1).max(5),
  position: positionSchema,
  heightInches: z.number().int().min(60).max(96).nullable(),
  isOriginal: z.boolean(),
});
export type RebuildRushSnapshotPlayer = z.infer<typeof rebuildRushSnapshotPlayerSchema>;

export const rebuildRushSnapshotPickSchema = z.object({
  draftYear: z.number().int().min(1900).max(2100),
  originalTeamId: franchiseIdSchema,
  label: z.string().min(1).max(96),
});
export type RebuildRushSnapshotPick = z.infer<typeof rebuildRushSnapshotPickSchema>;

export const rebuildRushSnapshotSchema = z.object({
  seasonKey: seasonKeySchema,
  seasonYear: z.number().int().min(1900).max(2100),
  wins: _nonnegativeInt,
  losses: _nonnegativeInt,
  payrollDollars: _nonnegativeInt,
  capSpaceDollars: _nonnegativeInt,
  capLineDollars: _nonnegativeInt,
  taxLineDollars: _nonnegativeInt,
  tier: z.enum(['under-cap', 'over-cap-below-first-apron', 'between-aprons', 'above-second-apron']),
  averageOverall: z.number().min(0).max(100),
  firstRoundPickCount: _nonnegativeInt,
  firstRoundPicks: z.array(rebuildRushSnapshotPickSchema).max(15),
  roster: z.array(rebuildRushSnapshotPlayerSchema).max(20),
});
export type RebuildRushSnapshot = z.infer<typeof rebuildRushSnapshotSchema>;

export const rebuildRushTimelineEntrySchema = z.object({
  seasonKey: seasonKeySchema,
  seasonYear: z.number().int().min(1900).max(2100),
  wins: z.number().int().min(0).max(82),
  losses: z.number().int().min(0).max(82),
  playoffFinish: leaguePlayoffFinishSchema,
  playoffBerth: z.boolean(),
  seriesWins: z.number().int().min(0).max(16),
  titles: z.number().int().min(0).max(1),
  champion: z.boolean(),
  belowTax: z.boolean(),
  belowCap: z.boolean(),
  payrollDollars: _nonnegativeInt,
  salaryCapDollars: _nonnegativeInt,
  taxLineDollars: _nonnegativeInt,
  reboundingRank: z.number().int().min(1).max(30).nullable(),
  reboundingAverage: z.number().min(0).max(80).nullable(),
  headline: z.string().min(1).max(160),
});
export type RebuildRushTimelineEntry = z.infer<typeof rebuildRushTimelineEntrySchema>;

export const rebuildRushScoringCategorySchema = z.object({
  id: z.string().min(1).max(48),
  label: z.string().min(1).max(64),
  metric: rebuildRushGradingMetricSchema,
  maxPoints: z.number().min(0).max(100),
  points: z.number().min(0).max(100),
  detail: z.string().min(1).max(320),
});
export type RebuildRushScoringCategory = z.infer<typeof rebuildRushScoringCategorySchema>;

export const rebuildRushResultBonusSchema = z.object({
  id: z.string().min(1).max(48),
  label: z.string().min(1).max(96),
  points: z.number().int().min(0).max(20),
  earned: z.boolean(),
  status: rebuildRushBonusStatusSchema.default('unmet'),
  detail: z.string().min(1).max(320),
});
export type RebuildRushResultBonus = z.infer<typeof rebuildRushResultBonusSchema>;

export const rebuildRushResultSchema = z.object({
  scenarioId: z.enum(REBUILD_RUSH_SCENARIO_DEFINITION_IDS),
  contentVersion: z.number().int().positive(),
  grade: rebuildRushGradeSchema,
  score: z.number().min(0).max(100),
  gradeTitle: z.string().min(1).max(64),
  completedSeasonKey: seasonKeySchema,
  completedSeasonYear: z.number().int().min(1900).max(2100),
  seasonsTaken: z.number().int().min(1),
  categories: z.array(rebuildRushScoringCategorySchema).min(1).max(10),
  bonuses: z.array(rebuildRushResultBonusSchema).max(8),
  objectives: z.array(rebuildRushObjectiveProgressSchema).min(1).max(12),
  timeline: z.array(rebuildRushTimelineEntrySchema).min(1),
  before: rebuildRushSnapshotSchema,
  after: rebuildRushSnapshotSchema,
  highlights: z.array(z.string().min(1).max(240)).max(8),
});
export type RebuildRushResult = z.infer<typeof rebuildRushResultSchema>;

export const rebuildRushChallengeStateSchema = z.object({
  mode: z.literal('rebuild-rush'),
  scenarioId: z.enum(REBUILD_RUSH_SCENARIO_DEFINITION_IDS),
  contentVersion: z.number().int().positive(),
  startedSeasonYear: z.number().int().min(1900).max(2100),
  originalPlayers: z.array(rebuildRushOriginalPlayerSchema).min(1).max(15),
  objectives: z.array(rebuildRushObjectiveProgressSchema).min(1).max(12),
  bonuses: z.array(rebuildRushBonusProgressSchema).max(8),
  restrictions: z.array(rebuildRushRestrictionSchema).max(24),
  seasonLog: z.array(rebuildRushTimelineEntrySchema),
  baseline: rebuildRushSnapshotSchema,
  /** Completed user trades keyed by season key; older saves fall back to the GM ledger. */
  completedTradesBySeason: z.record(z.string(), _nonnegativeInt).default({}),
  /** Acquisition baselines and development peaks for every player who has worn the user jersey. */
  developmentPlayers: z.array(rebuildRushDevelopmentPlayerSchema).max(500).default([]),
  /** Compact head-to-head summaries per rival and season. */
  rivalrySeasons: z.array(rebuildRushRivalrySeasonSchema).max(200).default([]),
  /** Extra trade-checkpoint evidence for proposals that bypass the GM ledger (e.g. draft-night trades). */
  tradeAudit: z
    .object({ firstRoundPickTraded: z.boolean(), cleanBadContractPlayers: z.array(z.string().min(1).max(96)).max(16) })
    .optional(),
  frozenResult: rebuildRushResultSchema.nullable(),
});
export type RebuildRushChallengeState = z.infer<typeof rebuildRushChallengeStateSchema>;

export const rebuildRushFastestCompletionSchema = z.object({
  seasonsTaken: z.number().int().min(1),
  completedSeasonKey: seasonKeySchema,
  runId: z.string().min(1).max(64),
  score: z.number().min(0).max(100),
  grade: rebuildRushGradeSchema,
});
export type RebuildRushFastestCompletion = z.infer<typeof rebuildRushFastestCompletionSchema>;

export const rebuildRushBestSeasonRecordSchema = z.object({
  wins: z.number().int().min(0).max(82),
  losses: z.number().int().min(0).max(82),
  seasonKey: seasonKeySchema,
  runId: z.string().min(1).max(64),
});
export type RebuildRushBestSeasonRecord = z.infer<typeof rebuildRushBestSeasonRecordSchema>;

export const rebuildRushPersonalRecordSchema = z.object({
  attempts: z.number().int().nonnegative(),
  completions: z.number().int().nonnegative(),
  attemptRunIds: z.array(z.string().min(1).max(64)).max(500),
  completedRunIds: z.array(z.string().min(1).max(64)).max(500),
  bestResult: rebuildRushResultSchema.nullable(),
  bestRunId: z.string().min(1).max(64).nullable().optional(),
  fastest: rebuildRushFastestCompletionSchema.nullable(),
  earnedBonusIds: z.array(z.string().min(1).max(48)).max(16),
  bestSeasonRecord: rebuildRushBestSeasonRecordSchema.nullable(),
  championships: z.number().int().nonnegative(),
  updatedAtIso: z.string().min(1).max(64),
});
export type RebuildRushPersonalRecord = z.infer<typeof rebuildRushPersonalRecordSchema>;

export const REBUILD_RUSH_GRADE_TITLES: Readonly<Record<RebuildRushGrade, string>> = {
  'S+': 'Basketball Genius',
  S: 'Executive of the Decade',
  A: 'Elite Rebuild',
  B: 'Excellent Work',
  C: 'Mission Accomplished',
  D: 'Eventually Figured It Out',
  F: 'Technically Employed',
};

export function rebuildRushGradeForScore(score: number): RebuildRushGrade {
  if (score >= 97) return 'S+';
  if (score >= 90) return 'S';
  if (score >= 80) return 'A';
  if (score >= 70) return 'B';
  if (score >= 60) return 'C';
  if (score >= 50) return 'D';
  return 'F';
}

export { simulationRatingsSchema, simulationTendenciesSchema, positionUnionSchema };
