import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { franchiseIdSchema, idSchema, seedSchema, seasonKeySchema } from './ids.ts';
import { starPatienceEventSchema } from './offseason.ts';
import {
  UNIVERSE_MAX_HISTORY_SEASONS,
  UNIVERSE_STATE_SCHEMA_VERSION,
} from './universe-versions.ts';
import { universeHealthSettingsSchema } from './universe-health.ts';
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
import { universePlayerSchema } from './universe-player.ts';
import { universeLivingAiSnapshotSchema } from './universe-living-ai.ts';
import { universeFranchiseSystemsSchema } from './universe-systems.ts';
import {
  universeBuyoutSchema,
  universeDraftAssetSchema,
  universeTeamSchema,
} from './universe-roster.ts';
import {
  universeCoachingSchema,
  universeHeaderSchema,
  universeRolePromiseSchema,
} from './universe-coaching.ts';
import type { HotSeatMandate } from './universe-coaching.ts';
import {
  universeGmLedgerEntrySchema,
  universeIncomingTradeOfferSchema,
  universeLeagueStorySchema,
  universeLeagueTransactionSchema,
  universeTradeRumorSchema,
} from './universe-market.ts';
import { universeInjuryEventSchema } from './universe-game.ts';
import {
  universeDraftStateSchema,
  universePlayoffStateSchema,
  universeSeasonStateSchema,
} from './universe-season.ts';
import {
  hotSeatFrozenFirstPickSchema,
  universeHardCapLockSchema,
  universeOffseasonStateSchema,
  universeProgressionStateSchema,
} from './universe-offseason-schemas.ts';
import { universeSeasonArchiveSchema } from './universe-records.ts';
import {
  universeCareerTotalsSchema,
  hotSeatFrozenOutcomeSchema,
  hotSeatSeatAssessmentSchema,
} from './hot-seat-outcome.ts';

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
    /** Health controls (injury frequency slider + training staff quality). */
    healthSettings: universeHealthSettingsSchema.optional(),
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
    if (
      variant === 'hot-seat' &&
      state.header.scenarioId !== undefined &&
      state.header.clockYears !== 4
    ) {
      addIssue(ctx, ['header', 'clockYears'], 'scenario runs use a four-season clock');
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
    } else {
      if (state.history.length > state.header.clockYears && state.status !== 'continued') {
        addIssue(ctx, ['history'], 'history can only exceed the clock during continued play');
      }
      if (state.status === 'completed' && state.history.length < state.header.clockYears) {
        addIssue(ctx, ['status'], 'completed runs require a full history window');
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
        addIssue(
          ctx,
          ['freeAgentPlayers'],
          `free agent ${player.playerId} duplicates a rostered or pooled player`,
        );
      }
      freeAgentIds.add(player.playerId);
      if (!teamIds.has(player.teamId)) {
        addIssue(
          ctx,
          ['freeAgentPlayers'],
          `free agent ${player.playerId} references unknown team`,
        );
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
        addIssue(
          ctx,
          ['frozenFirstRoundPicks'],
          `frozen pick references unknown original team ${frozen.originalTeamId}`,
        );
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
    // Hot Seat scenario mandate alignment is challenge-only; other MyNBA
    // variants keep the mandate their builder derived.
    if (state.variant !== undefined && state.variant !== 'hot-seat') return state;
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
  'det-2023': {
    kind: 'win-playoff-series',
    label: 'Win a Playoff Series From Nothing',
    description:
      'Start with twelve 40-overall minimums and win a playoff series inside the 4-year window.',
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

export {
  HOT_SEAT_SCENARIO_IDS,
  UNIVERSE_STARTABLE_SCENARIO_IDS,
  hotSeatScenarioIdSchema,
  universeStartableScenarioIdSchema,
  UNIVERSE_RUN_VARIANTS,
  universeRunVariantSchema,
  UNIVERSE_PHASES,
  universePhaseSchema,
  UNIVERSE_STATUSES,
  universeStatusSchema,
  UNIVERSE_DRAFT_CLASS_VERSION,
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
  UniverseStartableScenarioId,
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
  UNIVERSE_DEMAND_STAGES,
  universeDemandStageSchema,
  universePlayerSchema,
} from './universe-player.ts';
export type {
  UniverseContractOptionType,
  UniverseContract,
  UniversePositions,
  UniverseWorkEthicTier,
  UniverseCharacterTier,
  UniverseInjuryHistoryTier,
  UniverseBodyType,
  UniverseProspectTrait,
  UniverseCombineMeasurables,
  UniversePlayerIdentity,
  UniverseProspectIdentity,
  UniverseScoutReport,
  UniverseDevelopmentStats,
  UniverseDevelopmentEntry,
  UniverseDemandStage,
  UniversePlayer,
  UniverseRosterSlot,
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
  UniverseDraftSwapAsset,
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
  FranchiseUniverseCoaching,
  HotSeatMandateKind,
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
  UniverseGmLedgerEntry,
  UniverseLeagueTransaction,
  UniverseLeagueStoryKind,
  UniverseLeagueStory,
  UniverseTradeMarketWindow,
  UniverseTradeRumorKind,
  UniverseTradeRumor,
  UniverseIncomingOfferStatus,
  UniverseIncomingTradeOffer,
} from './universe-market.ts';
export {
  universeGameBoxScoreLineSchema,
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
  UniverseGameLargestDeficit,
  UniverseInjuryEvent,
  UniverseGameLineups,
  UniverseGameSummary,
  UniversePlayerSeasonStats,
  UniverseAwardWinner,
  UniverseHonorTeam,
  UniverseAwardRace,
  UniverseAwardsLock,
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
  UniverseOffseasonStage,
  UniverseCounterAsk,
  UniverseNegotiationStatus,
  UniverseNegotiation,
  UniverseDailySigning,
  UniverseWaveProgress,
  UniverseHardCapLock,
  HotSeatFrozenFirstPick,
  UniverseOffseasonState,
  UniverseRetirementRecord,
  UniverseProgressionState,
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
  UniverseSeasonStreakRecord,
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
  UniverseReceipt,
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

/**
 * Transitional alias while the web OverviewStakes variant file (owned by
 * the FU-improvements thread) still references the old name. Remove once
 * that file adopts UniverseState.
 *
 * @deprecated Use UniverseState.
 */
export type HotSeatState = UniverseState;
