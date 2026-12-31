import type { HavocBattleEvent, HavocBattleInput, HavocBattleResult, HavocBattleTape } from '@hoop-rush/data-contracts';
import { havocBattleInputSchema } from '@hoop-rush/data-contracts';
import type { EngineContext } from '../../../sim/kernel.ts';
import { buildCompactRun, buildRun, type HavocBattleOptions } from './battle-run.ts';
export { HAVOC_SCORING_SOURCE_MUTATION } from './battle-scoring.ts';
export type { HavocBattleOptions } from './battle-run.ts';

export { HavocSimulationExhaustedError } from './battle-error.ts';
export function simulateHavocBattleGame(
  rawInput: HavocBattleInput,
  context: EngineContext,
  options: HavocBattleOptions = {},
): { result: HavocBattleResult; tape: HavocBattleTape } {
  return simulateValidatedHavocBattleGame(havocBattleInputSchema.parse(rawInput), context, options);
}

export function simulateValidatedHavocBattleGame(
  input: HavocBattleInput,
  context: EngineContext,
  options: HavocBattleOptions = {},
): { result: HavocBattleResult; tape: HavocBattleTape } {
  const battle = buildRun(input, context, options);
  return { result: battle.result, tape: battle.tape };
}

export function simulateHavocBattleSummary(
  input: HavocBattleInput,
  context: EngineContext,
  options: HavocBattleOptions = {},
): { result: HavocBattleResult } {
  return { result: buildCompactRun(input, context, options).result };
}

export type { HavocBattleEvent };
