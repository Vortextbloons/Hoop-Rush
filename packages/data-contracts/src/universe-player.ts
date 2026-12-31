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
import {
  seasonDraftCandidateDurabilitySchema,
  seasonDraftCandidateStaminaSchema,
} from './season-draft-catalog.ts';
import { scoutingLevelSchema } from './draft-lab.ts';
import { offseasonContractTypeSchema } from './offseason.ts';
import { progressionTrajectorySchema } from './player-progression.ts';
import { prospectPortraitDescriptorSchema } from './prospect-portrait.ts';
import { _assetIdSchema, _nonnegativeInt, _shortName } from './universe-core.ts';

export const hotSeatContractOptionTypeSchema = z.enum([
  'none',
  'team',
  'player',
  'early-termination',
]);
export type HotSeatContractOptionType = z.infer<typeof hotSeatContractOptionTypeSchema>;

export const hotSeatContractSchema = z.object({
  salaryDollars: _nonnegativeInt,
  yearsRemaining: z.number().int().min(1).max(5),
  optionType: hotSeatContractOptionTypeSchema,
  rookieScale: z.boolean(),
  birdRights: z.boolean(),
  contractType: offseasonContractTypeSchema.optional(),
  signedSeasonKey: seasonKeySchema.optional(),
  /** Full annual salary schedule (year 1 at index 0) when the deal carries raises. */
  salaryScheduleDollars: z.array(_nonnegativeInt).min(1).max(5).optional(),
  annualRaisePercent: z.number().min(0).max(8).optional(),
  noTradeClause: z.boolean().optional(),
  rookieScalePick: z.number().int().min(1).max(60).optional(),
});
export type HotSeatContract = z.infer<typeof hotSeatContractSchema>;

export const hotSeatPositionsSchema = z
  .object({
    primary: positionSchema,
    secondary: z.array(positionSchema).max(4),
    playable: positionUnionSchema,
  })
  .superRefine((positions, ctx) => {
    if (!positions.playable.includes(positions.primary)) {
      addIssue(ctx, ['playable'], 'playable positions must include the primary position');
    }
  });
export type HotSeatPositions = z.infer<typeof hotSeatPositionsSchema>;

/** How a prospect trains and absorbs coaching. Drives progression growth. */
export const HOT_SEAT_WORK_ETHIC_TIERS = [
  'relentless',
  'driven',
  'steady',
  'inconsistent',
  'low',
] as const;
export const hotSeatWorkEthicTierSchema = z.enum(HOT_SEAT_WORK_ETHIC_TIERS);
export type HotSeatWorkEthicTier = z.infer<typeof hotSeatWorkEthicTierSchema>;

/** Locker-room character. Drives patience swings and mentorship effects. */
export const HOT_SEAT_CHARACTER_TIERS = [
  'leader',
  'professional',
  'competitive',
  'quiet',
  'volatile',
  'immature',
] as const;
export const hotSeatCharacterTierSchema = z.enum(HOT_SEAT_CHARACTER_TIERS);
export type HotSeatCharacterTier = z.infer<typeof hotSeatCharacterTierSchema>;

export const HOT_SEAT_INJURY_HISTORY_TIERS = [
  'clean',
  'minor',
  'recurrent',
  'major-answered',
  'major-red-flag',
] as const;
export const hotSeatInjuryHistoryTierSchema = z.enum(HOT_SEAT_INJURY_HISTORY_TIERS);
export type HotSeatInjuryHistoryTier = z.infer<typeof hotSeatInjuryHistoryTierSchema>;

export const HOT_SEAT_BODY_TYPES = [
  'compact',
  'balanced',
  'stocky',
  'lanky',
  'long',
  'powerful',
] as const;
export const hotSeatBodyTypeSchema = z.enum(HOT_SEAT_BODY_TYPES);
export type HotSeatBodyType = z.infer<typeof hotSeatBodyTypeSchema>;

export const HOT_SEAT_PROSPECT_TRAITS = [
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
export const hotSeatProspectTraitSchema = z.enum(HOT_SEAT_PROSPECT_TRAITS);
export type HotSeatProspectTrait = z.infer<typeof hotSeatProspectTraitSchema>;

export const hotSeatCombineMeasurablesSchema = z.object({
  verticalInches: z.number().min(15).max(55).nullable(),
  laneAgilitySeconds: z.number().min(8).max(16).nullable(),
  threeQuarterSprintSeconds: z.number().min(2.5).max(4.5).nullable(),
  benchPressReps: z.number().int().min(0).max(35).nullable(),
  wingspanInches: z.number().int().min(62).max(104).nullable(),
  standingReachInches: z.number().int().min(68).max(122).nullable(),
});
export type HotSeatCombineMeasurables = z.infer<typeof hotSeatCombineMeasurablesSchema>;

/**
 * Full prospect identity: the durable persona a drafted player carries into
 * development and sim. Scores are true values on the prospect; the fogged
 * scout report (`hotSeatScoutReportSchema`) is what the draft room sees.
 * Optional on older saves/fixtures, always populated by the factories.
 */
export const hotSeatPlayerIdentitySchema = z
  .object({
    archetypeDetail: z.string().min(1).max(64),
    originLabel: z.string().min(1).max(64),
    bodyType: hotSeatBodyTypeSchema,
    wingspanInches: z.number().int().min(62).max(104).nullable(),
    combine: hotSeatCombineMeasurablesSchema,
    strengths: z.array(z.string().min(1).max(48)).min(1).max(4),
    weaknesses: z.array(z.string().min(1).max(48)).min(1).max(4),
    swingSkill: z.string().min(1).max(64),
    workEthicTier: hotSeatWorkEthicTierSchema,
    workEthicScore: z.number().int().min(0).max(100),
    characterTier: hotSeatCharacterTierSchema,
    characterScore: z.number().int().min(0).max(100),
    coachabilityScore: z.number().int().min(0).max(100),
    competitivenessScore: z.number().int().min(0).max(100),
    injuryHistoryTier: hotSeatInjuryHistoryTierSchema,
    injuryHistoryNote: z.string().min(1).max(96),
    injuryGamesMissed: z.number().int().min(0).max(240),
    traits: z.array(hotSeatProspectTraitSchema).max(4),
  })
  .superRefine((identity, ctx) => {
    if (new Set(identity.traits).size !== identity.traits.length) {
      addIssue(ctx, ['traits'], 'identity traits cannot repeat');
    }
  });
export type HotSeatPlayerIdentity = z.infer<typeof hotSeatPlayerIdentitySchema>;
/** Prospect identity is the same durable persona carried onto the roster. */
export type HotSeatProspectIdentity = HotSeatPlayerIdentity;

const reportedWorkEthicTierSchema = z.enum([...HOT_SEAT_WORK_ETHIC_TIERS, 'unknown']);
const reportedCharacterTierSchema = z.enum([...HOT_SEAT_CHARACTER_TIERS, 'unknown']);
const reportedInjuryTierSchema = z.enum([...HOT_SEAT_INJURY_HISTORY_TIERS, 'unknown']);

/**
 * Fogged draft-room report. Tiers/scores/combine numbers are estimates whose
 * fidelity follows the scouting level: basic scouting hides character and
 * most combine data; a full workout verifies them. `null` means "not yet
 * learned" — the UI must say so rather than invent a value.
 */
export const hotSeatScoutReportSchema = z.object({
  prospectId: _assetIdSchema,
  scoutingLevel: scoutingLevelSchema,
  archetypeDetail: z.string().min(1).max(64),
  originLabel: z.string().min(1).max(64),
  bodyType: hotSeatBodyTypeSchema,
  wingspanInches: z.number().int().min(62).max(104).nullable(),
  combine: hotSeatCombineMeasurablesSchema,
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
  traits: z.array(hotSeatProspectTraitSchema).max(4),
  confidenceNote: z.string().min(1).max(240).optional(),
});
export type HotSeatScoutReport = z.infer<typeof hotSeatScoutReportSchema>;

/**
 * Per-season stat line captured alongside the ratings snapshot: the rate
 * stats a career chart needs, precomputed from the completed regular season.
 * Optional on entries from saves made before stat history existed.
 */
export const hotSeatDevelopmentStatsSchema = z.object({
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
export type HotSeatDevelopmentStats = z.infer<typeof hotSeatDevelopmentStatsSchema>;

/**
 * One offseason's development snapshot: the ratings a player carried
 * through the completed season, recorded by progression before they are
 * overwritten. Read-only history for the profile timeline; absent on
 * pre-history saves and players who have not yet been through an offseason.
 */
export const hotSeatDevelopmentEntrySchema = z.object({
  seasonYear: z.number().int().min(1900).max(2100),
  seasonKey: z.string().min(1).max(16),
  age: z.number().int().min(18).max(45),
  overall: z.number().int().min(0).max(100),
  offense: z.number().int().min(0).max(100),
  defense: z.number().int().min(0).max(100),
  potentialOverall: z.number().int().min(0).max(100),
  stats: hotSeatDevelopmentStatsSchema.optional(),
});
export type HotSeatDevelopmentEntry = z.infer<typeof hotSeatDevelopmentEntrySchema>;

/**
 * Escalation stages for the persisted morale pipeline: a disgruntled
 * player's demand arc from first grumbles to a formal trade demand.
 * Optional on the player — absent on legacy saves and on players whose
 * mood has never been persisted.
 */
export const HOT_SEAT_DEMAND_STAGES = [
  'content',
  'grumbling',
  'role-pushback',
  'press-leak',
  'formal-demand',
] as const;
export const hotSeatDemandStageSchema = z.enum(HOT_SEAT_DEMAND_STAGES);
export type HotSeatDemandStage = z.infer<typeof hotSeatDemandStageSchema>;

export const hotSeatPlayerSchema = z.object({
  playerId: playerIdSchema,
  playerVersionId: playerVersionIdSchema,
  displayName: _shortName,
  teamId: franchiseIdSchema,
  age: z.number().int().min(18).max(45),
  positions: hotSeatPositionsSchema,
  heightInches: z.number().int().min(60).max(96).nullable(),
  weightLbs: z.number().int().min(120).max(400).nullable(),
  summaryRatings: summaryRatingsSchema,
  detailedRatings: simulationRatingsSchema,
  tendencies: simulationTendenciesSchema,
  stamina: seasonDraftCandidateStaminaSchema,
  durability: seasonDraftCandidateDurabilitySchema,
  anchors: simulationAnchorsSchema.optional(),
  reconstructedThreePoint: reconstructedThreePointProfileSchema.optional(),
  isRookie: z.boolean(),
  draftYear: z.number().int().min(1900).max(2100).nullable(),
  trajectory: progressionTrajectorySchema,
  peakOverall: z.number().min(0).max(100),
  potentialOverall: z.number().min(0).max(100),
  /** Per-offseason rating snapshots, oldest first; absent until first progression. */
  developmentHistory: z.array(hotSeatDevelopmentEntrySchema).max(20).optional(),
  starPatience: z.number().int().min(0).max(100),
  /**
   * Persisted mood (0-100) carried across games/seasons when the run has
   * a `persistedMorale` store. Absent on legacy saves; the derived morale
   * board remains the display fallback for those players.
   */
  persistedMood: z.number().int().min(0).max(100).optional(),
  /** Current demand-pipeline stage for this player, when mood persists. */
  demandStage: hotSeatDemandStageSchema.optional(),
  /** Season year the persisted mood was last advanced in (season decay). */
  moodSeasonYear: z.number().int().min(1900).max(2100).optional(),
  contract: hotSeatContractSchema,
  identity: hotSeatPlayerIdentitySchema.optional(),
  /** Generated-profile flavor carried from a synthetic prospect, when known. */
  hometown: z.string().min(1).max(64).optional(),
  country: z.string().min(1).max(48).optional(),
  nickname: z.string().min(1).max(64).nullable().optional(),
  /**
   * Dealt portrait-deck descriptor for generated (non-historical) players.
   * Absent on historical sorts and pre-portrait saves; rendering falls back
   * to shared-art photos, then the monogram well.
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
export type HotSeatPlayer = z.infer<typeof hotSeatPlayerSchema>;
export type HotSeatRosterSlot = NonNullable<HotSeatPlayer['rosterSlot']>;
