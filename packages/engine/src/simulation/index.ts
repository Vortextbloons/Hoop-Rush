export {
  HAVOC_SCORING_SOURCE_MUTATION,
  simulateBattleGame,
  simulateBattleGame as simulateHavocBattleGame,
  simulateBattleSummary,
  simulateBattleSummary as simulateHavocBattleSummary,
  simulateValidatedBattleGame,
  simulateValidatedBattleGame as simulateValidatedHavocBattleGame,
  type BattleOptions,
  type BattleOptions as HavocBattleOptions,
  type HavocBattleEvent,
} from './battle/game.ts';
export { simulateAuditedBattleGame, simulateAuditedBattleGame as simulateAuditedHavocBattleGame } from './battle/game-audited.ts';
export { auditHavocBattleGame } from './battle/audit.ts';
export {
  battleGameInputDigest,
  battleGameInputDigest as havocBattleGameInputDigest,
  battleGameTapeDigest,
  battleGameTapeDigest as havocBattleGameTapeDigest,
  battleResultDigest,
  battleResultDigest as havocBattleGameResultDigest,
} from './battle/digests.ts';
export {
  battleToSoloResultValidated,
  battleToSoloTapeValidated,
  soloToBattleInput,
  soloToBattleInputValidated,
  soloToBattleResult,
  soloToBattleTape,
} from './battle/adapters.ts';
export { battleKernel, type BattleKernel } from './battle/wasm.ts';
export { havocBattleCapabilityTargets } from './battle/targets.ts';
export { HavocSimulationExhaustedError } from './battle/error.ts';
