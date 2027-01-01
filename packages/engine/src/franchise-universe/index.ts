export {
  concludeLapsedRolePromises,
  createUniverseBaseState,
  ensureFutureDraftAssets,
  emptySeasonState,
  syncUniverseCoaching,
  type UniverseInitialTeam,
} from './state.ts';
export {
  defaultUniverseStartingFive,
  universeRotationProjectionFor,
  rebalanceUniverseMinuteTargets,
  universeTwoWayLockedIds,
  resolveUniverseRotation,
  type UniverseRotationOptions,
} from './rotation.ts';
export {
  computeUniverseStandings,
  playoffTeamsPerConferenceFor,
  toTradeGmAssignments,
  toTradeLeagueIndex,
  toTradeLeagueSnapshot,
} from './projections.ts';
export { archiveUniverseSeason, buildUniverseReportCard, buildUniverseSeasonArchive, championHistoryOf } from './history.ts';
export {
  blankUniverseCareerStatLine,
  blankUniverseCareerTotals,
  championshipPlayerIdsOf,
  foldUniverseCareerSeason,
  previousTeamIdOf,
  recordUniverseCareerEvent,
  recordUniverseRetiredPlayer,
  type UniverseCareerStintInput,
} from './career-history.ts';
export {
  UNIVERSE_PAUSE_CONDITION_IDS,
  playoffPictureForRows,
  playoffPictureOf,
  snapshotUniversePauseState,
  universePauseHit,
  universePauseHitBetween,
  type PlayoffPictureRow,
  type UniversePauseConditionId,
  type UniversePauseHit,
  type UniversePausePolicy,
  type UniversePauseSnapshot,
  type UniversePlayoffPicture,
} from './pause-conditions.ts';
export {
  buildUniverseAwardsView,
  ensureUniverseAwardsLocks,
  universeRegularStatsRows,
  lockUniverseFinalsMvp,
  type UniverseAwardRaceView,
  type UniverseAwardsView,
  type UniverseHonorTeamView,
} from './awards.ts';
export { mergeUniverseStatsRows, universeRegularStatsStintRows } from './stats-rows.ts';
export * from './game-plan.ts';
export * from './systems/index.ts';
export { scheduleForState as universeScheduleForState } from './phases/game-sim.ts';
export { advanceUniverseRegular } from './phases/regular-season.ts';
export { advanceUniversePlayoffs, ensureUniversePlayoffsSeeded, finishForLostRoundForTotal } from './phases/playoffs.ts';
export {
  ensureUniverseDraftStarted,
  evaluateUniverseDraftTrade,
  executeUniverseDraftTrade,
  generateUniverseProspects,
  generateUniverseUdfaProspects,
  universeDraftBoard,
  universeLotteryRevealView,
  universeUdfaMinimumDollars,
  inviteUniverseSummerLeague,
  autoInviteUniverseSummerLeague,
  makeUniverseDraftPick,
  revealUniverseLottery,
  runUniverseDraft,
  scoutUniverseProspect,
  signUniverseUdfa,
  simulateUniverseDraftPicks,
  startUniverseDraft,
  type UniverseDraftTradePreview,
  type UniverseDraftTradeRosterCount,
  type UniverseDraftTradeViolation,
} from './phases/draft.ts';
export {
  buildProspectIdentity,
  careerFactsForCandidate,
  coachabilityFor,
  deriveHistoricalIdentity,
  historicalSchemaIdentityFor,
  injuryRiskMultiplier,
  scoutReportFor,
  workEthicGrowthMultiplier,
  type HistoricalCareerFacts,
  type HistoricalIdentityProfile,
} from './prospect-identity.ts';
export { advanceUniverseOffseason } from './phases/offseason.ts';
export { staffAggressivenessOf, universeAutomationSettingsOf, type StaffAggressivenessPreset } from './automation-settings.ts';
export { applyUniverseStaffAutomation } from './automation.ts';
export { autoDeclineIncomingOffers, evaluateIncomingOfferNeed } from './trade-desk.ts';
export { advanceUniverseProgression } from './phases/progression.ts';
export { advanceUniverseNextSeason, continueUniverseRunState } from './phases/next-season.ts';
export {
  applyUniverseCommand,
  executeUniverseTrade,
  universeTradeOffersForPlayer,
  universeTradeOffersForUserBestPlayer,
  type UniverseCommandEnvironment,
  type UniverseCommandOutcome,
} from './commands.ts';
export {
  createUniverseProspect,
  createUniverseProspectClass,
  createSyntheticUniversePlayer,
  draftClassQualityOffsetFor,
  newProspectClassBuildState,
  syntheticNameForSeed,
  type ProspectClassBuildState,
} from './player-factory.ts';
export {
  interpolateUniverseSlider,
  resolveUniverseSettings,
  resolveUniverseSettingsForSetup,
  toPersistedUniverseSettings,
  universeGrowthScale,
  universeHistoryDriftOf,
  universeSettingsOf,
} from './universe-settings.ts';
export { createUniverseRuntimeDriver } from './universe-runtime.ts';
export {
  DEFAULT_UNIVERSE_LIVING_AI_FLAGS,
  UNIVERSE_PLAYER_ROLES,
  UNIVERSE_PLAYER_ROLE_LABELS,
  UNIVERSE_TEAM_TIMELINES,
  UNIVERSE_TEAM_TIMELINE_LABELS,
  classifyUniversePlayerRole,
  consecutiveFirstRoundExits,
  createUniverseFranchiseAiDriver,
  roleFitScoreFor,
  roleNeedForUniversePlayer,
  shoppingListForTeam,
  UNIVERSE_ROLE_NEED_LABELS,
  type UniverseAiExperimentRuntime,
  type UniverseExperimentPlayerSnapshot,
  type UniverseExperimentalRotationPlan,
  type UniverseLivingAiFlags,
  type UniversePlayerRole,
  type UniverseTeamSeasonPlan,
  type UniverseTeamShoppingList,
  type UniverseTeamTimeline,
} from './ai/franchise-ai.ts';
export {
  universeAutoDraftSeed,
  universeDraftClassSeed,
  universeGameSeed,
  universeLotterySeed,
  universeOffseasonSeed,
  universeOffseasonSessionSeed,
  universeOffseasonTradeSeed,
  universeProgressionCareerSeed,
  universeScheduleSeed,
  universeScoutingSeed,
  universeTradeMarketSeed,
} from './seeds.ts';
export { seasonKeyForYear } from './util.ts';
export {
  defaultFrontOfficeSectionFor,
  universePhaseDescriptor,
  phaseLabel,
  seasonLoopSteps,
  seasonTransitionSteps,
} from './phase-machine.ts';
export {
  activeFrozenFirstRoundPicks,
  applyActiveFrozenPickToCapSheet,
  frozenPenaltyYearForTeam,
  frozenPickAssetIdsForState,
  syncSecondApronPickFreezes,
} from './hard-cap.ts';
export {
  getHotSeatScenarioRule,
  scenarioCoreStatus,
  scenarioMandateFor,
  scenarioMandateReachable,
  type UniverseRunTotals,
} from './variants/hot-seat/scenario-rules.ts';
export {
  applyHotSeatMandateGradePolicy,
  buildUniverseCapSummary,
  capTierFor,
  collectUniverseRunMetrics,
  describeTradePieces,
  draftLedgerStats,
  evaluateHotSeatMandate,
  expectedOverallForPick,
  hotSeatGradeForScore,
  tradeLedgerStats,
  userRosterOf,
  winPctOf,
} from './insights.ts';
export { awardUniverseBadge } from './badges.ts';
export { applyUniverseStarPatience, buildUniversePatienceBoard, universePlayoffResultsByTeam } from './patience.ts';
export {
  applyHotSeatPostseasonAssessment,
  buildHotSeatOutcomeView,
  buildHotSeatSeatAssessment,
  buildHotSeatSeatOutlook,
  freezeCompletedHotSeatOutcome,
} from './variants/hot-seat/seat.ts';
export * from './variants/rebuild-rush/index.ts';
export {
  UNIVERSE_TRADE_GAIN_RATIO_LIMIT,
  UNIVERSE_YOUNG_CORE_MAX_AGE,
  UNIVERSE_YOUNG_CORE_MIN_OVERALL,
  UNIVERSE_YOUNG_CORE_MIN_RETURN_RATIO,
  universeTradeStandardsForValue,
  universeTradeStandardsOf,
  expireUniverseIncomingOffers,
  fizzleLapsedUniverseOffseasonRumors,
  universeHasLiveOffseasonOffer,
  universeLegalTradeCounters,
  universePartnerTradeAcceptance,
  universePendingIncomingOffers,
  universeShopTradeAsset,
  universeShopTradePackage,
  universeShopTradePlayer,
  universeShopTradeTarget,
  universeTeamTradeAcceptance,
  universeTeamTradeAcceptanceForIndex,
  universeTradeBlock,
  universeTradeDirectionFor,
  universeTradeRosterBoundsForPhase,
  universeTradeVerdict,
  universeUserTradeEvaluation,
  isUniverseIncomingOfferExpired,
  type UniverseRosterCountAfterTrade,
  type UniverseTeamTradeAcceptance,
  type UniverseTradeVerdict,
  type UniverseTradeViolation,
} from './trade-tools.ts';
export {
  findUniverseThreeTeamProposal,
  universeIncomingOfferChance,
  universeTradeWindowForSlot,
  runUniverseOffseasonAiTrades,
  runProactiveAiTrades,
  type UniverseTradeWindow,
} from './ai-gm.ts';
export {
  UNIVERSE_FREE_AGENCY_DAY_LIMIT,
  advanceUniverseFreeAgencyDay,
  advanceUniverseOffseasonStep,
  autoCompleteUniverseOffseason,
  autoHandleUniverseExtensions,
  autoResolveUniverseTeamOptions,
  decideUniverseOption,
  evaluateUniverseFreeAgentOffer,
  evaluateUniverseSignAndTrade,
  executeUniverseSignAndTrade,
  universeOffseasonBoard,
  universeOffseasonOfferPreview,
  meetUniverseFreeAgent,
  offerUniverseExtension,
  setUniverseOffseasonDelegation,
  startUniverseOffseason,
  submitUniverseFreeAgentBid,
  withdrawUniverseFreeAgentBid,
  type UniverseFreeAgentOfferInput,
  type UniverseSignAndTradeEvaluation,
  type UniverseSignAndTradeInput,
} from './offseason-session.ts';
export { developmentStaffScoreForTeam } from './offseason-offers.ts';
export {
  capPresentationForState,
  capSummaryForState,
  deadlineStatusOf,
  deadMoneyDollarsOf,
  universeContractLedger,
  universeRotationProjection,
  offseasonPrimaryActionOf,
  regularSeasonPacingOf,
  seasonCapLinesFor,
  teamCapPresentationOf,
  teamPayrollDollarsOf,
  type UniverseCapPresentation,
  type UniverseOffseasonPrimaryAction,
  type UniverseSeasonCapLines,
  type UniverseTeamCapPresentation,
} from './views.ts';
export {
  UNIVERSE_TWO_WAY_SALARY_DOLLARS,
  addPlayerToFreeAgentPool,
  buyoutTermsFor,
  convertRosterSlot,
  deadMoneyDueThisSeason,
  maintainAiRosters,
  processRosterExpirations,
  rosterCountsForTeam,
  rosterMovePhaseError,
  rosterSlotOf,
  rotationOptionsForState,
  signFreeAgentToTeam,
  twoWayConversionReason,
  twoWayEligibilityReason,
  twoWayGamesPlayedForTeam,
  unsignedPlayerMarketRejectionReason,
  waivePlayerFromTeam,
} from './roster.ts';
export {
  buildLeagueTradeAvailability,
  buildOrCarryOverOrganizationalPlans,
  buildPreseasonExpectations,
  classifyPlayerTradeAvailability,
  deriveChampionshipWindow,
} from './organizational-plans.ts';
export {
  PROMISE_OPPORTUNITY_GAMES,
  evaluateUniverseMorale,
  moralePatienceAdjustment,
  roleExpectationLabel,
  type PlayerMoraleAssessment,
} from './morale.ts';
export { advancePersistedMorale, emptyPersistedMoraleStore, moodAdjustedRatings } from './persisted-morale.ts';
export {
  advanceUniverseInjuryAfterMissedGame,
  advanceUniverseReturnAfterGame,
  applyUniverseInjuryToHealth,
  createUniverseInjuryEvent,
  emptyUniversePlayerHealth,
  universeDurabilityProfile,
  universeFatigueStrainScale,
  universeHealthSettingsOf,
  universeInjuryGamesForDurationSetting,
  universeInjuryProbabilityFor,
  universeInjurySeverityMultiplier,
  universeInjurySeverityFromGames,
  universeInjurySeverityOf,
  universeLoadProfileFor,
  universeRecoveryScaleOf,
  universeRestingForDay,
  universeTrainingIntensityOf,
  universeTrainingProfileOf,
  normalizeUniversePlayerHealth,
  sampleUniverseInjury,
} from './health.ts';
export { buildUniverseWireFeed, projectUniverseStorySparks } from './wire.ts';
export { buildUniverseImpact, buildUniverseLeagueImpact } from './impact.ts';
export { buildUniverseDevelopmentStats, type UniverseDevelopmentImpactSnapshot } from './development-history.ts';
export { buildUniverseSeasonRecordBook } from './records.ts';
export { buildUniversePowerBoard, type FranchiseUniversePowerBoard } from './power.ts';
export * from './scenarios/index.ts';
export * from './variants/hot-seat/scenarios/index.ts';
export { buildFantasyDraftState, fantasyDraftCanFieldStartingFive } from './variants/fantasy-draft/build.ts';
export { buildFranchiseState, listUniverseStartingSeasons, startingTeamPreviewOf } from './variants/franchise/build.ts';
export { createUniverseState } from './create-universe-state.ts';
export { isUngradedUniverseRun, universeRunVariantOf } from './run-variant.ts';

export {
  buildCareerArcIndex,
  careerFactsFromArc,
  historyDriftCoefficients,
  resolvePlayerDestiny,
  type CareerArc,
} from './career-destiny.ts';

export { universityMentorshipForRoster } from './phases/progression.ts';
export {
  abilitySummaryFor,
  applyOverallEvaluation,
  currentAbilityForPlayer,
  evaluateUniverseOverall,
  performanceOverallOf,
  priorQualifyingSeasonsOf,
  reviewUniverseSeasonOveralls,
  UNIVERSE_MIDSEASON_IMPACT_SLOT,
} from './overall.ts';
