import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { franchiseIdSchema, idSchema, seedSchema, seasonKeySchema } from './ids.ts';
import { starPatienceEventSchema } from './offseason.ts';
import {
  HOT_SEAT_MAX_HISTORY_SEASONS,
  HOT_SEAT_STATE_SCHEMA_VERSION,
} from './hot-seat-versions.ts';
import { hotSeatHealthSettingsSchema } from './hot-seat-health.ts';
import { hotSeatAutomationSettingsSchema } from './hot-seat-automation.ts';
import {
  _idString,
  _isoDateTime,
  _nonnegativeInt,
  hotSeatPhaseSchema,
  hotSeatStatusSchema,
  myNbaRunVariantSchema,
} from './hot-seat-core.ts';
import type { HotSeatScenarioId } from './hot-seat-core.ts';
import { hotSeatPlayerSchema } from './hot-seat-player.ts';
import { hotSeatLivingAiSnapshotSchema } from './hot-seat-living-ai.ts';
import { hotSeatFranchiseSystemsSchema } from './hot-seat-franchise.ts';
import {
  hotSeatBuyoutSchema,
  hotSeatDraftAssetSchema,
  hotSeatTeamSchema,
} from './hot-seat-roster.ts';
import {
  hotSeatCoachingSchema,
  hotSeatHeaderSchema,
  hotSeatRolePromiseSchema,
} from './hot-seat-coaching.ts';
import type { HotSeatMandate } from './hot-seat-coaching.ts';
import {
  hotSeatGmLedgerEntrySchema,
  hotSeatIncomingTradeOfferSchema,
  hotSeatLeagueStorySchema,
  hotSeatLeagueTransactionSchema,
  hotSeatTradeRumorSchema,
} from './hot-seat-market.ts';
import { hotSeatInjuryEventSchema } from './hot-seat-game.ts';
import {
  hotSeatDraftStateSchema,
  hotSeatPlayoffStateSchema,
  hotSeatSeasonStateSchema,
} from './hot-seat-season.ts';
import {
  hotSeatFrozenFirstPickSchema,
  hotSeatHardCapLockSchema,
  hotSeatOffseasonStateSchema,
  hotSeatProgressionStateSchema,
} from './hot-seat-offseason-schemas.ts';
import { hotSeatSeasonArchiveSchema } from './hot-seat-records.ts';
import {
  hotSeatCareerTotalsSchema,
  hotSeatFrozenOutcomeSchema,
  hotSeatSeatAssessmentSchema,
} from './hot-seat-outcome.ts';

/**
 * Persisted mood/chemistry bookkeeping for a run. Presence of this store
 * is the feature flag: `createHotSeatState` initializes it for new runs,
 * legacy saves lack it and keep the derived-only morale behavior exactly.
 */
export const hotSeatPersistedMoraleSchema = z.object({
  teamChemistry: z.record(_idString, z.number().min(0).max(100)).default({}),
  losingSlots: z.record(_idString, z.number().int().min(0).max(999)).default({}),
  shortMinutesBlocks: z.record(_idString, z.number().int().min(0).max(999)).default({}),
  pressLeakBlocks: z.record(_idString, z.number().int().min(0).max(999)).default({}),
});
export type HotSeatPersistedMorale = z.infer<typeof hotSeatPersistedMoraleSchema>;

export const hotSeatStateSchema = z
  .object({
    schemaVersion: z.literal(HOT_SEAT_STATE_SCHEMA_VERSION),
    runId: idSchema,
    runSeed: seedSchema,
    variant: myNbaRunVariantSchema.optional(),
    status: hotSeatStatusSchema,
    createdAtIso: _isoDateTime,
    updatedAtIso: _isoDateTime,
    seasonYear: z.number().int().min(1900).max(2100),
    seasonKey: seasonKeySchema,
    phase: hotSeatPhaseSchema,
    revision: _nonnegativeInt,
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
    history: z.array(hotSeatSeasonArchiveSchema).max(HOT_SEAT_MAX_HISTORY_SEASONS),
    careerTotals: hotSeatCareerTotalsSchema.optional(),
    seatAssessments: z.array(hotSeatSeatAssessmentSchema).max(20).default([]),
    frozenOutcome: hotSeatFrozenOutcomeSchema.nullable().default(null),
    patienceEvents: z.array(starPatienceEventSchema).max(100).default([]),
    rolePromises: z.record(_idString, hotSeatRolePromiseSchema).optional(),
    /** Persisted mood/chemistry store; absent on legacy (derived-only) saves. */
    persistedMorale: hotSeatPersistedMoraleSchema.optional(),
    /** Living-AI runtime memory for living-managed runs (absent on historical/legacy saves). */
    livingAi: hotSeatLivingAiSnapshotSchema.optional(),
    /** Persistent staff market, injury-crisis roster, and era-fidelity memory. */
    franchiseSystems: hotSeatFranchiseSystemsSchema.optional(),
    tradeRumors: z.array(hotSeatTradeRumorSchema).max(60).default([]),
    incomingTradeOffers: z.array(hotSeatIncomingTradeOfferSchema).max(24).default([]),
    leagueTransactions: z.array(hotSeatLeagueTransactionSchema).max(200).default([]),
    /** Persisted living-league beats (pivots, shutdowns, signings, callups) for the wire. */
    leagueStories: z.array(hotSeatLeagueStorySchema).max(240).default([]),
    injuryEvents: z.array(hotSeatInjuryEventSchema).max(300).default([]),
    /** Health controls (injury frequency slider + training staff quality). */
    healthSettings: hotSeatHealthSettingsSchema.optional(),
    /** Run-level staff delegation and trade-desk policy; absent on older saves. */
    automation: hotSeatAutomationSettingsSchema.optional(),
    /** Waive/buyout dead money recorded this run (old saves default to none). */
    buyouts: z.array(hotSeatBuyoutSchema).max(200).default([]),
    /**
     * Unsigned players available to sign: waived and bought-out players,
     * expired 10-day/two-way contracts, and unsigned offseason free agents.
     * Kept disjoint from `players` so a player is never rostered twice.
     */
    freeAgentPlayers: z.array(hotSeatPlayerSchema).max(400).default([]),
    /** Acquired hard-cap locks that stay active through their contract season. */
    hardCapLocks: z.array(hotSeatHardCapLockSchema).max(60).default([]),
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
  HOT_SEAT_STARTABLE_SCENARIO_IDS,
  hotSeatScenarioIdSchema,
  hotSeatStartableScenarioIdSchema,
  MYNBA_RUN_VARIANTS,
  myNbaRunVariantSchema,
  HOT_SEAT_PHASES,
  hotSeatPhaseSchema,
  HOT_SEAT_STATUSES,
  hotSeatStatusSchema,
  HOT_SEAT_DRAFT_CLASS_VERSION,
  HOT_SEAT_DRAFT_WORKOUT_LIMIT,
  HOT_SEAT_MAX_HISTORY_SEASONS,
  HOT_SEAT_MAX_ROSTER_SIZE,
  HOT_SEAT_MIN_ROSTER_SIZE,
  HOT_SEAT_STATE_SCHEMA_VERSION,
  HOT_SEAT_BUYOUT_DISCOUNT_RATE,
  HOT_SEAT_SUMMER_LEAGUE_INVITE_LIMIT,
  HOT_SEAT_TEN_DAY_MAX_CONSECUTIVE_STINTS,
  HOT_SEAT_TEN_DAY_SLOTS,
  HOT_SEAT_TRADE_DEADLINE_SLOT,
  HOT_SEAT_TWO_WAY_GAME_LIMIT,
  HOT_SEAT_TWO_WAY_MAX,
  HOT_SEAT_UDFA_POOL_SIZE,
  HOT_SEAT_UDFA_SIGN_LIMIT,
} from './hot-seat-core.ts';
export type {
  HotSeatScenarioId,
  HotSeatStartableScenarioId,
  MyNbaRunVariant,
  HotSeatPhase,
  HotSeatStatus,
} from './hot-seat-core.ts';
export {
  hotSeatContractOptionTypeSchema,
  hotSeatContractSchema,
  hotSeatPositionsSchema,
  HOT_SEAT_WORK_ETHIC_TIERS,
  hotSeatWorkEthicTierSchema,
  HOT_SEAT_CHARACTER_TIERS,
  hotSeatCharacterTierSchema,
  HOT_SEAT_INJURY_HISTORY_TIERS,
  hotSeatInjuryHistoryTierSchema,
  HOT_SEAT_BODY_TYPES,
  hotSeatBodyTypeSchema,
  HOT_SEAT_PROSPECT_TRAITS,
  hotSeatProspectTraitSchema,
  hotSeatCombineMeasurablesSchema,
  hotSeatPlayerIdentitySchema,
  hotSeatScoutReportSchema,
  hotSeatDevelopmentStatsSchema,
  hotSeatDevelopmentEntrySchema,
  HOT_SEAT_DEMAND_STAGES,
  hotSeatDemandStageSchema,
  hotSeatPlayerSchema,
} from './hot-seat-player.ts';
export type {
  HotSeatContractOptionType,
  HotSeatContract,
  HotSeatPositions,
  HotSeatWorkEthicTier,
  HotSeatCharacterTier,
  HotSeatInjuryHistoryTier,
  HotSeatBodyType,
  HotSeatProspectTrait,
  HotSeatCombineMeasurables,
  HotSeatPlayerIdentity,
  HotSeatProspectIdentity,
  HotSeatScoutReport,
  HotSeatDevelopmentStats,
  HotSeatDevelopmentEntry,
  HotSeatDemandStage,
  HotSeatPlayer,
  HotSeatRosterSlot,
} from './hot-seat-player.ts';
export {
  hotSeatBuyoutSchema,
  hotSeatTeamSchema,
  hotSeatDraftPickAssetSchema,
  hotSeatDraftSwapAssetSchema,
  hotSeatDraftAssetSchema,
  hotSeatProspectSchema,
} from './hot-seat-roster.ts';
export type {
  HotSeatBuyout,
  HotSeatTeam,
  HotSeatDraftPickAsset,
  HotSeatDraftSwapAsset,
  HotSeatDraftAsset,
  HotSeatProspect,
} from './hot-seat-roster.ts';
export {
  hotSeatTrainingIntensitySchema,
  HOT_SEAT_ROLE_EXPECTATIONS,
  hotSeatRoleExpectationSchema,
  HOT_SEAT_STARTING_FIVE_SIZE,
  HOT_SEAT_MAX_PLAYER_MINUTES,
  HOT_SEAT_MINUTE_TOTAL,
  hotSeatRolePromiseSchema,
  HOT_SEAT_TRAINING_FOCUSES,
  hotSeatTrainingFocusSchema,
  HOT_SEAT_OFFSEASON_PROGRAMS,
  hotSeatOffseasonProgramSchema,
  hotSeatCoachingSchema,
  HOT_SEAT_MANDATE_KINDS,
  hotSeatMandateKindSchema,
  hotSeatMandateSchema,
  hotSeatStretchBadgeSchema,
  hotSeatHeaderSchema,
} from './hot-seat-coaching.ts';
export type {
  HotSeatTrainingIntensity,
  HotSeatRoleExpectation,
  HotSeatRolePromise,
  HotSeatTrainingFocus,
  HotSeatOffseasonProgram,
  HotSeatCoaching,
  HotSeatMandateKind,
  HotSeatMandate,
  HotSeatStretchBadge,
  HotSeatHeader,
} from './hot-seat-coaching.ts';
export {
  hotSeatTradeLedgerEntrySchema,
  hotSeatDraftLedgerEntrySchema,
  hotSeatGmLedgerEntrySchema,
  hotSeatLeagueTransactionSchema,
  HOT_SEAT_LEAGUE_STORY_KINDS,
  hotSeatLeagueStoryKindSchema,
  hotSeatLeagueStorySchema,
  HOT_SEAT_TRADE_MARKET_WINDOWS,
  hotSeatTradeMarketWindowSchema,
  HOT_SEAT_TRADE_RUMOR_KINDS,
  hotSeatTradeRumorKindSchema,
  hotSeatTradeRumorSchema,
  HOT_SEAT_INCOMING_OFFER_STATUSES,
  hotSeatIncomingOfferStatusSchema,
  hotSeatIncomingTradeOfferSchema,
} from './hot-seat-market.ts';
export type {
  HotSeatTradeLedgerEntry,
  HotSeatDraftLedgerEntry,
  HotSeatGmLedgerEntry,
  HotSeatLeagueTransaction,
  HotSeatLeagueStoryKind,
  HotSeatLeagueStory,
  HotSeatTradeMarketWindow,
  HotSeatTradeRumorKind,
  HotSeatTradeRumor,
  HotSeatIncomingOfferStatus,
  HotSeatIncomingTradeOffer,
} from './hot-seat-market.ts';
export {
  hotSeatGameBoxScoreLineSchema,
  hotSeatGameLargestDeficitSchema,
  hotSeatInjuryEventSchema,
  hotSeatGameLineupsSchema,
  hotSeatGameSummarySchema,
  hotSeatPlayerSeasonStatsSchema,
  hotSeatAwardWinnerSchema,
  hotSeatHonorTeamSchema,
  hotSeatAwardRaceSchema,
  hotSeatAwardsLockSchema,
} from './hot-seat-game.ts';
export type {
  HotSeatGameBoxScoreLine,
  HotSeatGameLargestDeficit,
  HotSeatInjuryEvent,
  HotSeatGameLineups,
  HotSeatGameSummary,
  HotSeatPlayerSeasonStats,
  HotSeatAwardWinner,
  HotSeatHonorTeam,
  HotSeatAwardRace,
  HotSeatAwardsLock,
} from './hot-seat-game.ts';
export {
  hotSeatPlayerHealthSchema,
  hotSeatTeamHealthSchema,
  hotSeatSeasonStateSchema,
  hotSeatPlayoffStateSchema,
  hotSeatLotteryResultSchema,
  hotSeatDraftOrderSlotSchema,
  hotSeatDraftPickResultSchema,
  hotSeatSummerLeagueLineSchema,
  hotSeatDraftStateSchema,
} from './hot-seat-season.ts';
export type {
  HotSeatPlayerHealth,
  HotSeatTeamHealth,
  HotSeatSeasonState,
  HotSeatPlayoffState,
  HotSeatLotteryResult,
  HotSeatDraftOrderSlot,
  HotSeatDraftPickResult,
  HotSeatSummerLeagueLine,
  HotSeatDraftState,
} from './hot-seat-season.ts';
export {
  hotSeatOffseasonFreeAgentSchema,
  hotSeatOffseasonOptionPromptSchema,
  HOT_SEAT_OFFSEASON_STAGES,
  hotSeatOffseasonStageSchema,
  hotSeatCounterAskSchema,
  HOT_SEAT_NEGOTIATION_STATUSES,
  hotSeatNegotiationStatusSchema,
  hotSeatNegotiationSchema,
  hotSeatDailySigningSchema,
  hotSeatWaveProgressSchema,
  hotSeatHardCapLockSchema,
  hotSeatFrozenFirstPickSchema,
  hotSeatOffseasonStateSchema,
  hotSeatRetirementRecordSchema,
  hotSeatProgressionStateSchema,
} from './hot-seat-offseason-schemas.ts';
export type {
  HotSeatOffseasonFreeAgent,
  HotSeatOffseasonOptionPrompt,
  HotSeatOffseasonStage,
  HotSeatCounterAsk,
  HotSeatNegotiationStatus,
  HotSeatNegotiation,
  HotSeatDailySigning,
  HotSeatWaveProgress,
  HotSeatHardCapLock,
  HotSeatFrozenFirstPick,
  HotSeatOffseasonState,
  HotSeatRetirementRecord,
  HotSeatProgressionState,
} from './hot-seat-offseason-schemas.ts';
export {
  hotSeatStandingRowSchema,
  hotSeatPlayerLeaderSchema,
  HOT_SEAT_PLAYER_GAME_RECORD_CATEGORIES,
  hotSeatPlayerGameRecordCategorySchema,
  hotSeatSeasonGameRecordSchema,
  hotSeatSeasonStreakRecordSchema,
  hotSeatSeasonPlayerGameRecordSchema,
  hotSeatSeasonRecordBookSchema,
  hotSeatSeasonArchiveSchema,
} from './hot-seat-records.ts';
export type {
  HotSeatStandingRow,
  HotSeatPlayerLeader,
  HotSeatPlayerGameRecordCategory,
  HotSeatSeasonGameRecord,
  HotSeatSeasonStreakRecord,
  HotSeatSeasonPlayerGameRecord,
  HotSeatSeasonRecordBook,
  HotSeatSeasonArchive,
} from './hot-seat-records.ts';
export {
  HOT_SEAT_GRADES,
  hotSeatGradeSchema,
  hotSeatReceiptSchema,
  hotSeatScoreComponentSchema,
  hotSeatFrozenRosterPlayerSchema,
  hotSeatFrozenFinancialsSchema,
  hotSeatReportCardSchema,
  HOT_SEAT_SEAT_STATUSES,
  hotSeatSeatStatusSchema,
  hotSeatRequirementResultSchema,
  hotSeatSeatAssessmentSchema,
  hotSeatCareerTotalsSchema,
  hotSeatFrozenOutcomeSchema,
} from './hot-seat-outcome.ts';
export type {
  HotSeatGrade,
  HotSeatReceipt,
  HotSeatScoreComponent,
  HotSeatFrozenRosterPlayer,
  HotSeatFrozenFinancials,
  HotSeatReportCard,
  HotSeatSeatStatus,
  HotSeatRequirementResult,
  HotSeatSeatAssessment,
  HotSeatCareerTotals,
  HotSeatFrozenOutcome,
} from './hot-seat-outcome.ts';
