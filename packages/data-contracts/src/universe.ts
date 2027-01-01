import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { franchiseIdSchema, idSchema, seedSchema, seasonKeySchema } from './ids.ts';
import { starPatienceEventSchema } from './offseason.ts';
import { UNIVERSE_MAX_HISTORY_SEASONS, UNIVERSE_STATE_SCHEMA_VERSION } from './universe-versions.ts';
import { universeHealthSettingsSchema } from './universe-health.ts';
import { universeSettingsStorageSchema } from './universe-settings.ts';
import { universeAutomationSettingsSchema } from './universe-automation.ts';
import {
  _idString,
  _isoDateTime,
  _nonnegativeInt,
  universePhaseSchema,
  universeStatusSchema,
  universeRunVariantSchema,
} from './universe-core.ts';
import type { HotSeatScenarioId } from './universe-core.ts';
import { migrateUniversePlayerRatingModel, universePlayerSchema, universeRetiredPlayerRecordSchema } from './universe-player.ts';
import { universeLivingAiSnapshotSchema } from './universe-living-ai.ts';
import { universeFranchiseSystemsSchema } from './universe-systems.ts';
import { universeBuyoutSchema, universeDraftAssetSchema, universeTeamSchema } from './universe-roster.ts';
import { universeCoachingSchema, universeHeaderSchema, universeRolePromiseSchema } from './universe-coaching.ts';
import type { HotSeatMandate } from './universe-coaching.ts';
import {
  universeGmLedgerEntrySchema,
  universeIncomingTradeOfferSchema,
  universeLeagueStorySchema,
  universeLeagueTransactionSchema,
  universeTradeRumorSchema,
} from './universe-market.ts';
import { universeInjuryEventSchema } from './universe-game.ts';
import { universeDraftStateSchema, universePlayoffStateSchema, universeSeasonStateSchema } from './universe-season.ts';
import {
  hotSeatFrozenFirstPickSchema,
  universeHardCapLockSchema,
  universeOffseasonStateSchema,
  universeProgressionStateSchema,
} from './universe-offseason-schemas.ts';
import { universeSeasonArchiveSchema, universeSeasonPlayerGameRecordSchema } from './universe-records.ts';
import { universeCareerTotalsSchema, hotSeatFrozenOutcomeSchema, hotSeatSeatAssessmentSchema } from './hot-seat-outcome.ts';
import { rebuildRushChallengeStateSchema } from './rebuild-rush.ts';

/**
 * Persisted mood/chemistry bookkeeping for a run. Presence of this store
 * is the feature flag: `createUniverseBaseState` initializes it for new runs,
 * legacy saves lack it and keep the derived-only morale behavior exactly.
 */
export const universePersistedMoraleSchema = z.object({
  teamChemistry: z.record(_idString, z.number().min(0).max(100)).default({}),
  losingSlots: z.record(_idString, z.number().int().min(0).max(999)).default({}),
  shortMinutesBlocks: z.record(_idString, z.number().int().min(0).max(999)).default({}),
  pressLeakBlocks: z.record(_idString, z.number().int().min(0).max(999)).default({}),
});
export type UniversePersistedMorale = z.infer<typeof universePersistedMoraleSchema>;

export const universeStateSchema = z
  .object({
    schemaVersion: z.literal(UNIVERSE_STATE_SCHEMA_VERSION),
    runId: idSchema,
    runSeed: seedSchema,
    variant: universeRunVariantSchema.optional(),
    status: universeStatusSchema,
    createdAtIso: _isoDateTime,
    updatedAtIso: _isoDateTime,
    seasonYear: z.number().int().min(1900).max(2100),
    seasonKey: seasonKeySchema,
    phase: universePhaseSchema,
    revision: _nonnegativeInt,
    userTeamId: franchiseIdSchema,
    header: universeHeaderSchema,
    teams: z.array(universeTeamSchema).min(2).max(30),
    players: z.array(universePlayerSchema),
    draftAssets: z.array(universeDraftAssetSchema),
    gmLedger: z.array(universeGmLedgerEntrySchema),
    coaching: universeCoachingSchema,
    season: universeSeasonStateSchema,
    playoffs: universePlayoffStateSchema.nullable(),
    draft: universeDraftStateSchema.nullable(),
    offseason: universeOffseasonStateSchema.nullable(),
    progression: universeProgressionStateSchema.nullable(),
    history: z.array(universeSeasonArchiveSchema).max(UNIVERSE_MAX_HISTORY_SEASONS),
    careerTotals: universeCareerTotalsSchema.optional(),
    seatAssessments: z.array(hotSeatSeatAssessmentSchema).max(20).default([]),
    frozenOutcome: hotSeatFrozenOutcomeSchema.nullable().default(null),
    /** Rebuild Rush open-ended challenge state (absent on legacy/Franchise/Fantasy saves). */
    challenge: rebuildRushChallengeStateSchema.optional(),
    patienceEvents: z.array(starPatienceEventSchema).max(100).default([]),
    rolePromises: z.record(_idString, universeRolePromiseSchema).optional(),
    /** Persisted mood/chemistry store; absent on legacy (derived-only) saves. */
    persistedMorale: universePersistedMoraleSchema.optional(),
    /** Living-AI runtime memory for living-managed runs (absent on historical/legacy saves). */
    livingAi: universeLivingAiSnapshotSchema.optional(),
    /** Persistent staff market, injury-crisis roster, and era-fidelity memory. */
    franchiseSystems: universeFranchiseSystemsSchema.optional(),
    tradeRumors: z.array(universeTradeRumorSchema).max(60).default([]),
    incomingTradeOffers: z.array(universeIncomingTradeOfferSchema).max(24).default([]),
    leagueTransactions: z.array(universeLeagueTransactionSchema).max(200).default([]),
    /** Persisted living-league beats (pivots, shutdowns, signings, callups) for the wire. */
    leagueStories: z.array(universeLeagueStorySchema).max(240).default([]),
    injuryEvents: z.array(universeInjuryEventSchema).max(300).default([]),
    /** Health controls (legacy injury-frequency mirror + training staff quality). */
    healthSettings: universeHealthSettingsSchema.optional(),
    /**
     * Persisted Universe run rules (partial by design). Absent on legacy
     * saves; any missing field resolves to its registry default at runtime
     * (injury frequency from the old healthSettings mirror), and a missing
     * historyDrift permanently marks the history choice as unknown/locked.
     */
    universeSettings: universeSettingsStorageSchema.optional(),
    /** Run-level staff delegation and trade-desk policy; absent on older saves. */
    automation: universeAutomationSettingsSchema.optional(),
    /** Waive/buyout dead money recorded this run (old saves default to none). */
    buyouts: z.array(universeBuyoutSchema).max(200).default([]),
    /**
     * Unsigned players available to sign: waived and bought-out players,
     * expired 10-day/two-way contracts, and unsigned offseason free agents.
     * Kept disjoint from `players` so a player is never rostered twice.
     */
    freeAgentPlayers: z.array(universePlayerSchema).max(400).default([]),
    /** Acquired hard-cap locks that stay active through their contract season. */
    hardCapLocks: z.array(universeHardCapLockSchema).max(60).default([]),
    /** Second-apron frozen first-round picks (old saves default to none). */
    frozenFirstRoundPicks: z.array(hotSeatFrozenFirstPickSchema).max(60).default([]),
    /**
     * Compact league-wide single-game highs for the current season (top
     * entries per category/phase), captured as every game result is
     * processed — CPU-vs-CPU games included — before box-score detail is
     * discarded. Absent on saves from before league-wide capture; the
     * record builder falls back to user-game derivation for those.
     */
    leagueGameHighs: z.array(universeSeasonPlayerGameRecordSchema).max(120).optional(),
    /**
     * Permanent all-time game highs merged in when season archives age out
     * of the rolling history window, so record holders never vanish merely
     * because their season's detail was evicted. Top ten per category/phase.
     */
    permanentGameHighs: z.array(universeSeasonPlayerGameRecordSchema).max(120).optional(),
    /**
     * Compact records of retired players (see universe-player.ts). Absent on
     * older saves; filled as players retire from here on.
     */
    retiredPlayers: z.array(universeRetiredPlayerRecordSchema).max(1000).optional(),
  })
  .superRefine((state, ctx) => {
    const expectedSeasonKey = `${String(state.seasonYear)}-${String((state.seasonYear + 1) % 100).padStart(2, '0')}`;
    if (state.seasonKey !== expectedSeasonKey) {
      addIssue(ctx, ['seasonKey'], `seasonKey must be ${expectedSeasonKey}`);
    }
    if (state.header.startedSeasonYear > state.seasonYear) {
      addIssue(ctx, ['header', 'startedSeasonYear'], 'startedSeasonYear cannot exceed seasonYear');
    }
    const variant = state.variant ?? 'hot-seat';
    const ungradedEndless = variant === 'franchise' || variant === 'fantasy-draft';
    const challenge = state.challenge;
    const challengeRun = challenge !== undefined;
    if (variant === 'hot-seat' && !challengeRun && state.header.scenarioId !== undefined && state.header.clockYears !== 4) {
      addIssue(ctx, ['header', 'clockYears'], 'legacy scenario runs use a four-season clock');
    }
    if (challenge !== undefined) {
      if (variant !== 'hot-seat') {
        addIssue(ctx, ['challenge'], 'Rebuild Rush challenges are a hot-seat variant');
      }
      if (state.header.scenarioId !== challenge.scenarioId) {
        addIssue(ctx, ['header', 'scenarioId'], 'header scenarioId must match challenge scenarioId');
      }
      if (state.seatAssessments.length > 0) {
        addIssue(ctx, ['seatAssessments'], 'Rebuild Rush challenges do not carry seat assessments');
      }
      if (state.status === 'fired') {
        addIssue(ctx, ['status'], 'Rebuild Rush challenges never fire the player');
      }
      if (state.status === 'active' && challenge.frozenResult !== null) {
        addIssue(ctx, ['challenge', 'frozenResult'], 'active challenges cannot carry a frozen result');
      }
      if (state.status !== 'active' && challenge.frozenResult === null) {
        addIssue(ctx, ['challenge', 'frozenResult'], 'completed/continued challenges require a frozen result');
      }
      if (state.frozenOutcome !== null) {
        addIssue(ctx, ['frozenOutcome'], 'Rebuild Rush challenges freeze their result in challenge.frozenResult');
      }
    }
    if (ungradedEndless) {
      if (state.status !== 'active') {
        addIssue(ctx, ['status'], `${variant} runs stay active without a scored clock`);
      }
      if (state.seatAssessments.length > 0) {
        addIssue(ctx, ['seatAssessments'], `${variant} runs do not carry seat assessments`);
      }
      if (state.frozenOutcome !== null) {
        addIssue(ctx, ['frozenOutcome'], `${variant} runs stay ungraded and unfrozen`);
      }
    } else if (!challengeRun) {
      if (state.history.length > state.header.clockYears && state.status !== 'continued') {
        addIssue(ctx, ['history'], 'history can only exceed the clock during continued play');
      }
      if (state.status === 'completed' && state.history.length < state.header.clockYears) {
        addIssue(ctx, ['status'], 'completed runs require a full history window');
      }
      if (state.seatAssessments.length > state.header.clockYears) {
        addIssue(ctx, ['seatAssessments'], 'seat assessments cannot exceed the clock length');
      }
      if (state.status === 'continued' && state.frozenOutcome?.kind === 'completed' && state.history.length < state.header.clockYears) {
        addIssue(ctx, ['history'], 'continued runs must preserve the scored history window');
      }
    }
    if (!challengeRun && (state.status === 'fired' || state.status === 'continued') && state.frozenOutcome === null) {
      addIssue(ctx, ['frozenOutcome'], 'fired and continued runs require a frozen outcome');
    }
    if (state.status === 'active' && state.frozenOutcome !== null) {
      addIssue(ctx, ['frozenOutcome'], 'active runs cannot carry a frozen outcome');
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
    const freeAgentIds = new Set<string>();
    for (const player of state.freeAgentPlayers) {
      if (playerIds.has(player.playerId) || freeAgentIds.has(player.playerId)) {
        addIssue(ctx, ['freeAgentPlayers'], `free agent ${player.playerId} duplicates a rostered or pooled player`);
      }
      freeAgentIds.add(player.playerId);
      if (!teamIds.has(player.teamId)) {
        addIssue(ctx, ['freeAgentPlayers'], `free agent ${player.playerId} references unknown team`);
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
    const frozenKeys = new Set<string>();
    for (const frozen of state.frozenFirstRoundPicks) {
      if (!teamIds.has(frozen.originalTeamId)) {
        addIssue(ctx, ['frozenFirstRoundPicks'], `frozen pick references unknown original team ${frozen.originalTeamId}`);
      }
      const frozenKey = `${frozen.originalTeamId}:${String(frozen.draftYear)}`;
      if (frozenKeys.has(frozenKey)) {
        addIssue(ctx, ['frozenFirstRoundPicks'], `duplicate frozen pick ${frozenKey}`);
      }
      frozenKeys.add(frozenKey);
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
    // Rating-model migration: players generated before the calibrated
    // attribute scale carry attributes centered on their displayed overall,
    // which the calibrated mapping would read as ~100 ability. Recalibrate
    // those attributes onto the current model in place (see
    // migrateUniversePlayerRatingModel); already-calibrated players are
    // returned untouched. Runs on every load/save parse because every save
    // boundary passes through this schema, and is a no-op once stamped.
    const players = state.players.map(migrateUniversePlayerRatingModel);
    const freeAgentPlayers = state.freeAgentPlayers.map(migrateUniversePlayerRatingModel);
    const migrated =
      players.some((player, index) => player !== state.players[index]) ||
      freeAgentPlayers.some((player, index) => player !== state.freeAgentPlayers[index])
        ? { ...state, players, freeAgentPlayers }
        : state;
    // Hot Seat scenario mandate alignment is challenge-only; other MyNBA
    // variants keep the mandate their builder derived.
    if (migrated.variant !== undefined && migrated.variant !== 'hot-seat') return migrated;
    const scenarioId = migrated.header.scenarioId;
    if (scenarioId === undefined) return migrated;
    if (!Object.hasOwn(SCENARIO_MANDATE_ALIGNMENT, scenarioId)) return migrated;
    const aligned = alignScenarioMandateWith(scenarioId as HotSeatScenarioId, migrated.header.ownerMandate);
    if (
      aligned.kind === migrated.header.ownerMandate.kind &&
      aligned.label === migrated.header.ownerMandate.label &&
      aligned.description === migrated.header.ownerMandate.description &&
      aligned.targetTitles === migrated.header.ownerMandate.targetTitles &&
      aligned.targetSeriesWins === migrated.header.ownerMandate.targetSeriesWins &&
      aligned.targetWins === migrated.header.ownerMandate.targetWins &&
      aligned.targetPlayoffs === migrated.header.ownerMandate.targetPlayoffs
    ) {
      return migrated;
    }
    return { ...migrated, header: { ...migrated.header, ownerMandate: aligned } };
  });
export type UniverseState = z.infer<typeof universeStateSchema>;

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
    description: 'Keep Kevin Durant, Russell Westbrook, and James Harden and raise two banners inside the 4-year window.',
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
    description: 'Finish the post-Boston trade push and reach the NBA Finals inside the 4-year window.',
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
  'det-2023': {
    kind: 'win-playoff-series',
    label: 'Win a Playoff Series From Nothing',
    description: 'Start with twelve 40-overall minimums and win a playoff series inside the 4-year window.',
    targetTitles: null,
    targetSeriesWins: 1,
  },
};

function alignScenarioMandateWith(scenarioId: HotSeatScenarioId, mandate: HotSeatMandate): HotSeatMandate {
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

export {
  HOT_SEAT_SCENARIO_IDS,
  REBUILD_RUSH_SCENARIO_IDS,
  UNIVERSE_SCENARIO_IDS,
  UNIVERSE_STARTABLE_SCENARIO_IDS,
  hotSeatScenarioIdSchema,
  rebuildRushScenarioIdSchema,
  universeScenarioIdSchema,
  universeStartableScenarioIdSchema,
  UNIVERSE_RUN_VARIANTS,
  universeRunVariantSchema,
  UNIVERSE_PHASES,
  universePhaseSchema,
  UNIVERSE_STATUSES,
  universeStatusSchema,
  UNIVERSE_DRAFT_CLASS_VERSION,
  UNIVERSE_DRAFT_CLASS_VERSION_PREVIOUS,
  UNIVERSE_DRAFT_CLASS_VERSION_LEGACY,
  UNIVERSE_DRAFT_WORKOUT_LIMIT,
  UNIVERSE_MAX_HISTORY_SEASONS,
  UNIVERSE_MAX_ROSTER_SIZE,
  UNIVERSE_MIN_ROSTER_SIZE,
  UNIVERSE_STATE_SCHEMA_VERSION,
  UNIVERSE_BUYOUT_DISCOUNT_RATE,
  UNIVERSE_SUMMER_LEAGUE_INVITE_LIMIT,
  UNIVERSE_TEN_DAY_MAX_CONSECUTIVE_STINTS,
  UNIVERSE_TEN_DAY_SLOTS,
  UNIVERSE_TRADE_DEADLINE_SLOT,
  UNIVERSE_TWO_WAY_GAME_LIMIT,
  UNIVERSE_TWO_WAY_MAX,
  UNIVERSE_UDFA_POOL_SIZE,
  UNIVERSE_UDFA_SIGN_LIMIT,
} from './universe-core.ts';
export type {
  HotSeatScenarioId,
  RebuildRushScenarioId,
  UniverseScenarioId,
  UniverseRunVariant,
  UniversePhase,
  UniverseStatus,
} from './universe-core.ts';
export {
  universeContractOptionTypeSchema,
  universeContractSchema,
  universePositionsSchema,
  UNIVERSE_WORK_ETHIC_TIERS,
  universeWorkEthicTierSchema,
  UNIVERSE_CHARACTER_TIERS,
  universeCharacterTierSchema,
  UNIVERSE_INJURY_HISTORY_TIERS,
  universeInjuryHistoryTierSchema,
  UNIVERSE_BODY_TYPES,
  universeBodyTypeSchema,
  UNIVERSE_PROSPECT_TRAITS,
  universeProspectTraitSchema,
  universeCombineMeasurablesSchema,
  universePlayerIdentitySchema,
  universeScoutReportSchema,
  universeDevelopmentStatsSchema,
  universeDevelopmentEntrySchema,
  universeOverallReviewSchema,
  UNIVERSE_CAREER_EVENT_KINDS,
  universeCareerEventKindSchema,
  universeCareerEventSchema,
  universeCareerStatLineSchema,
  universeCareerStintLineSchema,
  universeCareerSeasonLineSchema,
  universeCareerHonorSchema,
  universePlayerCareerTotalsSchema,
  universeRetiredPlayerRecordSchema,
  UNIVERSE_DEMAND_STAGES,
  universeDemandStageSchema,
  universePlayerSchema,
  UNIVERSE_PLAYER_RATING_MODEL_VERSION,
  UNIVERSE_PLAYER_RATING_PROVENANCES,
  universePlayerRatingProvenanceSchema,
  migrateUniversePlayerRatingModel,
  ratingModelTargetOverallFor,
  ratingProvenanceForPlayer,
} from './universe-player.ts';
export type {
  UniverseContract,
  UniverseWorkEthicTier,
  UniverseCharacterTier,
  UniverseInjuryHistoryTier,
  UniverseBodyType,
  UniverseProspectTrait,
  UniverseCombineMeasurables,
  UniversePlayerIdentity,
  UniverseScoutReport,
  UniverseDevelopmentStats,
  UniverseOverallReview,
  UniverseCareerEventKind,
  UniverseCareerEvent,
  UniverseCareerStatLine,
  UniverseCareerStintLine,
  UniverseCareerSeasonLine,
  UniverseCareerHonor,
  UniversePlayerCareerTotals,
  UniverseRetiredPlayerRecord,
  UniverseDemandStage,
  UniversePlayer,
  UniverseRosterSlot,
  UniversePlayerRatingProvenance,
} from './universe-player.ts';
export {
  universeBuyoutSchema,
  universeTeamSchema,
  universeDraftPickAssetSchema,
  universeDraftSwapAssetSchema,
  universeDraftAssetSchema,
  universeProspectSchema,
} from './universe-roster.ts';
export type {
  UniverseBuyout,
  FranchiseUniverseTeam,
  UniverseDraftPickAsset,
  UniverseDraftAsset,
  UniverseProspect,
} from './universe-roster.ts';
export {
  universeTrainingIntensitySchema,
  UNIVERSE_ROLE_EXPECTATIONS,
  universeRoleExpectationSchema,
  UNIVERSE_STARTING_FIVE_SIZE,
  UNIVERSE_MAX_PLAYER_MINUTES,
  UNIVERSE_MINUTE_TOTAL,
  universeRolePromiseSchema,
  UNIVERSE_TRAINING_FOCUSES,
  universeTrainingFocusSchema,
  UNIVERSE_OFFSEASON_PROGRAMS,
  universeOffseasonProgramSchema,
  universeSchemeFitStateSchema,
  universeCoachingSchema,
  UNIVERSE_MANDATE_KINDS,
  hotSeatMandateKindSchema,
  hotSeatMandateSchema,
  universeStretchBadgeSchema,
  universeHeaderSchema,
} from './universe-coaching.ts';
export type {
  UniverseTrainingIntensity,
  UniverseRoleExpectation,
  UniverseRolePromise,
  UniverseTrainingFocus,
  UniverseOffseasonProgram,
  UniverseSchemeFitState,
  FranchiseUniverseCoaching,
  HotSeatMandate,
  UniverseStretchBadge,
  UniverseHeader,
} from './universe-coaching.ts';
export {
  universeTradeLedgerEntrySchema,
  universeDraftLedgerEntrySchema,
  universeGmLedgerEntrySchema,
  universeLeagueTransactionSchema,
  UNIVERSE_LEAGUE_STORY_KINDS,
  universeLeagueStoryKindSchema,
  universeLeagueStorySchema,
  UNIVERSE_TRADE_MARKET_WINDOWS,
  universeTradeMarketWindowSchema,
  UNIVERSE_TRADE_RUMOR_KINDS,
  universeTradeRumorKindSchema,
  universeTradeRumorSchema,
  UNIVERSE_INCOMING_OFFER_STATUSES,
  universeIncomingOfferStatusSchema,
  universeIncomingTradeOfferSchema,
} from './universe-market.ts';
export type {
  UniverseTradeLedgerEntry,
  UniverseDraftLedgerEntry,
  UniverseLeagueStoryKind,
  UniverseTradeMarketWindow,
  UniverseTradeRumorKind,
  UniverseTradeRumor,
  UniverseIncomingTradeOffer,
} from './universe-market.ts';
export {
  universeGameBoxScoreLineSchema,
  universeGameCoachingNoteSchema,
  universeGameLargestDeficitSchema,
  universeInjuryEventSchema,
  universeGameLineupsSchema,
  universeGameSummarySchema,
  universePlayerSeasonStatsSchema,
  universeAwardWinnerSchema,
  universeHonorTeamSchema,
  universeAwardRaceSchema,
  universeAwardsLockSchema,
} from './universe-game.ts';
export type {
  UniverseGameBoxScoreLine,
  UniverseGameCoachingNote,
  UniverseInjuryEvent,
  UniverseGameLineups,
  UniverseGameSummary,
  UniversePlayerSeasonStats,
  UniverseAwardWinner,
  UniverseHonorTeam,
  UniverseAwardRace,
} from './universe-game.ts';
export {
  universePlayerHealthSchema,
  universeTeamHealthSchema,
  universeSeasonStateSchema,
  universePlayoffStateSchema,
  universeLotteryResultSchema,
  universeDraftOrderSlotSchema,
  universeDraftPickResultSchema,
  universeSummerLeagueLineSchema,
  universeDraftStateSchema,
} from './universe-season.ts';
export type {
  UniversePlayerHealth,
  UniverseTeamHealth,
  UniverseSeasonState,
  UniversePlayoffState,
  UniverseLotteryResult,
  UniverseDraftOrderSlot,
  UniverseDraftPickResult,
  UniverseSummerLeagueLine,
  UniverseDraftState,
} from './universe-season.ts';
export {
  universeOffseasonFreeAgentSchema,
  universeOffseasonOptionPromptSchema,
  UNIVERSE_OFFSEASON_STAGES,
  universeOffseasonStageSchema,
  universeCounterAskSchema,
  UNIVERSE_NEGOTIATION_STATUSES,
  universeNegotiationStatusSchema,
  universeNegotiationSchema,
  universeDailySigningSchema,
  universeWaveProgressSchema,
  universeHardCapLockSchema,
  hotSeatFrozenFirstPickSchema,
  universeOffseasonStateSchema,
  universeRetirementRecordSchema,
  universeProgressionStateSchema,
} from './universe-offseason-schemas.ts';
export type {
  UniverseOffseasonFreeAgent,
  UniverseOffseasonOptionPrompt,
  UniverseNegotiation,
  UniverseHardCapLock,
  HotSeatFrozenFirstPick,
  UniverseOffseasonState,
  UniverseRetirementRecord,
} from './universe-offseason-schemas.ts';
export {
  universeStandingRowSchema,
  universePlayerLeaderSchema,
  UNIVERSE_PLAYER_GAME_RECORD_CATEGORIES,
  universePlayerGameRecordCategorySchema,
  universeSeasonGameRecordSchema,
  universeSeasonStreakRecordSchema,
  universeSeasonPlayerGameRecordSchema,
  universeSeasonRecordBookSchema,
  universeSeasonArchiveSchema,
} from './universe-records.ts';
export type {
  UniverseStandingRow,
  UniversePlayerLeader,
  UniversePlayerGameRecordCategory,
  UniverseSeasonGameRecord,
  UniverseSeasonPlayerGameRecord,
  UniverseSeasonRecordBook,
  UniverseSeasonArchive,
} from './universe-records.ts';
export {
  UNIVERSE_GRADES,
  hotSeatGradeSchema,
  universeReceiptSchema,
  hotSeatScoreComponentSchema,
  hotSeatFrozenRosterPlayerSchema,
  hotSeatFrozenFinancialsSchema,
  universeReportCardSchema,
  UNIVERSE_SEAT_STATUSES,
  hotSeatSeatStatusSchema,
  universeRequirementResultSchema,
  hotSeatSeatAssessmentSchema,
  universeCareerTotalsSchema,
  hotSeatFrozenOutcomeSchema,
} from './hot-seat-outcome.ts';
export type {
  HotSeatGrade,
  HotSeatScoreComponent,
  HotSeatFrozenRosterPlayer,
  HotSeatFrozenFinancials,
  UniverseReportCard,
  HotSeatSeatStatus,
  HotSeatRequirementResult,
  HotSeatSeatAssessment,
  UniverseCareerTotals,
  HotSeatFrozenOutcome,
} from './hot-seat-outcome.ts';
