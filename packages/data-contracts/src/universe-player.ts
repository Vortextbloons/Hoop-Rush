import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { franchiseIdSchema, playerIdSchema, seasonKeySchema } from './ids.ts';
import { playerVersionIdSchema } from './season-identity.ts';
import { positionSchema, positionUnionSchema } from './positions.ts';
import { summaryRatingsSchema } from './player-season.ts';
import {
  reconstructedThreePointProfileSchema,
  simulationAnchorsSchema,
  simulationRatingsSchema,
  simulationTendenciesSchema,
} from './simulation.ts';
import { seasonDraftCandidateDurabilitySchema, seasonDraftCandidateStaminaSchema } from './season-draft-catalog.ts';
import { scoutingLevelSchema } from './draft-lab.ts';
import { offseasonContractTypeSchema } from './offseason.ts';
import { boomOrBustOutcomeSchema, progressionTrajectorySchema } from './player-progression.ts';
import { appearanceFromLegacyPortrait, appearanceFromSeed, playerAppearanceConfigSchema } from './player-appearance.ts';
import { prospectPortraitDescriptorSchema } from './prospect-portrait.ts';
import { _assetIdSchema, _nonnegativeInt, _shortName } from './universe-core.ts';
import { ratingPositionGroupOf, shiftRatingsToDisplayedOverall, summaryRatingsOfRatings } from './summary-ratings.ts';

/**
 * Current universe-player rating model. Version 2 is the calibrated scale:
 * generated attributes are centered on the *raw* skill score that maps to
 * the displayed overall (see summary-ratings.ts). Players created before
 * this field existed were generated on the legacy scale (attributes near
 * their overall); `migrateUniversePlayerRatingModel` recalibrates those
 * onto version 2 while preserving the displayed overall they already had.
 */
export const UNIVERSE_PLAYER_RATING_MODEL_VERSION = 2 as const;

/**
 * Where a player's attributes came from — three origins the migration
 * treats differently:
 * - `historical-catalog`: direct imports of catalog seasons, always built
 *   on the calibrated scale (their canonical overall and mapped ability
 *   legitimately differ by a few points). Never shifted.
 * - `generated`: synthetic players. Legacy-scale records are recalibrated
 *   to the overall they displayed.
 * - `historical-draft`: real historical identities whose draft-day
 *   attributes were *generated* by the draft-class adapter. Under the
 *   pre-audit generator those attributes sit on the legacy scale (a
 *   70-overall rookie's ratings mapped to ~100 ability), so they are
 *   recalibrated like generated players — identity untouched. Current
 *   graduates are stamped on the calibrated scale and pass through.
 */
export const UNIVERSE_PLAYER_RATING_PROVENANCES = ['historical-catalog', 'historical-draft', 'generated'] as const;
export type UniversePlayerRatingProvenance = (typeof UNIVERSE_PLAYER_RATING_PROVENANCES)[number];
export const universePlayerRatingProvenanceSchema = z.enum(UNIVERSE_PLAYER_RATING_PROVENANCES);

export const universeContractOptionTypeSchema = z.enum(['none', 'team', 'player', 'early-termination']);
/** Where a contract came from: researched real deal, estimated historical deal, or created in-game. */
export const universeContractSourceSchema = z.enum(['researched', 'estimated', 'in-game']);
export const universeContractSchema = z.object({
  salaryDollars: _nonnegativeInt,
  yearsRemaining: z.number().int().min(1).max(5),
  optionType: universeContractOptionTypeSchema,
  rookieScale: z.boolean(),
  birdRights: z.boolean(),
  contractType: offseasonContractTypeSchema.optional(),
  contractSource: universeContractSourceSchema.optional(),
  signedSeasonKey: seasonKeySchema.optional(),
  /** Full annual salary schedule (year 1 at index 0) when the deal carries raises. */
  salaryScheduleDollars: z.array(_nonnegativeInt).min(1).max(5).optional(),
  annualRaisePercent: z.number().min(0).max(8).optional(),
  noTradeClause: z.boolean().optional(),
  rookieScalePick: z.number().int().min(1).max(60).optional(),
});
export type UniverseContract = z.infer<typeof universeContractSchema>;

export const universePositionsSchema = z
  .object({ primary: positionSchema, secondary: z.array(positionSchema).max(4), playable: positionUnionSchema })
  .superRefine((positions, ctx) => {
    if (!positions.playable.includes(positions.primary)) {
      addIssue(ctx, ['playable'], 'playable positions must include the primary position');
    }
  });
/** How a prospect trains and absorbs coaching. Drives progression growth. */
export const UNIVERSE_WORK_ETHIC_TIERS = ['relentless', 'driven', 'steady', 'inconsistent', 'low'] as const;
export const universeWorkEthicTierSchema = z.enum(UNIVERSE_WORK_ETHIC_TIERS);
export type UniverseWorkEthicTier = z.infer<typeof universeWorkEthicTierSchema>;

/** Locker-room character. Drives patience swings and mentorship effects. */
export const UNIVERSE_CHARACTER_TIERS = ['leader', 'professional', 'competitive', 'quiet', 'volatile', 'immature'] as const;
export const universeCharacterTierSchema = z.enum(UNIVERSE_CHARACTER_TIERS);
export type UniverseCharacterTier = z.infer<typeof universeCharacterTierSchema>;

export const UNIVERSE_INJURY_HISTORY_TIERS = ['clean', 'minor', 'recurrent', 'major-answered', 'major-red-flag'] as const;
export const universeInjuryHistoryTierSchema = z.enum(UNIVERSE_INJURY_HISTORY_TIERS);
export type UniverseInjuryHistoryTier = z.infer<typeof universeInjuryHistoryTierSchema>;

export const UNIVERSE_BODY_TYPES = ['compact', 'balanced', 'stocky', 'lanky', 'long', 'powerful'] as const;
export const universeBodyTypeSchema = z.enum(UNIVERSE_BODY_TYPES);
export type UniverseBodyType = z.infer<typeof universeBodyTypeSchema>;

export const UNIVERSE_PROSPECT_TRAITS = [
  'gym-rat',
  'film-junkie',
  'late-bloomer',
  'early-bloomer',
  'coach-favorite',
  'locker-room-glue',
  'alpha-mentality',
  'needs-structure',
  'hot-head',
  'two-way-motor',
  'playoff-riser',
  'streaky',
  'raw',
  'polished',
  'iron-man',
] as const;
export const universeProspectTraitSchema = z.enum(UNIVERSE_PROSPECT_TRAITS);
export type UniverseProspectTrait = z.infer<typeof universeProspectTraitSchema>;

export const universeCombineMeasurablesSchema = z.object({
  verticalInches: z.number().min(15).max(55).nullable(),
  laneAgilitySeconds: z.number().min(8).max(16).nullable(),
  threeQuarterSprintSeconds: z.number().min(2.5).max(4.5).nullable(),
  benchPressReps: z.number().int().min(0).max(35).nullable(),
  wingspanInches: z.number().int().min(62).max(104).nullable(),
  standingReachInches: z.number().int().min(68).max(122).nullable(),
});
export type UniverseCombineMeasurables = z.infer<typeof universeCombineMeasurablesSchema>;

/**
 * Full prospect identity: the durable persona a drafted player carries into
 * development and sim. Scores are true values on the prospect; the fogged
 * scout report (`universeScoutReportSchema`) is what the draft room sees.
 * Optional on older saves/fixtures, always populated by the factories.
 */
export const universePlayerIdentitySchema = z
  .object({
    archetypeDetail: z.string().min(1).max(64),
    originLabel: z.string().min(1).max(64),
    bodyType: universeBodyTypeSchema,
    wingspanInches: z.number().int().min(62).max(104).nullable(),
    combine: universeCombineMeasurablesSchema,
    strengths: z.array(z.string().min(1).max(48)).min(1).max(4),
    weaknesses: z.array(z.string().min(1).max(48)).min(1).max(4),
    swingSkill: z.string().min(1).max(64),
    workEthicTier: universeWorkEthicTierSchema,
    workEthicScore: z.number().int().min(0).max(100),
    characterTier: universeCharacterTierSchema,
    characterScore: z.number().int().min(0).max(100),
    coachabilityScore: z.number().int().min(0).max(100),
    competitivenessScore: z.number().int().min(0).max(100),
    injuryHistoryTier: universeInjuryHistoryTierSchema,
    injuryHistoryNote: z.string().min(1).max(96),
    injuryGamesMissed: z.number().int().min(0).max(240),
    traits: z.array(universeProspectTraitSchema).max(4),
  })
  .superRefine((identity, ctx) => {
    if (new Set(identity.traits).size !== identity.traits.length) {
      addIssue(ctx, ['traits'], 'identity traits cannot repeat');
    }
  });
export type UniversePlayerIdentity = z.infer<typeof universePlayerIdentitySchema>;
const reportedWorkEthicTierSchema = z.enum([...UNIVERSE_WORK_ETHIC_TIERS, 'unknown']);
const reportedCharacterTierSchema = z.enum([...UNIVERSE_CHARACTER_TIERS, 'unknown']);
const reportedInjuryTierSchema = z.enum([...UNIVERSE_INJURY_HISTORY_TIERS, 'unknown']);

/**
 * Fogged draft-room report. Tiers/scores/combine numbers are estimates whose
 * fidelity follows the scouting level: basic scouting hides character and
 * most combine data; a full workout verifies them. `null` means "not yet
 * learned" — the UI must say so rather than invent a value.
 */
export const universeScoutReportSchema = z.object({
  prospectId: _assetIdSchema,
  scoutingLevel: scoutingLevelSchema,
  archetypeDetail: z.string().min(1).max(64),
  originLabel: z.string().min(1).max(64),
  bodyType: universeBodyTypeSchema,
  wingspanInches: z.number().int().min(62).max(104).nullable(),
  combine: universeCombineMeasurablesSchema,
  combineConfidence: z.enum(['verified', 'reported', 'partial', 'none']),
  strengths: z.array(z.string().min(1).max(48)).max(4),
  weaknesses: z.array(z.string().min(1).max(48)).max(4),
  swingSkill: z.string().min(1).max(64),
  workEthicTier: reportedWorkEthicTierSchema,
  workEthicScore: z.number().int().min(0).max(100).nullable(),
  characterTier: reportedCharacterTierSchema,
  characterScore: z.number().int().min(0).max(100).nullable(),
  coachabilityScore: z.number().int().min(0).max(100).nullable(),
  competitivenessScore: z.number().int().min(0).max(100).nullable(),
  injuryHistoryTier: reportedInjuryTierSchema,
  injuryHistoryNote: z.string().min(1).max(96),
  injuryGamesMissed: z.number().int().min(0).max(240).nullable(),
  traits: z.array(universeProspectTraitSchema).max(4),
  confidenceNote: z.string().min(1).max(240).optional(),
});
export type UniverseScoutReport = z.infer<typeof universeScoutReportSchema>;

/**
 * Per-season stat line captured alongside the ratings snapshot: the rate
 * stats a career chart needs, precomputed from the completed regular season.
 * Optional on entries from saves made before stat history existed.
 */
export const universeDevelopmentStatsSchema = z.object({
  gamesPlayed: _nonnegativeInt,
  starts: _nonnegativeInt,
  minutesPerGame: z.number().min(0).max(48),
  pointsPerGame: z.number().min(0).max(80),
  reboundsPerGame: z.number().min(0).max(45),
  assistsPerGame: z.number().min(0).max(45),
  stealsPerGame: z.number().min(0).max(25),
  blocksPerGame: z.number().min(0).max(25),
  turnoversPerGame: z.number().min(0).max(25),
  fgPct: z.number().min(0).max(1).nullable(),
  tpPct: z.number().min(0).max(1).nullable(),
  ftPct: z.number().min(0).max(1).nullable(),
  trueShootingPct: z.number().min(0).max(2).nullable(),
  impact: z.number().min(-25).max(25).nullable(),
  impactOffense: z.number().min(-25).max(25).nullable(),
  impactDefense: z.number().min(-25).max(25).nullable(),
});
export type UniverseDevelopmentStats = z.infer<typeof universeDevelopmentStatsSchema>;

/**
 * One offseason's development snapshot: the ratings a player carried
 * through the completed season, recorded by progression before they are
 * overwritten. Read-only history for the profile timeline; absent on
 * pre-history saves and players who have not yet been through an offseason.
 */
export const universeDevelopmentEntrySchema = z.object({
  seasonYear: z.number().int().min(1900).max(2100),
  seasonKey: z.string().min(1).max(16),
  age: z.number().int().min(18).max(45),
  overall: z.number().int().min(0).max(100),
  offense: z.number().int().min(0).max(100),
  defense: z.number().int().min(0).max(100),
  potentialOverall: z.number().int().min(0).max(100),
  stats: universeDevelopmentStatsSchema.optional(),
  abilityOverall: z.number().int().min(0).max(100).optional(),
  performanceOverall: z.number().int().min(0).max(100).optional(),
  impactOverall: z.number().int().min(0).max(100).optional(),
});
/**
 * The latest ability / performance / impact reconciliation for a player.
 * Overall stays the single display rating; this breakdown explains the
 * movement and lets the profile show what drove it. Absent on players not
 * yet evaluated (new saves are initialized lazily on first review).
 */
export const universeOverallReviewSchema = z
  .object({
    seasonKey: z.string().min(1).max(16),
    abilityOverall: z.number().int().min(0).max(100),
    performanceOverall: z.number().int().min(0).max(100).nullable(),
    impactOverall: z.number().int().min(0).max(100).nullable(),
    overall: z.number().int().min(0).max(100),
    previousOverall: z.number().int().min(0).max(100),
    delta: z.number().int().min(-100).max(100),
    sampleGames: z.number().int().min(0).max(120),
    reasons: z.array(z.string().min(1).max(160)).max(6),
    updatedAtSlot: z.number().int().min(0).max(200).nullable().optional(),
  })
  .strict();
export type UniverseOverallReview = z.infer<typeof universeOverallReviewSchema>;
/**
 * One remembered beat from a player's career in this run: drafted, traded,
 * a title, a major injury, a concluded role promise. Recorded by the
 * engine at the moment the fact happens so profile/GameDay presentation
 * can tell players' stories back to them; capped on the player.
 */
export const UNIVERSE_CAREER_EVENT_KINDS = [
  'drafted',
  'traded',
  'signed',
  'waived',
  'champion',
  'major-injury',
  'promise-kept',
  'promise-broken',
  'promise-concluded',
] as const;
export const universeCareerEventKindSchema = z.enum(UNIVERSE_CAREER_EVENT_KINDS);
export type UniverseCareerEventKind = z.infer<typeof universeCareerEventKindSchema>;

export const universeCareerEventSchema = z.object({
  seasonKey: z.string().min(1).max(16),
  seasonYear: z.number().int().min(1900).max(2100),
  kind: universeCareerEventKindSchema,
  teamId: franchiseIdSchema.nullable(),
  summary: z.string().min(1).max(160),
});
export type UniverseCareerEvent = z.infer<typeof universeCareerEventSchema>;

/**
 * Exact career totals folded once per completed season (see the engine's
 * career-history fold). Kept separate from the capped `careerEvents`
 * narrative memory so permanent accomplishments and exact totals survive
 * long saves. Regular-season and playoff lines are accounted separately.
 * Absent on saves from before career accounting existed; those players fold
 * from their next completed season onward, and presentation labels the
 * totals as recorded in this save rather than inventing a pre-save baseline.
 */
export const universeCareerStatLineSchema = z.object({
  gamesPlayed: _nonnegativeInt,
  starts: _nonnegativeInt,
  seconds: _nonnegativeInt,
  points: _nonnegativeInt,
  rebounds: _nonnegativeInt,
  offRebounds: _nonnegativeInt,
  assists: _nonnegativeInt,
  steals: _nonnegativeInt,
  blocks: _nonnegativeInt,
  turnovers: _nonnegativeInt,
  fouls: _nonnegativeInt,
  fgm: _nonnegativeInt,
  fga: _nonnegativeInt,
  tpm: _nonnegativeInt,
  tpa: _nonnegativeInt,
  ftm: _nonnegativeInt,
  fta: _nonnegativeInt,
});
export type UniverseCareerStatLine = z.infer<typeof universeCareerStatLineSchema>;

/** One team stint within a completed season (midseason trades split production). */
export const universeCareerStintLineSchema = z.object({
  teamId: franchiseIdSchema,
  regular: universeCareerStatLineSchema,
  playoffs: universeCareerStatLineSchema,
});
export type UniverseCareerStintLine = z.infer<typeof universeCareerStintLineSchema>;

/** One completed season's exact line, split by competition. */
export const universeCareerSeasonLineSchema = z.object({
  seasonKey: z.string().min(1).max(16),
  teamId: franchiseIdSchema,
  regular: universeCareerStatLineSchema,
  playoffs: universeCareerStatLineSchema,
  /** Per-team breakdowns summing to the season line; absent on seasons folded before stint accounting. */
  stints: z.array(universeCareerStintLineSchema).max(4).optional(),
  /** 1 when the player won the championship that season (per the Finals roster snapshot). */
  championships: _nonnegativeInt.optional(),
});
export type UniverseCareerSeasonLine = z.infer<typeof universeCareerSeasonLineSchema>;

/** One permanent honor (award winner or honor-team selection) for a season. */
export const universeCareerHonorSchema = z.object({
  seasonKey: z.string().min(1).max(16),
  awardId: z.string().min(1).max(48),
  title: z.string().min(1).max(64),
});
export type UniverseCareerHonor = z.infer<typeof universeCareerHonorSchema>;

export const universePlayerCareerTotalsSchema = z.object({
  regular: universeCareerStatLineSchema,
  playoffs: universeCareerStatLineSchema,
  championships: _nonnegativeInt,
  seasons: z.array(universeCareerSeasonLineSchema).max(30),
  honors: z.array(universeCareerHonorSchema).max(48),
  /** Lifetime honor counts by award id; permanent even when detail entries above age out. */
  honorCounts: z.record(z.string().min(1).max(48), _nonnegativeInt).optional(),
  /**
   * True when totals include a pre-save catalog baseline (historical
   * seasons before the run's start year, seeded at creation from catalog
   * anchors). Baseline starts/fouls are unknown (0) and steals/blocks/
   * turnovers/seconds are catalog-rate reconstructions; folded save
   * production from the first played season onward is exact.
   */
  historicalBaseline: z.boolean().optional(),
  /** Season whose line was folded last; makes the fold idempotent per season. */
  lastFoldedSeasonKey: z.string().min(1).max(16).optional(),
});
export type UniversePlayerCareerTotals = z.infer<typeof universePlayerCareerTotalsSchema>;

/**
 * Compact identity kept after a player retires (the full player object is
 * dropped from the active pool at progression), so career leaderboards,
 * former-player lists, and record chases keep retired legends addressable.
 */
export const universeRetiredPlayerRecordSchema = z.object({
  playerId: playerIdSchema,
  displayName: _shortName,
  teamId: franchiseIdSchema,
  overall: z.number().int().min(0).max(100),
  age: z.number().int().min(18).max(60),
  positionLabel: z.string().min(1).max(16).optional(),
  retiredSeasonKey: z.string().min(1).max(16),
  careerTotals: universePlayerCareerTotalsSchema,
});
export type UniverseRetiredPlayerRecord = z.infer<typeof universeRetiredPlayerRecordSchema>;

/**
 * Escalation stages for the persisted morale pipeline: a disgruntled
 * player's demand arc from first grumbles to a formal trade demand.
 * Optional on the player — absent on legacy saves and on players whose
 * mood has never been persisted.
 */
export const UNIVERSE_DEMAND_STAGES = ['content', 'grumbling', 'role-pushback', 'press-leak', 'formal-demand'] as const;
export const universeDemandStageSchema = z.enum(UNIVERSE_DEMAND_STAGES);
export type UniverseDemandStage = z.infer<typeof universeDemandStageSchema>;

/**
 * Save-boundary repair for health ratings. Every producer floors stamina
 * and durability at 45 (the schema range), but an older progression build
 * floored stamina at 40, so long-running saves can hold aging free agents
 * at 40-44 — below the schema minimum, which bricks every action that
 * validates the state. Clamp on parse (like the rating-model and
 * appearance migrations in this file) so those saves reload and re-save
 * cleanly; the strict catalog candidate schemas stay untouched.
 */
const clampedUniverseHealthRatingSchema = z
  .number()
  .finite()
  .transform((rating) => Math.min(95, Math.max(45, Math.round(rating))));
const universePlayerStaminaSchema = seasonDraftCandidateStaminaSchema.extend({ rating: clampedUniverseHealthRatingSchema });
const universePlayerDurabilitySchema = seasonDraftCandidateDurabilitySchema.extend({ rating: clampedUniverseHealthRatingSchema });

const universePlayerBaseSchema = z.object({
  playerId: playerIdSchema,
  playerVersionId: playerVersionIdSchema,
  displayName: _shortName,
  teamId: franchiseIdSchema,
  age: z.number().int().min(18).max(45),
  positions: universePositionsSchema,
  heightInches: z.number().int().min(60).max(96).nullable(),
  weightLbs: z.number().int().min(120).max(400).nullable(),
  summaryRatings: summaryRatingsSchema,
  detailedRatings: simulationRatingsSchema,
  /**
   * Rating-model version the detailed attributes were built on. Absent on
   * saves from before the calibrated scale; those players are recalibrated
   * to their stored overall on load (see migrateUniversePlayerRatingModel).
   */
  ratingModelVersion: z.number().int().min(1).max(UNIVERSE_PLAYER_RATING_MODEL_VERSION).optional(),
  /**
   * Attribute provenance (catalog import vs generated). Absent on saves
   * from before provenance was recorded; migration infers it from anchors
   * and the player-id scheme, then stamps it (see
   * migrateUniversePlayerRatingModel).
   */
  ratingProvenance: universePlayerRatingProvenanceSchema.optional(),
  tendencies: simulationTendenciesSchema,
  stamina: universePlayerStaminaSchema,
  durability: universePlayerDurabilitySchema,
  anchors: simulationAnchorsSchema.optional(),
  reconstructedThreePoint: reconstructedThreePointProfileSchema.optional(),
  isRookie: z.boolean(),
  draftYear: z.number().int().min(1900).max(2100).nullable(),
  trajectory: progressionTrajectorySchema,
  /** Paired offensive/defensive role identity from generation (display + identity wording). */
  offensiveRole: z.string().min(1).max(32).optional(),
  defensiveRole: z.string().min(1).max(32).optional(),
  /** Rare rule-breaker generation variant key, when this player rolled one. */
  ruleBreaker: z.string().min(1).max(32).optional(),
  /** Memorable generation flaw key (hack-a-shaq, non-shooter, foul-magnet, ball-stopper). */
  flaw: z.string().min(1).max(32).optional(),
  /** Destiny-seeded Boom-or-Bust outcome; absent = legacy seeded coin flip. */
  boomOrBustOutcome: boomOrBustOutcomeSchema.optional(),
  peakOverall: z.number().min(0).max(100),
  potentialOverall: z.number().min(0).max(100),
  /** Per-offseason rating snapshots, oldest first; absent until first progression. */
  developmentHistory: z.array(universeDevelopmentEntrySchema).max(20).optional(),
  /** Latest ability/performance/impact overall reconciliation. */
  overallReview: universeOverallReviewSchema.optional(),
  /** Remembered career beats recorded during this run, oldest first. */
  careerEvents: z.array(universeCareerEventSchema).max(16).optional(),
  /** Exact folded career totals/honors; absent until the first fold (or on legacy saves). */
  careerTotals: universePlayerCareerTotalsSchema.optional(),
  starPatience: z.number().int().min(0).max(100),
  /**
   * Persisted mood (0-100) carried across games/seasons when the run has
   * a `persistedMorale` store. Absent on legacy saves; the derived morale
   * board remains the display fallback for those players.
   */
  persistedMood: z.number().int().min(0).max(100).optional(),
  /** Current demand-pipeline stage for this player, when mood persists. */
  demandStage: universeDemandStageSchema.optional(),
  /** Season year the persisted mood was last advanced in (season decay). */
  moodSeasonYear: z.number().int().min(1900).max(2100).optional(),
  contract: universeContractSchema,
  identity: universePlayerIdentitySchema.optional(),
  /** Generated-profile flavor carried from a synthetic prospect, when known. */
  hometown: z.string().min(1).max(64).optional(),
  country: z.string().min(1).max(48).optional(),
  nickname: z.string().min(1).max(64).nullable().optional(),
  /** Catalog identity carried by Rebuild Rush scenario imports (absent on ordinary players). */
  sourcePlayerId: z.string().min(1).max(64).optional(),
  /** Authoring season of a Rebuild Rush historical/current import, e.g. 2012-13. */
  sourceSeasonKey: z.string().min(1).max(16).optional(),
  /** Scenario-scoped identity for duplicate imports, e.g. lebron-miami. */
  scenarioIdentity: z.string().min(1).max(48).optional(),
  /** Optional scenario group used by objectives and retention rules, e.g. lebrons. */
  scenarioGroup: z.string().min(1).max(48).optional(),
  /**
   * Permanent Faces.js appearance for generated (non-historical) players,
   * generated once at creation and preserved for the player's career.
   * Absent on historical players (real headshots win) — the schema
   * transform below derives one for legacy generated saves.
   */
  appearance: playerAppearanceConfigSchema.optional(),
  /**
   * Legacy dealt portrait-deck descriptor (pre-Faces.js saves only).
   * Accepted on parse and stripped by the transform into `appearance`;
   * never written by current factories.
   */
  portrait: prospectPortraitDescriptorSchema.optional(),
  /**
   * Roster slot the contract occupies. Absent on pre-roster-rules saves and
   * factory fixtures; those players are standard-slot players.
   */
  rosterSlot: z.enum(['standard', 'two-way', 'ten-day']).optional(),
  /** Regular-season slot at which a 10-day contract expires (null otherwise). */
  tenDayExpiresAtSlot: z.number().int().min(0).max(200).nullable().optional(),
  /** Consecutive 10-day stints with `tenDayTeamId` this season. */
  consecutiveTenDayStints: z.number().int().min(0).max(10).optional(),
  tenDayTeamId: franchiseIdSchema.nullable().optional(),
});
export const universePlayerSchema = universePlayerBaseSchema.transform((player) => migrateUniversePlayerAppearance(player));
export type UniversePlayer = z.infer<typeof universePlayerSchema>;
type UniversePlayerInput = z.infer<typeof universePlayerBaseSchema>;

/**
 * Convert a legacy dealt portrait (or a pre-portrait generated record)
 * into the permanent Faces.js appearance, stripping the legacy field.
 * Runs inside the schema transform so every save boundary (load, worker
 * round-trip, command commit) converges old saves onto the new identity
 * without a version bump. Idempotent: a player who already carries an
 * appearance — and no legacy descriptor — is returned untouched, and an
 * existing appearance is never regenerated. Historical players (catalog
 * ids, real headshots) never gain a generated face.
 */
export function migrateUniversePlayerAppearance(player: UniversePlayerInput): Omit<UniversePlayerInput, 'portrait'> {
  if (player.portrait === undefined && player.appearance !== undefined) return player;
  if (player.portrait !== undefined) {
    const { portrait: legacy, ...rest } = player;
    return { ...rest, appearance: player.appearance ?? appearanceFromLegacyPortrait(legacy, String(player.playerId)) };
  }
  // Rebuild Rush historical/current catalog imports carry a source identity
  // and resolve through shared real-player artwork; they must never gain a
  // generated Faces.js fallback just because the simulation id is `rr-`.
  if (player.sourcePlayerId !== undefined && player.sourceSeasonKey !== undefined) return player;
  const id = String(player.playerId);
  if (id.startsWith('hs-') || id.startsWith('rr-') || id.startsWith('pg-')) {
    return { ...player, appearance: appearanceFromSeed(id, { age: player.age, heightInches: player.heightInches }) };
  }
  return player;
}
export type UniverseRosterSlot = NonNullable<UniversePlayer['rosterSlot']>;

/** Ability a legacy player already displayed, in whatever model produced it. */
export function ratingModelTargetOverallFor(player: Pick<UniversePlayer, 'summaryRatings' | 'overallReview'>): number {
  return player.overallReview?.abilityOverall ?? player.summaryRatings.overallRating;
}

/**
 * Provenance for a player whose record predates the explicit field.
 * Direct catalog imports always carry their simulation anchors (the
 * packaged catalog does so for every record) and are minted under catalog
 * ids; synthetic players use the `hs-` id scheme; historical draft
 * graduates keep a catalog id but never carry anchors (graduation does
 * not copy them) and always carry a draft year. Those signals separate
 * the populations reliably. The mapped-vs-stored overall gap does *not*
 * separate direct imports (canonical overalls legitimately sit several
 * points from mapped ability on roughly half of all historical records),
 * so deviation alone must never rewrite an import — it only decides
 * whether a *generated-origin* record needs shifting.
 */
export function ratingProvenanceForPlayer(
  player: Pick<UniversePlayer, 'anchors' | 'reconstructedThreePoint' | 'playerId' | 'draftYear' | 'ratingProvenance'>,
): UniversePlayerRatingProvenance {
  if (player.anchors !== undefined || player.reconstructedThreePoint !== undefined) return 'historical-catalog';
  if (String(player.playerId).startsWith('hs-')) return 'generated';
  if (player.draftYear !== null) return 'historical-draft';
  return player.ratingProvenance ?? 'historical-catalog';
}

/**
 * Bring a pre-calibration player's record onto the current rating model.
 * Direct historical-catalog players are stamped compatible and never
 * shifted — a fresh import of the same player is stamped at creation, so
 * attribute identity must not depend on whether the record arrived via a
 * save. Generated-origin players (synthetic and historical-draft) are
 * shifted uniformly onto the overall they already displayed (their
 * evaluated ability when a review exists), preserving relative strengths,
 * weaknesses, split deltas, potential, peak and history. Every classified
 * player is stamped (version + provenance) so later development drift can
 * never make an already-compatible player suddenly eligible for migration
 * on a reload.
 *
 * One correction lives here: for a brief window, historical draft
 * graduates were stamped `historical-catalog` at graduation, which would
 * exempt legacy-scale attributes forever. A record claiming catalog
 * provenance but carrying no anchors, a draft year, and a mapped ability
 * far from its displayed overall is a draft graduate mis-stamped that
 * way — direct imports always carry anchors, so reclassifying it as
 * `historical-draft` and recalibrating is safe.
 */
export function migrateUniversePlayerRatingModel(player: UniversePlayer): UniversePlayer {
  // Fast path: fully stamped records are untouched unless they carry the
  // mis-stamped graduate signature (catalog claim, no anchors, a draft
  // year), which only the deviation check below can confirm or clear.
  const possiblyMisStampedGraduate =
    player.ratingProvenance === 'historical-catalog' &&
    player.anchors === undefined &&
    player.reconstructedThreePoint === undefined &&
    player.draftYear !== null;
  if (
    player.ratingModelVersion === UNIVERSE_PLAYER_RATING_MODEL_VERSION &&
    player.ratingProvenance !== undefined &&
    !possiblyMisStampedGraduate
  ) {
    return player;
  }
  const targetOverall = ratingModelTargetOverallFor(player);
  const mapped = summaryRatingsOfRatings(
    player.detailedRatings,
    player.tendencies,
    undefined,
    ratingPositionGroupOf(player.positions.playable),
  ).overallRating;
  const deviation = Math.abs(mapped - targetOverall);
  let provenance = ratingProvenanceForPlayer(player);
  if (possiblyMisStampedGraduate && provenance === 'historical-catalog' && deviation > 2) {
    provenance = 'historical-draft';
  }
  if (
    player.ratingModelVersion === UNIVERSE_PLAYER_RATING_MODEL_VERSION &&
    player.ratingProvenance !== undefined &&
    provenance === player.ratingProvenance
  ) {
    return player;
  }
  if (provenance === 'historical-catalog') {
    return { ...player, ratingModelVersion: UNIVERSE_PLAYER_RATING_MODEL_VERSION, ratingProvenance: provenance };
  }
  if (deviation <= 2) {
    return { ...player, ratingModelVersion: UNIVERSE_PLAYER_RATING_MODEL_VERSION, ratingProvenance: provenance };
  }
  return {
    ...player,
    detailedRatings: shiftRatingsToDisplayedOverall({
      ratings: player.detailedRatings,
      tendencies: player.tendencies,
      positions: player.positions.playable,
      targetOverall,
    }),
    ratingModelVersion: UNIVERSE_PLAYER_RATING_MODEL_VERSION,
    ratingProvenance: provenance,
  };
}
