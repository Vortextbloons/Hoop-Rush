export { canPlay } from './domain/positions.ts';
export { seriesWinnerOf, seriesWinsOf } from './league/playoffs.ts';
export { PLAYOFF_EFFECT_STRENGTH } from './modes/shared/playoff-performance.ts';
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
export { simulateRecordedGame } from './sim/tape.ts';
export * from './progression/index.ts';
export * from './wire/index.ts';
export * from './modes/havoc/index.ts';
export * from './modes/cap-rush/index.ts';
export * from './modes/rewrite/index.ts';
export {
  projectFullCourtRotation,
  unitNameForPlayerIds,
  type FullCourtRotationPlanInput,
  type FullCourtRotationProjection,
} from './league-game/rotation.ts';
export {
  simulateRecordedFullCourtGame,
  type FullCourtGameInput,
  type FullCourtGameResult,
  type FullCourtTapeEvent,
} from './league-game/game.ts';
export { type FullCourtInjuryEvent } from './league-game/injuries.ts';
export { fullCourtPressureEnergyScale } from './league-game/tactics.ts';
export {
  buildFullCourtGameLineups,
  buildFullCourtGameLineupsFromFacts,
  buildFullCourtGameReport,
  fullCourtUserGameView,
} from './league-game/report.ts';
export * from './impact/index.ts';
export * from './profile.ts';
export * from './draft-lab/index.ts';
export * from './prospect-gen/index.ts';
export * from './trade/index.ts';
export * from './offseason/index.ts';
export * from './modes/hot-seat/index.ts';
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
