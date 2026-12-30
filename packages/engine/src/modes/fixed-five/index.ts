export { fixedFiveSandboxFirstPicker } from '../../modes/fixed-five/seeds.ts';
export { type FixedFiveCandidate } from '../../modes/fixed-five/sandbox-builder.ts';
export {
  findWeakestOpponent,
  h2hGameNumbersFor,
  shared82H2HGameInput,
  simulateRecordedShared82H2HGame,
  shared82GameEvents,
  type Shared82GameEvent,
  type Shared82SimulationInput,
} from '../../modes/fixed-five/shared82.ts';
export {
  duelGameEvents,
  duelGameSimulationInput,
  simulateRecordedDuelGame,
} from '../../modes/fixed-five/duel-sim.ts';
export {
  fixedFiveDuelGameInputDigest,
  fixedFiveDuelGameResultDigest,
  fixedFiveDuelGameTapeDigest,
} from '../../modes/fixed-five/digest.ts';
export {
  verifyFixedFiveCompetition,
  type FixedFiveVerificationInput,
} from '../../modes/fixed-five/verification.ts';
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
} from '../../modes/fixed-five/log.ts';
