export {
  chooseOwnerMandate,
  createDefaultCoaching,
  createHotSeatState,
  ensureFutureDraftAssets,
  buildInitialDraftAssets,
  emptySeasonState,
  initialRosterBounds,
  playerContractForSeason,
  syncHotSeatCoaching,
  type CreateHotSeatStateInput,
  type HotSeatInitialTeam,
} from './state.ts';
export {
  clampHotSeatPlayerMinutes,
  defaultHotSeatStartingFive,
  hotSeatMinuteTargetTotal,
  hotSeatRotationProjectionFor,
  rebalanceHotSeatMinuteTargets,
  resolveHotSeatRotation,
  type HotSeatRotationDraftPlayer,
  type HotSeatRotationInput,
  type HotSeatRotationResolution,
} from './rotation.ts';
export {
  computeHotSeatStandings,
  playoffTeamsPerConferenceFor,
  toTradeGmAssignments,
  toTradeLeagueIndex,
  toTradeLeagueSnapshot,
} from './projections.ts';
export {
  archiveHotSeatSeason,
  buildHotSeatReportCard,
  buildHotSeatSeasonArchive,
  championHistoryOf,
} from './history.ts';
export {
  buildHotSeatAwardsView,
  ensureHotSeatAwardsLocks,
  HOT_SEAT_ALL_STAR_SLOT,
  hotSeatRegularStatsRows,
  lockHotSeatFinalsMvp,
  type HotSeatAwardRaceView,
  type HotSeatAwardsView,
  type HotSeatHonorTeamView,
} from './awards.ts';
export { scheduleForState as hotSeatScheduleForState } from './phases/game-sim.ts';
export { advanceHotSeatRegular } from './phases/regular-season.ts';
export {
  advanceHotSeatPlayoffs,
  ensureHotSeatPlayoffsSeeded,
  finishForLostRoundForTotal,
  seedHotSeatPlayoffs,
} from './phases/playoffs.ts';
export {
  ensureHotSeatDraftStarted,
  generateHotSeatProspects,
  hotSeatDraftBoard,
  hotSeatLotteryRevealView,
  makeHotSeatDraftPick,
  revealHotSeatLottery,
  runHotSeatDraft,
  scoutHotSeatProspect,
  simulateHotSeatDraftPicks,
  startHotSeatDraft,
} from './phases/draft.ts';
export { advanceHotSeatOffseason } from './phases/offseason.ts';
export { advanceHotSeatProgression } from './phases/progression.ts';
export { advanceHotSeatNextSeason, continueHotSeatRunState } from './phases/next-season.ts';
export {
  applyHotSeatCommand,
  executeHotSeatTrade,
  hotSeatCommandRejectionMessage,
  hotSeatTradeEvaluationForPartner,
  hotSeatTradeOffersForPlayer,
  hotSeatTradeOffersForUserBestPlayer,
  type HotSeatCommandEnvironment,
  type HotSeatCommandOutcome,
} from './commands.ts';
export {
  createHotSeatProspect,
  createSyntheticHotSeatPlayer,
  type SyntheticPlayerInput,
} from './player-factory.ts';
export {
  hotSeatAiTradeSeed,
  hotSeatAutoDraftSeed,
  hotSeatDraftClassSeed,
  hotSeatGameSeed,
  hotSeatLotterySeed,
  hotSeatOffseasonSeed,
  hotSeatOffseasonSessionSeed,
  hotSeatProgressionCareerSeed,
  hotSeatScheduleSeed,
  hotSeatScoutingSeed,
} from './seeds.ts';
export { seasonKeyForYear } from './util.ts';
export {
  getHotSeatScenarioRule,
  scenarioCoreStatus,
  scenarioMandateFor,
  scenarioMandateReachable,
  type HotSeatRunTotals,
  type HotSeatScenarioCorePlayer,
  type HotSeatScenarioExpectation,
  type HotSeatScenarioRule,
} from './scenario-rules.ts';
export {
  applyHotSeatMandateGradePolicy,
  buildHotSeatCapSummary,
  capTierFor,
  collectHotSeatRunMetrics,
  describeTradePieces,
  draftLedgerStats,
  evaluateHotSeatMandate,
  expectedOverallForPick,
  hotSeatGradeForScore,
  playoffSeriesWinsForPlayoffs,
  rosterBoundsFor,
  scenarioRuleForState,
  tradeLedgerStats,
  userPayrollDollars,
  userRosterOf,
  winPctOf,
  type DraftLedgerStats,
  type HotSeatGradePolicy,
  type HotSeatMandateEvaluation,
  type HotSeatRunMetricsOptions,
  type TradeLedgerStats,
} from './insights.ts';
export { awardHotSeatBadge, currentStretchBadges, type HotSeatBadgeInput } from './badges.ts';
export {
  applyHotSeatStarPatience,
  buildHotSeatPatienceBoard,
  evaluateHotSeatStarPatience,
  hotSeatPlayoffResultsByTeam,
  patienceDeltaLabel,
  recentPatienceEvents,
  starPlayoffResultForTeam,
  type HotSeatPatienceUpdate,
} from './patience.ts';
export {
  applyHotSeatPostseasonAssessment,
  buildHotSeatOutcomeView,
  buildHotSeatSeatAssessment,
  buildHotSeatSeatOutlook,
  freezeCompletedHotSeatOutcome,
  seatRequirementSummary,
  type HotSeatSeatAssessmentOptions,
} from './seat.ts';
export {
  HOT_SEAT_TRADE_GAIN_RATIO_LIMIT,
  HOT_SEAT_TRADE_OFFSEASON_ROSTER_MIN,
  HOT_SEAT_TRADE_ROSTER_MAX,
  HOT_SEAT_YOUNG_CORE_MAX_AGE,
  HOT_SEAT_YOUNG_CORE_MIN_OVERALL,
  HOT_SEAT_YOUNG_CORE_MIN_RETURN_RATIO,
  hotSeatIncomingTradeOffers,
  hotSeatLegalTradeCounters,
  hotSeatPartnerTradeAcceptance,
  hotSeatShopTradeAsset,
  hotSeatShopTradePlayer,
  hotSeatShopTradeTarget,
  hotSeatTeamTradeAcceptance,
  hotSeatTradeBlock,
  hotSeatTradeOffersForDraftAsset,
  hotSeatTradeRosterBoundsForPhase,
  hotSeatTradeVerdict,
  hotSeatUserTradeEvaluation,
  type HotSeatRosterCountAfterTrade,
  type HotSeatTeamTradeAcceptance,
  type HotSeatTradeVerdict,
  type HotSeatTradeViolation,
} from './trade-tools.ts';
export { runProactiveAiTrades } from './ai-gm.ts';
export {
  advanceHotSeatOffseasonStep,
  autoCompleteHotSeatOffseason,
  decideHotSeatOption,
  evaluateHotSeatFreeAgentOffer,
  hotSeatOffseasonBoard,
  hotSeatOffseasonOfferPreview,
  hotSeatUsedToolsForSession,
  offerHotSeatExtension,
  setHotSeatOffseasonDelegation,
  startHotSeatOffseason,
  submitHotSeatFreeAgentBid,
  withdrawHotSeatFreeAgentBid,
  type HotSeatFreeAgentOfferInput,
} from './offseason-session.ts';
export { hotSeatRotationProjection, hotSeatRosterSummary } from './views.ts';
export {
  buildHotSeatWireFeed,
  buildHotSeatWirePrompt,
  hotSeatWireEra,
  projectHotSeatStorySparks,
  type HotSeatWireOptions,
} from './wire.ts';
export {
  buildHotSeatImpact,
  buildHotSeatLeagueImpact,
  type HotSeatImpactSummary,
  type HotSeatLeagueImpactSummary,
} from './impact.ts';
export { buildHotSeatSeasonRecordBook } from './records.ts';
export {
  buildHotSeatPowerBoard,
  type HotSeatPlayoffOddsRow,
  type HotSeatPowerBoard,
  type HotSeatPowerRankRow,
} from './power.ts';
export * from './scenarios/index.ts';
