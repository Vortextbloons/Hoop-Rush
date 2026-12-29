export { canPlay } from './domain/positions.ts';
export { slotRequirement, validateLineup } from './domain/lineup.ts';
export {
  planLineupReposition,
  type LineupRepositionMove,
  type LineupRepositionPlan,
} from './domain/lineup-reposition.ts';
import { slotRequirement as canonicalSlotRequirement } from './domain/lineup.ts';
export { classifyArchetype } from './domain/archetypes.ts';
export { createEngineContext, type EngineContext } from './sim/kernel.ts';
export { fnv1a32, hex32, createRng, shuffle } from './sim/rng.ts';
export { createGameBatchSimulator, simulateGame } from './sim/game.ts';
export { checkGameResult, gameResultDigest } from './sim/invariants.ts';
export { evaluateLineupStrength } from './challenge/lineup-eval.ts';
export {
  evaluateContextualPlayerValue,
  evaluateLineupMatchup,
} from './challenge/contextual-value.ts';
export {
  scoreDraftPool,
  DRAFT_FIT_REFINE_DEFAULT,
  DRAFT_FIT_REFINE_MAX,
  type DraftFitNeed,
  type DraftFitReport,
  type DraftFitScore,
  type DraftFitTier,
} from './challenge/draft-fit-projection.ts';
export { explainSeason } from './challenge/explain.ts';
export { selectMemorableGames } from './challenge/memorable.ts';
export { leagueMvp } from './challenge/mvp.ts';
export { createLeagueSimulation } from './challenge/league.ts';
export { perGamePlayer } from './challenge/aggregates.ts';
export {
  acceptGameResult,
  createChallenge,
  createGameInput,
  simulateChallenge,
  validateBracketContent,
  type ChallengeCreation,
} from './challenge/commands.ts';
export { deriveAttemptSeed } from './challenge/seeds.ts';
export { challengeRunProgressDigest } from './challenge/digests.ts';
export { generateSchedule, scheduleInvariants } from './bracket/schedule.ts';
export {
  bestLegalFiveWithin,
  generateBracket,
  type BracketCandidatePlayer,
  type FranchiseCandidates,
} from './bracket/generator.ts';
export { toSimulationPlayer } from './modes/sandbox/adapters.ts';
export { simulateChallengeAttempts } from './modes/sandbox/selection.ts';
import {
  classicRollSeed,
  sortClassicCatalog,
  classicRollCandidates,
  classicRerollAvailable,
  rollClassicPair,
  createClassicDraft,
  rerollClassicFranchise,
  rerollClassicEra,
  draftClassicPlayer,
  repositionClassicPlayer,
  createClassicChallenge,
} from './modes/classic/draft.ts';
export const classic = Object.freeze({
  classicRollSeed,
  sortClassicCatalog,
  slotRequirement: canonicalSlotRequirement,
  classicRollCandidates,
  classicRerollAvailable,
  rollClassicPair,
  createClassicDraft,
  rerollClassicFranchise,
  rerollClassicEra,
  draftClassicPlayer,
  repositionClassicPlayer,
  createClassicChallenge,
});
export { projectBaseFive } from './projection/index.ts';
export { fixedFiveSandboxFirstPicker } from './modes/fixed-five/seeds.ts';
export { type FixedFiveCandidate } from './modes/fixed-five/sandbox-builder.ts';
export {
  findWeakestOpponent,
  h2hGameNumbersFor,
  shared82H2HGameInput,
  simulateRecordedShared82H2HGame,
  shared82GameEvents,
  type Shared82GameEvent,
  type Shared82SimulationInput,
} from './modes/fixed-five/shared82.ts';
export {
  duelGameEvents,
  duelGameSimulationInput,
  simulateRecordedDuelGame,
} from './modes/fixed-five/duel-sim.ts';
export {
  fixedFiveDuelGameInputDigest,
  fixedFiveDuelGameResultDigest,
  fixedFiveDuelGameTapeDigest,
} from './modes/fixed-five/digest.ts';
export {
  verifyFixedFiveCompetition,
  type FixedFiveVerificationInput,
} from './modes/fixed-five/verification.ts';
export {
  replayFixedFiveLog,
  replayFixedFiveLogTail,
  isFixedFiveDraftTurn,
  picksCommittedOf,
  lockedOf,
  roomLogFacts,
  mergeFixedFiveCommands,
  restoreFixedFiveCommandSyncState,
  deriveEffectivePhase,
  computeDueAutopick,
  summarizeWorkerEntries,
  assembleCompetitionRun,
  computeCompetitionDigest,
  buildFixedFiveVerificationInput,
  type FixedFivePickRef,
  type DraftReplay,
  type RoomLogFacts,
} from './modes/fixed-five/log.ts';
export { ENGINE_VERSION } from './sim/constants.ts';
export { draftDuelGameSeed } from './modes/draft-duel/seeds.ts';
export { buildDraftDuelCatalog, type DraftDuelCatalog } from './modes/draft-duel/catalog.ts';
export {
  createDraftDuelDraft,
  draftDuelCurrentPicker,
  isDraftDuelComplete,
  draftDuelRoster,
  draftDuelLegalPicks,
  applyDraftDuelPick,
  draftDuelTimeoutPick,
} from './modes/draft-duel/draft.ts';
export { draftDuelFairBandTokens } from './modes/draft-duel/offers.ts';
export {
  draftDuelRepositionPlan,
  draftDuelRepositionSlots,
} from './modes/draft-duel/feasibility.ts';
export {
  draftDuelHomeForGame,
  draftDuelSimulationTeam,
  draftDuelSeriesMvp,
  draftDuelStandouts,
  type DraftDuelPlayedGame,
  type DraftDuelSeriesRosters,
} from './modes/draft-duel/series.ts';
export { replayDraftDuelLog } from './modes/draft-duel/log.ts';
export { simulateRecordedGame } from './sim/tape.ts';
export {
  draftDuelSimulationInputDigest,
  draftDuelGameResultDigest,
  draftDuelGameTapeDigest,
} from './modes/draft-duel/digests.ts';
export * from './modes/havoc/index.ts';
export * from './modes/cap-rush/index.ts';
export * from './modes/rewrite/index.ts';
export {
  fullCourtDraftIndexOf,
  fullCourtEligibleCandidates,
  fullCourtSalaryDollarsOf,
  type FullCourtCatalogIndex,
} from './modes/full-court/draft-catalog.ts';
export {
  applyFullCourtCommand,
  createFullCourtDraftState,
  fullCourtPurchasePhaseRejection,
  fullCourtSwapPhaseRejection,
  type FullCourtPurchasePhase,
} from './modes/full-court/draft-commands.ts';
export {
  fullCourtInsuranceAvailable,
  fullCourtInsuranceAvailablePlayoffs,
  type FullCourtPerkEffects,
} from './modes/full-court/perks.ts';
export {
  fullCourtAbsenceTolerance,
  fullCourtAssessPick,
  fullCourtDepthForecast,
  fullCourtPayrollDollars,
  fullCourtPayrollStatus,
  fullCourtPerkSpendDollars,
  fullCourtWarChestDollars,
} from './modes/full-court/draft-economy.ts';
export { fullCourtStateDigest } from './modes/full-court/state-digest.ts';
export {
  assertFullCourtCoachingRoster,
  defaultFullCourtCoachingRotation,
  fullCourtCoachingRuleIdsUnique,
  fullCourtFoulTroubleReplacementValid,
  fullCourtIsRosterFive,
  fullCourtNamedUnitPlannedMinutes,
  fullCourtPlayerIdsOnRoster,
  fullCourtScoringOptionsConflict,
} from './modes/full-court/coaching.ts';
export { validateFullCourtDefensiveMatchups } from './modes/full-court/matchups.ts';
export {
  projectFullCourtRotation,
  unitNameForPlayerIds,
  type FullCourtRotationPlanInput,
  type FullCourtRotationProjection,
} from './modes/full-court/rotation.ts';
export {
  buildFullCourtBlueprintHierarchy,
  resolveFullCourtBlueprintHierarchy,
  type FullCourtBlueprintBindingPreview,
  type FullCourtBlueprintRoleBindingStatus,
  type FullCourtBlueprintRotationRef,
} from './modes/full-court/blueprint.ts';
export {
  simulateRecordedFullCourtGame,
  type FullCourtGameInput,
  type FullCourtGameResult,
  type FullCourtTapeEvent,
} from './modes/full-court/game.ts';
export {
  buildFullCourtRegularSeason,
  fullCourtRegularSeasonGameInput,
  type FullCourtRegularSeason,
} from './modes/full-court/regular-season.ts';
export {
  fullCourtTrainingCampSeed,
  simulateFullCourtTrainingCamp,
  type FullCourtTrainingCampOptions,
} from './modes/full-court/preparation.ts';
export {
  fullCourtAvailabilityForGame,
  type FullCourtGameHealthOutcome,
} from './modes/full-court/health.ts';
export {
  createFullCourtSeasonCheckpoint,
  lockFullCourtRegularSeason,
  assembleFullCourtSlot,
  simulateFullCourtAiGames,
  simulateFullCourtSeasonSlot,
  simulateFullCourtUserSlot,
  type FullCourtAiGameChunk,
  type FullCourtUserSlotOutcome,
  type FullCourtSeasonLock,
  type FullCourtSeasonSlotOptions,
  type FullCourtSeasonSlotOutcome,
} from './modes/full-court/season-slot.ts';
export { type FullCourtInjuryEvent } from './modes/full-court/injuries.ts';
export { fullCourtPressureEnergyScale } from './modes/full-court/tactics.ts';
export {
  fullCourtLineupFitReport,
  fullCourtScoutPlayer,
  type FullCourtLineupFinding,
} from './modes/full-court/scouting.ts';
export {
  fullCourtLeagueWeaknesses,
  type FullCourtOpponentWeaknessCode,
} from './modes/full-court/opponent-film.ts';
export { buildFullCourtGameLineups, buildFullCourtGameReport } from './modes/full-court/report.ts';
export {
  buildFullCourtAwards,
  buildFullCourtPlayerSeasonStats,
  type FullCourtAwardCandidate,
  type FullCourtAwardResult,
  type FullCourtAwardsBoard,
  type FullCourtPlayerSeasonRow,
} from './modes/full-court/awards.ts';
export {
  buildFullCourtNotableMoments,
  fullCourtGameMomentsFromResult,
  type FullCourtNotableMoment,
  type FullCourtNotableMomentsSummary,
} from './modes/full-court/moments.ts';
export { evaluateFullCourtAchievements } from './modes/full-court/achievements.ts';
export {
  buildFullCourtSeasonStats,
  buildFullCourtSeasonSummary,
  fullCourtCompletedGameScoreFacts,
} from './modes/full-court/report-season.ts';
export { fullCourtTeamPlayerStats } from './modes/full-court/score.ts';
export {
  FULL_COURT_IMPACT_MIN_POSSESSIONS,
  buildFullCourtImpact,
  type FullCourtImpactComponent,
  type FullCourtImpactModelKey,
  type FullCourtImpactRow,
} from './modes/full-court/impact.ts';
export {
  fullCourtPlayoffSeeds,
  fullCourtStandings,
  type FullCourtStandings,
  type FullCourtStandingsRow,
} from './modes/full-court/standings.ts';
export {
  lockFullCourtPlayoffs,
  createFullCourtPlayoffCheckpoint,
  fullCourtPlayoffView,
  fullCourtUserNextPlayoffMatchup,
  simulateFullCourtPlayoffGame,
  fullCourtIndependentPlayoffFixtures,
  prepareFullCourtPlayoffAiGame,
  type FullCourtPlayoffGameOutcome,
  type FullCourtPlayoffLock,
  type FullCourtPlayoffOpponentPreview,
  type FullCourtPlayoffSeries,
} from './modes/full-court/playoffs.ts';
export { fullCourtPlayoffAdaptationForTeam } from './modes/full-court/playoff-adaptation.ts';
export * from './profile.ts';
export { evaluateRunAchievements } from './achievements/classic.ts';
export {
  capRushAchievementFactsFromReport,
  capRushProfileAwards,
  evaluateCapRushAchievements,
} from './achievements/cap-rush.ts';
export { evaluateHavocAchievements, havocAchievementFactsFromRun } from './achievements/havoc.ts';
export {
  evaluateIndividualGameAchievements,
  evaluateIndividualSeasonAchievements,
  individualGameLineFromBoxScore,
  type IndividualAchievement,
  type IndividualGamePlayerLine,
} from './achievements/individual.ts';
export {
  evaluateCapRushMultiplayerAchievements,
  evaluateSeriesAchievements,
  evaluateSharedSeasonAchievements,
  type CapRushMultiplayerAchievementFacts,
  type SeriesAchievementFacts,
} from './achievements/multiplayer.ts';
