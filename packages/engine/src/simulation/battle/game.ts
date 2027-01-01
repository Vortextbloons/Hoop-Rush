import type { HavocBattleEvent, HavocBattleInput, HavocBattleResult, HavocBattleTape } from '@hoop-rush/data-contracts';
import { havocBattleInputSchema } from '@hoop-rush/data-contracts';
import type { EngineContext } from '../../sim/kernel.ts';
import { buildCompactRun, buildRun, type BattleOptions } from './run.ts';
export { HAVOC_SCORING_SOURCE_MUTATION } from './scoring.ts';
export type { BattleOptions } from './run.ts';

export { HavocSimulationExhaustedError } from './error.ts';
export function simulateBattleGame(
  rawInput: HavocBattleInput,
  context: EngineContext,
  options: BattleOptions = {},
): { result: HavocBattleResult; tape: HavocBattleTape } {
  return simulateValidatedBattleGame(havocBattleInputSchema.parse(rawInput), context, options);
}

export function simulateValidatedBattleGame(
  input: HavocBattleInput,
  context: EngineContext,
  options: BattleOptions = {},
): { result: HavocBattleResult; tape: HavocBattleTape } {
  const battle = buildRun(input, context, options);
  return { result: battle.result, tape: battle.tape };
}

export function simulateBattleSummary(
  input: HavocBattleInput,
  context: EngineContext,
  options: BattleOptions = {},
): { result: HavocBattleResult } {
  return { result: buildCompactRun(input, context, options).result };
}

export type { HavocBattleEvent };
