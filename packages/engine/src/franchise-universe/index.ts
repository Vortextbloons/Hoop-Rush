export {
  chooseOwnerMandate,
  createDefaultCoaching,
  createUniverseBaseState,
  ensureFutureDraftAssets,
  universeHealthSettingsForSetup,
  buildInitialDraftAssets,
  emptySeasonState,
  syncUniverseCoaching,
  type CreateUniverseBaseStateInput,
  type UniverseInitialTeam,
} from './state.ts';
export {
  clampUniversePlayerMinutes,
  defaultUniverseStartingFive,
  universeRotationProjectionFor,
  rebalanceUniverseMinuteTargets,
  universeTwoWayLockedIds,
  resolveUniverseRotation,
  type UniverseRotationDraftPlayer,
  type UniverseRotationOptions,
  type UniverseRotationInput,
  type UniverseRotationResolution,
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
  buildUniverseAwardsView,
  ensureUniverseAwardsLocks,
  UNIVERSE_ALL_STAR_SLOT,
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
export {
  advanceUniversePlayoffs,
  ensureUniversePlayoffsSeeded,
  finishForLostRoundForTotal,
  seedUniversePlayoffs,
} from './phases/playoffs.ts';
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
  type UniverseUdfaContractKind,
} from './phases/draft.ts';
export {
  buildProspectIdentity,
  careerFactsForCandidate,
  coachabilityFor,
  deriveHistoricalIdentity,
  historicalArchetypeLabel,
  historicalSchemaIdentityFor,
  injuryRiskMultiplier,
  scoutReportFor,
  workEthicGrowthMultiplier,
  type HistoricalArchetype,
  type HistoricalCareerFacts,
  type HistoricalGrowthCurve,
  type HistoricalIdentityProfile,
} from './prospect-identity.ts';
export { advanceUniverseOffseason } from './phases/offseason.ts';
export { staffAggressivenessOf, universeAutomationSettingsOf, type StaffAggressivenessPreset } from './automation-settings.ts';
export {
  applyUniverseStaffAutomation,
  universeHasUndecidedExtensionCandidates,
  type UniverseStaffAutomationOptions,
  type UniverseStaffAutomationOutcome,
} from './automation.ts';
export {
  UNIVERSE_NEED_FILL_THRESHOLD,
  UNIVERSE_NEED_VALUE_FLOOR_RATIO,
  autoDeclineIncomingOffers,
  evaluateIncomingOfferNeed,
  type IncomingOfferNeedVerdict,
} from './trade-desk.ts';
export { advanceUniverseProgression } from './phases/progression.ts';
export { advanceUniverseNextSeason, continueUniverseRunState, type UniverseRollSummary } from './phases/next-season.ts';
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
  type SyntheticPlayerInput,
} from './player-factory.ts';
export {
  interpolateUniverseSlider,
  resolveUniverseSettings,
  resolveUniverseSettingsForSetup,
  toPersistedUniverseSettings,
  universeGrowthScale,
  universeHistoryDriftOf,
  universeSettingsOf,
  type ResolvedUniverseSettings,
  type UniverseSetupSettingsInput,
} from './universe-settings.ts';
export { createUniverseRuntimeDriver, type UniverseRuntimeDriver } from './universe-runtime.ts';
export {
  DEFAULT_UNIVERSE_LIVING_AI_FLAGS,
  UNIVERSE_PLAYER_ROLES,
  UNIVERSE_PLAYER_ROLE_LABELS,
  UNIVERSE_TEAM_TIMELINES,
  UNIVERSE_TEAM_TIMELINE_LABELS,
  classifyUniversePlayerRole,
  createUniverseFranchiseAiDriver,
  roleFitScoreFor,
  roleNeedForUniversePlayer,
  type UniverseAiExperimentRuntime,
  type UniverseExperimentPlayerSnapshot,
  type UniverseExperimentalRotationPlan,
  type UniverseLivingAiFlags,
  type UniversePlayerRole,
  type UniverseTeamSeasonPlan,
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
  UNIVERSE_PHASE_DESCRIPTORS,
  phaseLabel,
  seasonLoopSteps,
  seasonTransitionSteps,
  type UniversePhaseDescriptor,
  type UniversePhaseStep,
  type UniversePrimaryActionKind,
  type UniverseWorkspaceSection,
} from './phase-machine.ts';
export {
  activeFrozenFirstRoundPicks,
  applyActiveFrozenPickToCapSheet,
  frozenPenaltyYearForTeam,
  frozenPickAssetIdsForState,
  nextUnconsumedDraftYear,
  syncSecondApronPickFreezes,
  type FrozenFirstRoundPick,
} from './hard-cap.ts';
export {
  getHotSeatScenarioRule,
  scenarioCoreStatus,
  scenarioMandateFor,
  scenarioMandateReachable,
  type UniverseRunTotals,
  type HotSeatScenarioCorePlayer,
  type HotSeatScenarioExpectation,
  type HotSeatScenarioRule,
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
  playoffSeriesWinsForPlayoffs,
  tradeLedgerStats,
  userRosterOf,
  winPctOf,
  type DraftLedgerStats,
  type HotSeatGradePolicy,
  type HotSeatMandateEvaluation,
  type UniverseRunMetricsOptions,
  type TradeLedgerStats,
} from './insights.ts';
export { awardUniverseBadge, type UniverseBadgeInput } from './badges.ts';
export {
  applyUniverseStarPatience,
  buildUniversePatienceBoard,
  evaluateUniverseStarPatience,
  universePlayoffResultsByTeam,
  starPlayoffResultForTeam,
  type UniversePatienceUpdate,
} from './patience.ts';
export {
  applyHotSeatPostseasonAssessment,
  buildHotSeatOutcomeView,
  buildHotSeatSeatAssessment,
  buildHotSeatSeatOutlook,
  freezeCompletedHotSeatOutcome,
  type HotSeatSeatAssessmentOptions,
} from './variants/hot-seat/seat.ts';
export * from './variants/rebuild-rush/index.ts';
export {
  UNIVERSE_TRADE_GAIN_RATIO_LIMIT,
  UNIVERSE_TRADE_OFFSEASON_ROSTER_MIN,
  UNIVERSE_TRADE_ROSTER_MAX,
  UNIVERSE_YOUNG_CORE_MAX_AGE,
  UNIVERSE_YOUNG_CORE_MIN_OVERALL,
  UNIVERSE_YOUNG_CORE_MIN_RETURN_RATIO,
  universeTradeStandardsForValue,
  universeTradeStandardsOf,
  type UniverseTradeStandards,
  expireUniverseIncomingOffers,
  fizzleLapsedUniverseOffseasonRumors,
  universeHasLiveOffseasonOffer,
  universeLegalTradeCounters,
  universePartnerTradeAcceptance,
  universePendingIncomingOffers,
  universeShopTradeAsset,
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
  universeIncomingOfferMultiplier,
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
  playersForTeam,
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
  type UniverseRosterCounts,
  type UniverseSigningKind,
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
  ROLE_EXPECTED_MINUTES,
  ROLE_EXPECTED_USAGE,
  demandDestinationFor,
  evaluateUniverseMorale,
  moralePatienceAdjustment,
  roleExpectationLabel,
  type MinutesSource,
  type PlayerMoraleAssessment,
  type PromiseStatus,
  type RoleExpectation,
  type TeamMoraleBoard,
} from './morale.ts';
export { advancePersistedMorale, emptyPersistedMoraleStore, moodAdjustedRatings } from './persisted-morale.ts';
export {
  UNIVERSE_IN_GAME_INJURY_SHARE,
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
  universeReturnPlanFor,
  universeTrainingIntensityOf,
  universeTrainingProfileOf,
  normalizeUniversePlayerHealth,
  sampleUniverseInjury,
  type UniverseDurabilityProfile,
  type UniverseInjuryContext,
  type UniverseInjurySample,
  type UniverseReturnPlan,
} from './health.ts';
export { buildUniverseWireFeed, universeWireEra, projectUniverseStorySparks, type UniverseWireOptions } from './wire.ts';
export { buildUniverseImpact, buildUniverseLeagueImpact, type UniverseImpactSummary, type UniverseLeagueImpactSummary } from './impact.ts';
export { buildUniverseDevelopmentStats, type UniverseDevelopmentImpactSnapshot } from './development-history.ts';
export { buildUniverseSeasonRecordBook } from './records.ts';
export {
  buildUniversePowerBoard,
  type UniversePlayoffOddsRow,
  type FranchiseUniversePowerBoard,
  type UniversePowerRankRow,
} from './power.ts';
export * from './scenarios/index.ts';
export * from './variants/hot-seat/scenarios/index.ts';
export {
  FANTASY_DRAFT_ROSTER_SIZE,
  buildFantasyDraftState,
  fantasyDraftCanFieldStartingFive,
  validateFantasyDraftSelection,
  type BuildFantasyDraftStateInput,
  type FantasyDraftSetupInput,
  type FantasyDraftState,
  type FantasyDraftValidation,
} from './variants/fantasy-draft/build.ts';
export {
  FRANCHISE_CLOCK_YEARS,
  buildFranchiseState,
  listUniverseStartingSeasons,
  startingTeamPreviewOf,
  type BuildFranchiseStateInput,
  type UniverseStartingSeasonSummary,
  type UniverseStartingTeamSummary,
} from './variants/franchise/build.ts';
export { createUniverseState, type CreateUniverseStateInput } from './create-universe-state.ts';
export { isUngradedUniverseRun, universeRunVariantOf } from './run-variant.ts';

export {
  buildCareerArcIndex,
  careerFactsFromArc,
  classifyCareerArc,
  historyDriftCoefficients,
  resolvePlayerDestiny,
  type ArcDestiny,
  type CareerArc,
  type CareerArcSeason,
  type HistoryDriftCoefficients,
  type PlayerDestiny,
  type PlayerDestinyInput,
} from './career-destiny.ts';

export {
  dynamicPotentialAfterSeason,
  leagueTalentThermostat,
  universityMentorshipForRoster,
  type LeagueTalentThermostat,
} from './phases/progression.ts';
export {
  abilitySummaryFor,
  applyOverallEvaluation,
  currentAbilityForPlayer,
  evaluateUniverseOverall,
  impactOverallOf,
  performanceOverallOf,
  performanceReliabilityOf,
  priorQualifyingSeasonsOf,
  reviewUniverseSeasonOveralls,
  UNIVERSE_MIDSEASON_IMPACT_SLOT,
  type OverallEvaluationInput,
  type OverallEvaluationResult,
} from './overall.ts';
