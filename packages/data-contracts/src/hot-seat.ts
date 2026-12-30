import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { franchiseIdSchema, idSchema, playerIdSchema, seedSchema, seasonKeySchema } from './ids.ts';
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
import {
  lotteryRevealEntrySchema,
  pickConveyanceSchema,
  pickProtectionSchema,
  prospectSkillRatingsSchema,
  resolvedLotteryPickSchema,
  scoutingLevelSchema,
} from './draft-lab.ts';
import { tradeGmPersonalitySchema } from './trade.ts';
import {
  offseasonContractOfferSchema,
  offseasonContractTypeSchema,
  offseasonExtensionSchema,
  offseasonMotivationSchema,
  offseasonOptionDecisionSchema,
  offseasonOptionTypeSchema,
  offseasonSigningSchema,
  offseasonWaveSchema,
  offseasonWaveSummarySchema,
  starPatienceEventSchema,
} from './offseason.ts';
import { progressionTrajectorySchema } from './player-progression.ts';
import { rewritePlayoffFinishSchema, rewritePlayoffSeriesSchema } from './rewrite.ts';
import { HOT_SEAT_STATE_SCHEMA_VERSION } from './hot-seat-versions.ts';
import { LINEUP_PAIR_MAX, lineupPairFactSchema, lineupPairOmittedSchema } from './lineup-facts.ts';

export {
  HOT_SEAT_DRAFT_CLASS_VERSION,
  HOT_SEAT_DRAFT_WORKOUT_LIMIT,
  HOT_SEAT_MAX_HISTORY_SEASONS,
  HOT_SEAT_MAX_ROSTER_SIZE,
  HOT_SEAT_MIN_ROSTER_SIZE,
  HOT_SEAT_STATE_SCHEMA_VERSION,
  HOT_SEAT_TRADE_DEADLINE_SLOT,
} from './hot-seat-versions.ts';

const idString = z.string().min(1).max(64);
const shortName = z.string().min(1).max(96);
const nonnegativeInt = z.number().int().nonnegative();
const isoDateTime = z.string().min(1).max(64);
const assetIdSchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9][a-z0-9._:-]*$/);

export const HOT_SEAT_SCENARIO_IDS = ['okc-2012', 'phi-2013', 'bkn-2013', 'sas-2023'] as const;
export const hotSeatScenarioIdSchema = z.enum(HOT_SEAT_SCENARIO_IDS);
export type HotSeatScenarioId = z.infer<typeof hotSeatScenarioIdSchema>;

export const HOT_SEAT_PHASES = [
  'regular-season',
  'playoffs',
  'lottery-and-draft',
  'options-extensions-fa',
  'progression-and-retirements',
  'next-season-setup',
] as const;
export const hotSeatPhaseSchema = z.enum(HOT_SEAT_PHASES);
export type HotSeatPhase = z.infer<typeof hotSeatPhaseSchema>;

export const HOT_SEAT_STATUSES = ['active', 'completed', 'fired', 'continued'] as const;
export const hotSeatStatusSchema = z.enum(HOT_SEAT_STATUSES);
export type HotSeatStatus = z.infer<typeof hotSeatStatusSchema>;

export const hotSeatContractOptionTypeSchema = z.enum(['none', 'team', 'player']);
export type HotSeatContractOptionType = z.infer<typeof hotSeatContractOptionTypeSchema>;

export const hotSeatContractSchema = z.object({
  salaryDollars: nonnegativeInt,
  yearsRemaining: z.number().int().min(1).max(5),
  optionType: hotSeatContractOptionTypeSchema,
  rookieScale: z.boolean(),
  birdRights: z.boolean(),
  contractType: offseasonContractTypeSchema.optional(),
  signedSeasonKey: seasonKeySchema.optional(),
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

export const hotSeatPlayerSchema = z.object({
  playerId: playerIdSchema,
  playerVersionId: playerVersionIdSchema,
  displayName: shortName,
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
  starPatience: z.number().int().min(0).max(100),
  contract: hotSeatContractSchema,
});
export type HotSeatPlayer = z.infer<typeof hotSeatPlayerSchema>;

export const hotSeatTeamSchema = z.object({
  teamId: franchiseIdSchema,
  displayName: shortName,
  abbreviation: z.string().min(1).max(8),
  conference: z.enum(['east', 'west']),
  gmPersonality: tradeGmPersonalitySchema,
});
export type HotSeatTeam = z.infer<typeof hotSeatTeamSchema>;

const draftAssetBaseShape = {
  pickId: assetIdSchema,
  round: z.union([z.literal(1), z.literal(2)]),
  draftYear: z.number().int().min(1900).max(2100),
  protection: pickProtectionSchema,
  ownerTeamId: franchiseIdSchema,
};

export const hotSeatDraftPickAssetSchema = z.object({
  ...draftAssetBaseShape,
  kind: z.literal('pick'),
  originalTeamId: franchiseIdSchema,
});
export type HotSeatDraftPickAsset = z.infer<typeof hotSeatDraftPickAssetSchema>;

export const hotSeatDraftSwapAssetSchema = z.object({
  ...draftAssetBaseShape,
  kind: z.literal('swap'),
  counterpartyTeamId: franchiseIdSchema,
});
export type HotSeatDraftSwapAsset = z.infer<typeof hotSeatDraftSwapAssetSchema>;

export const hotSeatDraftAssetSchema = z.discriminatedUnion('kind', [
  hotSeatDraftPickAssetSchema,
  hotSeatDraftSwapAssetSchema,
]);
export type HotSeatDraftAsset = z.infer<typeof hotSeatDraftAssetSchema>;

export const hotSeatProspectSchema = z
  .object({
    prospectId: assetIdSchema,
    displayName: shortName,
    primaryPosition: positionSchema,
    playablePositions: z.array(positionSchema).min(1).max(5),
    age: z.number().int().min(18).max(30),
    trueOverall: z.number().int().min(40).max(99),
    trueFloorOverall: z.number().int().min(40).max(99),
    trueCeilingOverall: z.number().int().min(40).max(99),
    skills: prospectSkillRatingsSchema,
    compArchetype: z.string().min(1).max(48),
    detailedRatings: simulationRatingsSchema,
    tendencies: simulationTendenciesSchema,
    summaryRatings: summaryRatingsSchema,
    stamina: seasonDraftCandidateStaminaSchema,
    durability: seasonDraftCandidateDurabilitySchema,
    heightInches: z.number().int().min(60).max(96).nullable(),
    weightLbs: z.number().int().min(120).max(400).nullable(),
    historicalPlayerId: z.string().min(1).max(80).optional(),
  })
  .superRefine((prospect, ctx) => {
    if (prospect.trueFloorOverall > prospect.trueOverall) {
      addIssue(ctx, ['trueFloorOverall'], 'trueFloorOverall must be <= trueOverall');
    }
    if (prospect.trueOverall > prospect.trueCeilingOverall) {
      addIssue(ctx, ['trueCeilingOverall'], 'trueOverall must be <= trueCeilingOverall');
    }
    if (!prospect.playablePositions.includes(prospect.primaryPosition)) {
      addIssue(ctx, ['playablePositions'], 'playable positions must include the primary position');
    }
  });
export type HotSeatProspect = z.infer<typeof hotSeatProspectSchema>;

export const hotSeatTrainingIntensitySchema = z.enum(['light', 'standard', 'heavy']);
export type HotSeatTrainingIntensity = z.infer<typeof hotSeatTrainingIntensitySchema>;

export const HOT_SEAT_STARTING_FIVE_SIZE = 5 as const;
export const HOT_SEAT_MAX_PLAYER_MINUTES = 48 as const;
export const HOT_SEAT_MINUTE_TOTAL = 240 as const;

export const hotSeatCoachingSchema = z
  .object({
    startingFive: z.array(playerIdSchema).max(HOT_SEAT_STARTING_FIVE_SIZE).optional(),
    minuteTargets: z
      .record(idString, z.number().int().min(0).max(HOT_SEAT_MAX_PLAYER_MINUTES))
      .optional(),
    developmentPlayerId: playerIdSchema.nullable().optional(),
    trainingIntensity: hotSeatTrainingIntensitySchema.optional(),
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
  clockYears: z.number().int().min(4).max(5),
  startedSeasonYear: z.number().int().min(1900).max(2100),
  tradeDeadlineSlot: z.number().int().min(50).max(55),
  ownerMandate: hotSeatMandateSchema,
  stretchBadge: hotSeatStretchBadgeSchema.nullable(),
  stretchBadges: z.array(hotSeatStretchBadgeSchema).max(20).default([]),
  scenarioId: z.string().min(1).max(64).optional(),
});
export type HotSeatHeader = z.infer<typeof hotSeatHeaderSchema>;

const ledgerEntryBase = {
  entryId: z.string().min(1).max(96),
  seasonKey: seasonKeySchema,
};

export const hotSeatTradeLedgerEntrySchema = z.object({
  ...ledgerEntryBase,
  kind: z.literal('trade'),
  partnerTeamId: franchiseIdSchema,
  partnerTeamName: shortName,
  outgoingPlayerNames: z.array(shortName).max(15),
  incomingPlayerNames: z.array(shortName).max(15),
  outgoingAssetLabels: z.array(z.string().min(1).max(120)).max(15),
  incomingAssetLabels: z.array(z.string().min(1).max(120)).max(15),
  netValueGain: z.number(),
  note: z.string().min(1).max(320),
});
export type HotSeatTradeLedgerEntry = z.infer<typeof hotSeatTradeLedgerEntrySchema>;

export const hotSeatDraftLedgerEntrySchema = z.object({
  ...ledgerEntryBase,
  kind: z.literal('draft-pick'),
  pickId: assetIdSchema,
  pickNumber: z.number().int().min(1).max(60),
  round: z.union([z.literal(1), z.literal(2)]),
  prospectId: assetIdSchema,
  prospectName: shortName,
  teamId: franchiseIdSchema,
  teamName: shortName,
  trueOverall: z.number().int().min(40).max(99),
  scoutedOverall: z.number().int().min(40).max(99),
  historicalPlayerId: z.string().min(1).max(80).optional(),
  note: z.string().min(1).max(320),
});
export type HotSeatDraftLedgerEntry = z.infer<typeof hotSeatDraftLedgerEntrySchema>;

export const hotSeatGmLedgerEntrySchema = z.discriminatedUnion('kind', [
  hotSeatTradeLedgerEntrySchema,
  hotSeatDraftLedgerEntrySchema,
]);
export type HotSeatGmLedgerEntry = z.infer<typeof hotSeatGmLedgerEntrySchema>;

export const hotSeatLeagueTransactionSchema = z.object({
  transactionId: z.string().min(1).max(96),
  seasonKey: seasonKeySchema,
  slot: z.number().int().min(0).max(82).nullable(),
  kind: z.literal('ai-trade'),
  teamAId: franchiseIdSchema,
  teamAName: shortName,
  teamBId: franchiseIdSchema,
  teamBName: shortName,
  teamAOutgoingPlayerNames: z.array(shortName).max(10),
  teamAOutgoingAssetLabels: z.array(z.string().min(1).max(120)).max(10),
  teamBOutgoingPlayerNames: z.array(shortName).max(10),
  teamBOutgoingAssetLabels: z.array(z.string().min(1).max(120)).max(10),
  teamANetGain: z.number(),
  teamBNetGain: z.number(),
  summary: z.string().min(1).max(320),
});
export type HotSeatLeagueTransaction = z.infer<typeof hotSeatLeagueTransactionSchema>;

/**
 * One played player's compact line from a single game. `displayName` and
 * `teamId` are a snapshot from tip-off so the line still reads correctly
 * after later trades or renames. Only present on user-team games.
 */
export const hotSeatGameBoxScoreLineSchema = z.object({
  playerId: playerIdSchema,
  teamId: franchiseIdSchema,
  displayName: shortName,
  seconds: nonnegativeInt,
  points: nonnegativeInt,
  rebounds: nonnegativeInt,
  assists: nonnegativeInt,
  steals: nonnegativeInt,
  blocks: nonnegativeInt,
  turnovers: nonnegativeInt,
  fgm: nonnegativeInt,
  fga: nonnegativeInt,
  tpm: nonnegativeInt,
  tpa: nonnegativeInt,
  ftm: nonnegativeInt,
  fta: nonnegativeInt,
});
export type HotSeatGameBoxScoreLine = z.infer<typeof hotSeatGameBoxScoreLineSchema>;

export const hotSeatGameLargestDeficitSchema = z.object({
  home: nonnegativeInt,
  away: nonnegativeInt,
});
export type HotSeatGameLargestDeficit = z.infer<typeof hotSeatGameLargestDeficitSchema>;

export const hotSeatInjuryEventSchema = z.object({
  eventId: z.string().min(1).max(96),
  seasonKey: seasonKeySchema,
  seasonYear: z.number().int().min(1900).max(2100),
  dayOffset: nonnegativeInt,
  slot: z.number().int().min(0).max(82).nullable(),
  phase: z.enum(['regular', 'playoff']),
  teamId: franchiseIdSchema,
  playerId: playerIdSchema,
  displayName: shortName,
  injuryLabel: z.string().min(1).max(64),
  gamesOut: z.number().int().min(1).max(60),
});
export type HotSeatInjuryEvent = z.infer<typeof hotSeatInjuryEventSchema>;

export const hotSeatGameLineupsSchema = z
  .object({
    side: z.enum(['home', 'away']),
    pairs: z.array(lineupPairFactSchema).max(LINEUP_PAIR_MAX),
    omittedPairs: lineupPairOmittedSchema,
  })
  .superRefine((lineups, context) => {
    const pairKeys = new Set<string>();
    for (const pair of lineups.pairs) {
      const key = `${pair.homePlayerIds.join('|')}~${pair.awayPlayerIds.join('|')}`;
      if (pairKeys.has(key)) {
        addIssue(context, ['pairs'], `Lineup pair ${key} appears twice`);
      }
      pairKeys.add(key);
    }
    if (lineups.pairs.length === 0 && lineups.omittedPairs.pairs === 0) {
      addIssue(context, ['pairs'], 'Recorded lineup pairs require at least one pair');
    }
  });
export type HotSeatGameLineups = z.infer<typeof hotSeatGameLineupsSchema>;

export const hotSeatGameSummarySchema = z
  .object({
    gameId: z.string().min(1).max(80),
    phase: z.enum(['regular', 'playoff']),
    slot: z.number().int().min(0).max(82),
    round: z.number().int().min(1).max(4).nullable(),
    seriesId: idString.nullable(),
    gameOrdinal: z.number().int().min(1).nullable(),
    dayOffset: nonnegativeInt,
    homeTeamId: franchiseIdSchema,
    awayTeamId: franchiseIdSchema,
    homePoints: nonnegativeInt,
    awayPoints: nonnegativeInt,
    overtimePeriods: nonnegativeInt,
    boxScore: z.array(hotSeatGameBoxScoreLineSchema).min(1).max(30).optional(),
    lineups: hotSeatGameLineupsSchema.optional(),
    largestDeficit: hotSeatGameLargestDeficitSchema.optional(),
  })
  .superRefine((game, ctx) => {
    if (game.boxScore !== undefined) {
      const seenPlayerIds = new Set<string>();
      const pointsByTeam = new Map<string, number>([
        [game.homeTeamId, 0],
        [game.awayTeamId, 0],
      ]);
      for (const [index, line] of game.boxScore.entries()) {
        if (seenPlayerIds.has(line.playerId)) {
          addIssue(ctx, ['boxScore', index, 'playerId'], 'box score player lines must be unique');
        }
        seenPlayerIds.add(line.playerId);
        if (!pointsByTeam.has(line.teamId)) {
          addIssue(ctx, ['boxScore', index, 'teamId'], 'box score team must be a game team');
        } else {
          pointsByTeam.set(line.teamId, (pointsByTeam.get(line.teamId) ?? 0) + line.points);
        }
        if (line.seconds <= 0) {
          addIssue(
            ctx,
            ['boxScore', index, 'seconds'],
            'box score lines only include played players',
          );
        }
        if (line.fgm > line.fga) {
          addIssue(ctx, ['boxScore', index, 'fgm'], 'field goals made cannot exceed attempts');
        }
        if (line.tpm > line.tpa || line.tpm > line.fgm) {
          addIssue(
            ctx,
            ['boxScore', index, 'tpm'],
            'threes made cannot exceed attempts or field goals',
          );
        }
        if (line.ftm > line.fta) {
          addIssue(ctx, ['boxScore', index, 'ftm'], 'free throws made cannot exceed attempts');
        }
      }
      if ((pointsByTeam.get(game.homeTeamId) ?? 0) !== game.homePoints) {
        addIssue(ctx, ['boxScore'], 'home player points must sum to home points');
      }
      if ((pointsByTeam.get(game.awayTeamId) ?? 0) !== game.awayPoints) {
        addIssue(ctx, ['boxScore'], 'away player points must sum to away points');
      }
    }
    if (game.lineups !== undefined) {
      const homePoints =
        game.lineups.pairs.reduce((total, pair) => total + pair.homePoints, 0) +
        game.lineups.omittedPairs.homePoints;
      const awayPoints =
        game.lineups.pairs.reduce((total, pair) => total + pair.awayPoints, 0) +
        game.lineups.omittedPairs.awayPoints;
      if (homePoints !== game.homePoints) {
        addIssue(ctx, ['lineups'], 'lineup pair home points must match the home score');
      }
      if (awayPoints !== game.awayPoints) {
        addIssue(ctx, ['lineups'], 'lineup pair away points must match the away score');
      }
    }
  });
export type HotSeatGameSummary = z.infer<typeof hotSeatGameSummarySchema>;

export const hotSeatPlayerSeasonStatsSchema = z.object({
  playerId: playerIdSchema,
  teamId: franchiseIdSchema,
  gamesPlayed: nonnegativeInt,
  starts: nonnegativeInt,
  seconds: nonnegativeInt,
  points: nonnegativeInt,
  rebounds: nonnegativeInt,
  offRebounds: nonnegativeInt,
  assists: nonnegativeInt,
  steals: nonnegativeInt,
  blocks: nonnegativeInt,
  turnovers: nonnegativeInt,
  fouls: nonnegativeInt,
  fgm: nonnegativeInt,
  fga: nonnegativeInt,
  tpm: nonnegativeInt,
  tpa: nonnegativeInt,
  ftm: nonnegativeInt,
  fta: nonnegativeInt,
});
export type HotSeatPlayerSeasonStats = z.infer<typeof hotSeatPlayerSeasonStatsSchema>;

export const hotSeatAwardWinnerSchema = z.object({
  awardId: z.string().min(1).max(48),
  title: z.string().min(1).max(64),
  playerId: playerIdSchema.nullable(),
  displayName: shortName.nullable(),
  teamId: franchiseIdSchema,
  teamName: shortName,
  statLine: z.string().min(1).max(200),
});
export type HotSeatAwardWinner = z.infer<typeof hotSeatAwardWinnerSchema>;

export const hotSeatHonorTeamSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().min(1).max(96),
  players: z.array(hotSeatAwardWinnerSchema).max(15),
});
export type HotSeatHonorTeam = z.infer<typeof hotSeatHonorTeamSchema>;

export const hotSeatAwardRaceSchema = z.object({
  awardId: z.string().min(1).max(48),
  title: z.string().min(1).max(64),
  candidates: z.array(hotSeatAwardWinnerSchema).max(5),
  reason: z.string().min(1).max(240).optional(),
});
export type HotSeatAwardRace = z.infer<typeof hotSeatAwardRaceSchema>;

export const hotSeatAwardsLockSchema = z.object({
  races: z.array(hotSeatAwardRaceSchema).max(8),
  winners: z.array(hotSeatAwardWinnerSchema).max(8),
  honorTeams: z.array(hotSeatHonorTeamSchema).max(12),
});
export type HotSeatAwardsLock = z.infer<typeof hotSeatAwardsLockSchema>;

export const hotSeatPlayerHealthSchema = z.object({
  playerId: playerIdSchema,
  fatigue: z.number().min(0).max(100),
  injuryGamesRemaining: nonnegativeInt.max(60),
  injuryLabel: z.string().min(1).max(64).nullable(),
  gamesMissed: nonnegativeInt,
  totalMinutes: z.number().min(0),
  gamesPlayed: nonnegativeInt,
});
export type HotSeatPlayerHealth = z.infer<typeof hotSeatPlayerHealthSchema>;

export const hotSeatTeamHealthSchema = z.object({
  teamId: franchiseIdSchema,
  players: z.record(idString, hotSeatPlayerHealthSchema),
  trainingLoad: z.number().min(0).max(100),
});
export type HotSeatTeamHealth = z.infer<typeof hotSeatTeamHealthSchema>;

export const hotSeatSeasonStateSchema = z.object({
  completedRegularSlots: z.number().int().min(0).max(82),
  games: z.array(hotSeatGameSummarySchema),
  playerStats: z.array(hotSeatPlayerSeasonStatsSchema),
  health: z.record(idString, hotSeatTeamHealthSchema),
  regularPlayerStats: z.array(hotSeatPlayerSeasonStatsSchema).optional(),
  priorRegularStats: z.array(hotSeatPlayerSeasonStatsSchema).optional(),
  allStarTeams: z.array(hotSeatHonorTeamSchema).max(4).optional(),
  regularAwards: hotSeatAwardsLockSchema.optional(),
  finalsPlayerStats: z.array(hotSeatPlayerSeasonStatsSchema).optional(),
  finalsMvp: hotSeatAwardWinnerSchema.optional(),
});
export type HotSeatSeasonState = z.infer<typeof hotSeatSeasonStateSchema>;

export const hotSeatPlayoffStateSchema = z.object({
  totalRounds: z.number().int().min(1).max(4),
  series: z.array(rewritePlayoffSeriesSchema).max(15),
  championTeamId: franchiseIdSchema.nullable(),
  userFinish: rewritePlayoffFinishSchema.nullable(),
});
export type HotSeatPlayoffState = z.infer<typeof hotSeatPlayoffStateSchema>;

export const hotSeatLotteryResultSchema = z.object({
  reveal: z.array(lotteryRevealEntrySchema).min(1).max(14),
  conveyances: z.array(pickConveyanceSchema),
  resolvedPicks: z.array(resolvedLotteryPickSchema).min(1).max(14),
});
export type HotSeatLotteryResult = z.infer<typeof hotSeatLotteryResultSchema>;

export const hotSeatDraftOrderSlotSchema = z.object({
  pickNumber: z.number().int().min(1).max(60),
  round: z.union([z.literal(1), z.literal(2)]),
  pickId: assetIdSchema,
  originalTeamId: franchiseIdSchema,
  teamId: franchiseIdSchema,
});
export type HotSeatDraftOrderSlot = z.infer<typeof hotSeatDraftOrderSlotSchema>;

export const hotSeatDraftPickResultSchema = z.object({
  pickId: assetIdSchema,
  pickNumber: z.number().int().min(1).max(60),
  round: z.union([z.literal(1), z.literal(2)]),
  teamId: franchiseIdSchema,
  teamName: shortName,
  prospectId: assetIdSchema,
  prospectName: shortName,
  primaryPosition: positionSchema,
  age: z.number().int().min(18).max(30),
  scoutedOverall: z.number().int().min(40).max(99),
  trueOverall: z.number().int().min(40).max(99),
  historicalPlayerId: z.string().min(1).max(80).optional(),
});
export type HotSeatDraftPickResult = z.infer<typeof hotSeatDraftPickResultSchema>;

export const hotSeatDraftStateSchema = z
  .object({
    draftYear: z.number().int().min(1900).max(2100),
    classSeed: seedSchema,
    scoutingLevel: scoutingLevelSchema,
    lottery: hotSeatLotteryResultSchema,
    order: z.array(hotSeatDraftOrderSlotSchema).min(2).max(60),
    picks: z.array(hotSeatDraftPickResultSchema),
    completed: z.boolean(),
    lotteryRevealCount: z.number().int().min(0).max(14).optional(),
    workoutProspectIds: z.array(assetIdSchema).max(3).optional(),
  })
  .superRefine((draft, ctx) => {
    if (
      draft.lotteryRevealCount !== undefined &&
      draft.lotteryRevealCount > draft.lottery.reveal.length
    ) {
      addIssue(ctx, ['lotteryRevealCount'], 'lotteryRevealCount cannot exceed revealed entries');
    }
  })
  .transform((draft) => ({
    ...draft,
    lotteryRevealCount: draft.lotteryRevealCount ?? draft.lottery.reveal.length,
    workoutProspectIds: draft.workoutProspectIds ?? [],
  }));
export type HotSeatDraftState = z.infer<typeof hotSeatDraftStateSchema>;

export const hotSeatOffseasonFreeAgentSchema = z.object({
  player: hotSeatPlayerSchema,
  incumbentTeamId: franchiseIdSchema,
  incumbentTeamName: shortName,
  birdRights: z.boolean(),
  motivation: offseasonMotivationSchema,
  wave: offseasonWaveSchema,
  expectedSalaryDollars: z.number().int().positive(),
  franchisePatience: z.number().int().min(0).max(100),
});
export type HotSeatOffseasonFreeAgent = z.infer<typeof hotSeatOffseasonFreeAgentSchema>;

export const hotSeatOffseasonOptionPromptSchema = z.object({
  playerId: playerIdSchema,
  displayName: shortName,
  teamId: franchiseIdSchema,
  optionType: offseasonOptionTypeSchema,
  salaryDollars: z.number().int().nonnegative(),
  recommendation: z.string().min(1).max(320),
});
export type HotSeatOffseasonOptionPrompt = z.infer<typeof hotSeatOffseasonOptionPromptSchema>;

export const HOT_SEAT_OFFSEASON_STAGES = [
  'options-and-extensions',
  'free-agency',
  'completed',
] as const;
export const hotSeatOffseasonStageSchema = z.enum(HOT_SEAT_OFFSEASON_STAGES);
export type HotSeatOffseasonStage = z.infer<typeof hotSeatOffseasonStageSchema>;

export const hotSeatOffseasonStateSchema = z.object({
  optionDecisions: z.array(offseasonOptionDecisionSchema),
  extensions: z.array(offseasonExtensionSchema),
  signings: z.array(offseasonSigningSchema),
  waves: z.array(offseasonWaveSummarySchema),
  expiredPlayerIds: z.array(playerIdSchema),
  unsignedPlayerIds: z.array(playerIdSchema),
  completed: z.boolean(),
  stage: hotSeatOffseasonStageSchema.default('completed'),
  delegated: z.boolean().default(false),
  pendingOptions: z.array(hotSeatOffseasonOptionPromptSchema).max(30).default([]),
  freeAgents: z.array(hotSeatOffseasonFreeAgentSchema).max(400).default([]),
  userOffers: z.array(offseasonContractOfferSchema).max(60).default([]),
});
export type HotSeatOffseasonState = z.infer<typeof hotSeatOffseasonStateSchema>;

export const hotSeatRetirementRecordSchema = z.object({
  playerId: playerIdSchema,
  displayName: shortName,
  teamId: franchiseIdSchema.nullable(),
  age: z.number().int().min(16).max(60),
  overall: z.number().int().min(0).max(100),
  seasonKey: seasonKeySchema,
});
export type HotSeatRetirementRecord = z.infer<typeof hotSeatRetirementRecordSchema>;

export const hotSeatProgressionStateSchema = z.object({
  completed: z.boolean(),
  retirements: z.array(hotSeatRetirementRecordSchema),
});
export type HotSeatProgressionState = z.infer<typeof hotSeatProgressionStateSchema>;

export const hotSeatStandingRowSchema = z.object({
  teamId: franchiseIdSchema,
  displayName: shortName,
  abbreviation: z.string().min(1).max(8),
  conference: z.enum(['east', 'west']),
  wins: nonnegativeInt,
  losses: nonnegativeInt,
  pointsFor: nonnegativeInt,
  pointsAgainst: nonnegativeInt,
  seed: z.number().int().min(1).max(30),
  qualified: z.boolean(),
});
export type HotSeatStandingRow = z.infer<typeof hotSeatStandingRowSchema>;

export const hotSeatPlayerLeaderSchema = z.object({
  category: z.enum(['points', 'rebounds', 'assists']),
  playerId: playerIdSchema,
  displayName: shortName,
  teamId: franchiseIdSchema,
  teamName: shortName,
  value: z.number(),
  displayValue: z.string().min(1).max(32),
});
export type HotSeatPlayerLeader = z.infer<typeof hotSeatPlayerLeaderSchema>;

export const HOT_SEAT_PLAYER_GAME_RECORD_CATEGORIES = [
  'points',
  'rebounds',
  'assists',
  'steals',
  'blocks',
  'threes',
] as const;
export const hotSeatPlayerGameRecordCategorySchema = z.enum(HOT_SEAT_PLAYER_GAME_RECORD_CATEGORIES);
export type HotSeatPlayerGameRecordCategory = z.infer<typeof hotSeatPlayerGameRecordCategorySchema>;

export const hotSeatSeasonGameRecordSchema = z.object({
  value: nonnegativeInt,
  gameId: z.string().min(1).max(80),
  opponentTeamId: franchiseIdSchema,
  opponentAbbreviation: z.string().min(1).max(8),
  userPoints: nonnegativeInt,
  opponentPoints: nonnegativeInt,
  isHome: z.boolean(),
  overtimePeriods: nonnegativeInt,
  phase: z.enum(['regular', 'playoff']),
  dayOffset: nonnegativeInt,
  slot: z.number().int().min(0).max(82),
});
export type HotSeatSeasonGameRecord = z.infer<typeof hotSeatSeasonGameRecordSchema>;

export const hotSeatSeasonStreakRecordSchema = z.object({
  value: nonnegativeInt,
});
export type HotSeatSeasonStreakRecord = z.infer<typeof hotSeatSeasonStreakRecordSchema>;

export const hotSeatSeasonPlayerGameRecordSchema = z.object({
  category: hotSeatPlayerGameRecordCategorySchema,
  value: nonnegativeInt,
  gameId: z.string().min(1).max(80),
  playerId: playerIdSchema,
  displayName: shortName,
  teamId: franchiseIdSchema,
  opponentTeamId: franchiseIdSchema,
  opponentAbbreviation: z.string().min(1).max(8),
  phase: z.enum(['regular', 'playoff']),
  dayOffset: nonnegativeInt,
  slot: z.number().int().min(0).max(82),
});
export type HotSeatSeasonPlayerGameRecord = z.infer<typeof hotSeatSeasonPlayerGameRecordSchema>;

export const hotSeatSeasonRecordBookSchema = z.object({
  biggestComeback: hotSeatSeasonGameRecordSchema.nullable(),
  largestBlowout: hotSeatSeasonGameRecordSchema.nullable(),
  mostPoints: hotSeatSeasonGameRecordSchema.nullable(),
  fewestPointsAllowed: hotSeatSeasonGameRecordSchema.nullable(),
  highestScoringGame: hotSeatSeasonGameRecordSchema.nullable(),
  longestWinStreak: hotSeatSeasonStreakRecordSchema.nullable(),
  longestLossStreak: hotSeatSeasonStreakRecordSchema.nullable(),
  playerGameHighs: z.array(hotSeatSeasonPlayerGameRecordSchema).max(12),
  leaguePlayerGameHighs: z.array(hotSeatSeasonPlayerGameRecordSchema).max(12).optional(),
});
export type HotSeatSeasonRecordBook = z.infer<typeof hotSeatSeasonRecordBookSchema>;

export const hotSeatSeasonArchiveSchema = z.object({
  seasonKey: seasonKeySchema,
  seasonYear: z.number().int().min(1900).max(2100),
  championTeamId: franchiseIdSchema.nullable(),
  championTeamName: shortName.nullable(),
  userTeamId: franchiseIdSchema,
  userRegularWins: nonnegativeInt,
  userRegularLosses: nonnegativeInt,
  userPlayoffFinish: rewritePlayoffFinishSchema,
  standings: z.array(hotSeatStandingRowSchema),
  playoffs: hotSeatPlayoffStateSchema.nullable(),
  awards: z.array(hotSeatAwardWinnerSchema),
  honorTeams: z.array(hotSeatHonorTeamSchema).max(12).optional(),
  leaders: z.array(hotSeatPlayerLeaderSchema),
  records: hotSeatSeasonRecordBookSchema.optional(),
  retirements: z.array(hotSeatRetirementRecordSchema),
});
export type HotSeatSeasonArchive = z.infer<typeof hotSeatSeasonArchiveSchema>;

export const HOT_SEAT_GRADES = [
  'A+',
  'A',
  'A-',
  'B+',
  'B',
  'B-',
  'C+',
  'C',
  'C-',
  'D',
  'F',
] as const;
export const hotSeatGradeSchema = z.enum(HOT_SEAT_GRADES);
export type HotSeatGrade = z.infer<typeof hotSeatGradeSchema>;

export const hotSeatReceiptSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(64),
  detail: z.string().min(1).max(320),
  stat: z.string().min(1).max(80),
});
export type HotSeatReceipt = z.infer<typeof hotSeatReceiptSchema>;

export const hotSeatScoreComponentSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(96),
  points: z.number().min(-200).max(200),
  detail: z.string().min(1).max(240),
});
export type HotSeatScoreComponent = z.infer<typeof hotSeatScoreComponentSchema>;

export const hotSeatFrozenRosterPlayerSchema = z.object({
  playerId: playerIdSchema,
  displayName: shortName,
  age: z.number().int().min(18).max(45),
  overall: z.number().int().min(0).max(100),
  salaryDollars: nonnegativeInt,
  yearsRemaining: z.number().int().min(1).max(5),
  optionType: hotSeatContractOptionTypeSchema,
  isRookie: z.boolean(),
});
export type HotSeatFrozenRosterPlayer = z.infer<typeof hotSeatFrozenRosterPlayerSchema>;

export const hotSeatFrozenFinancialsSchema = z.object({
  payrollDollars: nonnegativeInt,
  capSpaceDollars: nonnegativeInt,
  tier: z.enum(['under-cap', 'over-cap-below-first-apron', 'between-aprons', 'above-second-apron']),
  expiringPlayerIds: z.array(playerIdSchema),
});
export type HotSeatFrozenFinancials = z.infer<typeof hotSeatFrozenFinancialsSchema>;

export const hotSeatReportCardSchema = z.object({
  grade: hotSeatGradeSchema,
  score: z.number().min(0).max(100),
  mandateMet: z.boolean(),
  headline: z.string().min(1).max(160),
  summary: z.string().min(1).max(320),
  receipts: z.array(hotSeatReceiptSchema).max(8),
  mandateEvidence: z.string().min(1).max(320).optional(),
  scoreBreakdown: z.array(hotSeatScoreComponentSchema).max(12).optional(),
  gradeNote: z.string().min(1).max(240).optional(),
});
export type HotSeatReportCard = z.infer<typeof hotSeatReportCardSchema>;

export const HOT_SEAT_SEAT_STATUSES = ['safe', 'warm', 'hot', 'final-warning', 'fired'] as const;
export const hotSeatSeatStatusSchema = z.enum(HOT_SEAT_SEAT_STATUSES);
export type HotSeatSeatStatus = z.infer<typeof hotSeatSeatStatusSchema>;

export const hotSeatRequirementResultSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(96),
  met: z.boolean(),
  detail: z.string().min(1).max(320),
});
export type HotSeatRequirementResult = z.infer<typeof hotSeatRequirementResultSchema>;

export const hotSeatSeatAssessmentSchema = z.object({
  assessmentId: z.string().min(1).max(96),
  seasonKey: seasonKeySchema,
  seasonYear: z.number().int().min(1900).max(2100),
  seasonIndex: z.number().int().min(1).max(60),
  grade: hotSeatGradeSchema,
  score: z.number().min(0).max(100),
  mandateMet: z.boolean(),
  expectationLabel: z.string().min(1).max(96),
  expectationDetail: z.string().min(1).max(320),
  headline: z.string().min(1).max(160),
  summary: z.string().min(1).max(320),
  seatStatus: hotSeatSeatStatusSchema,
  warningLevel: z.number().int().min(0).max(4),
  fired: z.boolean(),
  requirements: z.array(hotSeatRequirementResultSchema).min(1).max(8),
  receipts: z.array(hotSeatReceiptSchema).max(8),
  mandateEvidence: z.string().min(1).max(320).optional(),
  scoreBreakdown: z.array(hotSeatScoreComponentSchema).max(12).optional(),
  gradeNote: z.string().min(1).max(240).optional(),
});
export type HotSeatSeatAssessment = z.infer<typeof hotSeatSeatAssessmentSchema>;

export const hotSeatFrozenOutcomeSchema = z.object({
  kind: z.enum(['completed', 'fired']),
  seasonKey: seasonKeySchema,
  seasonYear: z.number().int().min(1900).max(2100),
  scoredSeasons: z.array(seasonKeySchema).min(1).max(5),
  reportCard: hotSeatReportCardSchema,
  finalAssessment: hotSeatSeatAssessmentSchema.nullable(),
  fired: z.boolean(),
  finalRoster: z.array(hotSeatFrozenRosterPlayerSchema).max(20).optional(),
  finalMandate: hotSeatMandateSchema.nullable().optional(),
  finalFinancials: hotSeatFrozenFinancialsSchema.nullable().optional(),
  finalGrade: hotSeatGradeSchema.optional(),
});
export type HotSeatFrozenOutcome = z.infer<typeof hotSeatFrozenOutcomeSchema>;

export const hotSeatStateSchema = z
  .object({
    schemaVersion: z.literal(HOT_SEAT_STATE_SCHEMA_VERSION),
    runId: idSchema,
    runSeed: seedSchema,
    status: hotSeatStatusSchema,
    createdAtIso: isoDateTime,
    updatedAtIso: isoDateTime,
    seasonYear: z.number().int().min(1900).max(2100),
    seasonKey: seasonKeySchema,
    phase: hotSeatPhaseSchema,
    revision: nonnegativeInt,
    userTeamId: franchiseIdSchema,
    header: hotSeatHeaderSchema,
    teams: z.array(hotSeatTeamSchema).min(2).max(30),
    players: z.array(hotSeatPlayerSchema),
    draftAssets: z.array(hotSeatDraftAssetSchema),
    gmLedger: z.array(hotSeatGmLedgerEntrySchema),
    coaching: hotSeatCoachingSchema,
    season: hotSeatSeasonStateSchema,
    playoffs: hotSeatPlayoffStateSchema.nullable(),
    draft: hotSeatDraftStateSchema.nullable(),
    offseason: hotSeatOffseasonStateSchema.nullable(),
    progression: hotSeatProgressionStateSchema.nullable(),
    history: z.array(hotSeatSeasonArchiveSchema).max(60),
    seatAssessments: z.array(hotSeatSeatAssessmentSchema).max(20).default([]),
    frozenOutcome: hotSeatFrozenOutcomeSchema.nullable().default(null),
    patienceEvents: z.array(starPatienceEventSchema).max(100).default([]),
    leagueTransactions: z.array(hotSeatLeagueTransactionSchema).max(200).default([]),
    injuryEvents: z.array(hotSeatInjuryEventSchema).max(300).default([]),
  })
  .superRefine((state, ctx) => {
    const expectedSeasonKey = `${String(state.seasonYear)}-${String((state.seasonYear + 1) % 100).padStart(2, '0')}`;
    if (state.seasonKey !== expectedSeasonKey) {
      addIssue(ctx, ['seasonKey'], `seasonKey must be ${expectedSeasonKey}`);
    }
    if (state.header.startedSeasonYear > state.seasonYear) {
      addIssue(ctx, ['header', 'startedSeasonYear'], 'startedSeasonYear cannot exceed seasonYear');
    }
    if (state.header.scenarioId !== undefined && state.header.clockYears !== 4) {
      addIssue(ctx, ['header', 'clockYears'], 'scenario runs use a four-season clock');
    }
    if (state.history.length > state.header.clockYears && state.status !== 'continued') {
      addIssue(ctx, ['history'], 'history can only exceed the clock during continued play');
    }
    if (state.status === 'completed' && state.history.length < state.header.clockYears) {
      addIssue(ctx, ['status'], 'completed runs require a full history window');
    }
    if (
      (state.status === 'fired' || state.status === 'continued') &&
      state.frozenOutcome === null
    ) {
      addIssue(ctx, ['frozenOutcome'], 'fired and continued runs require a frozen outcome');
    }
    if (state.status === 'active' && state.frozenOutcome !== null) {
      addIssue(ctx, ['frozenOutcome'], 'active runs cannot carry a frozen outcome');
    }
    if (state.seatAssessments.length > state.header.clockYears) {
      addIssue(ctx, ['seatAssessments'], 'seat assessments cannot exceed the clock length');
    }
    if (
      state.status === 'continued' &&
      state.frozenOutcome?.kind === 'completed' &&
      state.history.length < state.header.clockYears
    ) {
      addIssue(ctx, ['history'], 'continued runs must preserve the scored history window');
    }
    const teamIds = new Set<string>();
    for (const team of state.teams) {
      if (teamIds.has(team.teamId)) addIssue(ctx, ['teams'], `duplicate team ${team.teamId}`);
      teamIds.add(team.teamId);
    }
    if (!teamIds.has(state.userTeamId)) {
      addIssue(ctx, ['userTeamId'], 'user team must be in the league');
    }
    const playerIds = new Set<string>();
    for (const player of state.players) {
      if (playerIds.has(player.playerId)) {
        addIssue(ctx, ['players'], `duplicate player ${player.playerId}`);
      }
      playerIds.add(player.playerId);
      if (!teamIds.has(player.teamId)) {
        addIssue(ctx, ['players'], `player ${player.playerId} references unknown team`);
      }
    }
    const assetIds = new Set<string>();
    for (const asset of state.draftAssets) {
      if (assetIds.has(asset.pickId)) {
        addIssue(ctx, ['draftAssets'], `duplicate draft asset ${asset.pickId}`);
      }
      assetIds.add(asset.pickId);
      if (!teamIds.has(asset.ownerTeamId)) {
        addIssue(ctx, ['draftAssets'], `draft asset ${asset.pickId} has unknown owner`);
      }
      if (asset.kind === 'pick') {
        if (!teamIds.has(asset.originalTeamId)) {
          addIssue(ctx, ['draftAssets'], `pick ${asset.pickId} has unknown original team`);
        }
      } else if (!teamIds.has(asset.counterpartyTeamId)) {
        addIssue(ctx, ['draftAssets'], `swap ${asset.pickId} has unknown counterparty`);
      }
    }
    const ledgerIds = new Set<string>();
    for (const entry of state.gmLedger) {
      if (ledgerIds.has(entry.entryId)) {
        addIssue(ctx, ['gmLedger'], `duplicate ledger entry ${entry.entryId}`);
      }
      ledgerIds.add(entry.entryId);
    }
    if (state.players.length === 0) {
      addIssue(ctx, ['players'], 'the league needs at least one rostered player');
    }
  })
  .transform((state) => {
    const scenarioId = state.header.scenarioId;
    if (scenarioId === undefined) return state;
    if (!Object.hasOwn(SCENARIO_MANDATE_ALIGNMENT, scenarioId)) return state;
    const aligned = alignScenarioMandateWith(
      scenarioId as HotSeatScenarioId,
      state.header.ownerMandate,
    );
    if (
      aligned.kind === state.header.ownerMandate.kind &&
      aligned.label === state.header.ownerMandate.label &&
      aligned.description === state.header.ownerMandate.description &&
      aligned.targetTitles === state.header.ownerMandate.targetTitles &&
      aligned.targetSeriesWins === state.header.ownerMandate.targetSeriesWins &&
      aligned.targetWins === state.header.ownerMandate.targetWins &&
      aligned.targetPlayoffs === state.header.ownerMandate.targetPlayoffs
    ) {
      return state;
    }
    return { ...state, header: { ...state.header, ownerMandate: aligned } };
  });
export type HotSeatState = z.infer<typeof hotSeatStateSchema>;

const SCENARIO_MANDATE_ALIGNMENT: Readonly<
  Record<
    HotSeatScenarioId,
    {
      readonly kind: HotSeatMandate['kind'];
      readonly label: string;
      readonly description: string;
      readonly targetTitles: number | null;
      readonly targetSeriesWins: number | null;
    }
  >
> = {
  'okc-2012': {
    kind: 'win-titles',
    label: 'Win 2 Championships',
    description:
      'Keep Kevin Durant, Russell Westbrook, and James Harden and raise two banners inside the 4-year window.',
    targetTitles: 2,
    targetSeriesWins: null,
  },
  'phi-2013': {
    kind: 'win-playoff-series',
    label: 'Win a Playoff Series',
    description: 'Build through the draft and win a playoff series inside the 4-year window.',
    targetTitles: null,
    targetSeriesWins: 1,
  },
  'bkn-2013': {
    kind: 'reach-finals',
    label: 'Reach the NBA Finals',
    description:
      'Finish the post-Boston trade push and reach the NBA Finals inside the 4-year window.',
    targetTitles: null,
    targetSeriesWins: null,
  },
  'sas-2023': {
    kind: 'win-playoff-series',
    label: 'Keep Wembanyama, Win a Series',
    description: 'Keep Victor Wembanyama and win a playoff series inside the 4-year window.',
    targetTitles: null,
    targetSeriesWins: 1,
  },
};

function alignScenarioMandateWith(
  scenarioId: HotSeatScenarioId,
  mandate: HotSeatMandate,
): HotSeatMandate {
  const override = SCENARIO_MANDATE_ALIGNMENT[scenarioId];
  return {
    ...mandate,
    kind: override.kind,
    label: override.label,
    description: override.description,
    targetWins: null,
    targetPlayoffs: null,
    targetTitles: override.targetTitles,
    targetSeriesWins: override.targetSeriesWins,
  };
}
