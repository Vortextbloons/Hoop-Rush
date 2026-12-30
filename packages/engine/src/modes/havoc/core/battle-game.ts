import type {
  HavocBattleEvent,
  HavocBattleInput,
  HavocBattleResult,
  HavocBattleTape,
} from '@hoop-rush/data-contracts';
import { havocBattleInputSchema } from '@hoop-rush/data-contracts';
import type { EngineContext } from '../../../sim/kernel.ts';
import type { Rng } from '../../../sim/rng.ts';
import { buildCompactRun, buildRun, type HavocBattleOptions } from './battle-run.ts';
export { HAVOC_SCORING_SOURCE_MUTATION, havocFieldGoalValue } from './battle-scoring.ts';
export type {
  HavocFieldGoalContribution,
  HavocFieldGoalValue,
  HavocFieldGoalValueInput,
} from './battle-scoring.ts';
export type { HavocBattleOptions } from './battle-run.ts';

export { HavocSimulationExhaustedError } from './battle-error.ts';

/**
 * Unaudited production entrypoints. These never import the semantic replay
 * audit (`battle-audit-semantic.ts`); the audited variants live in
 * `battle-game-audited.ts` and are re-exported alongside these via
 * `game.ts`, so the public `@hoop-rush/engine` surface is unchanged while
 * solo workers can tree-shake the audit code away.
 */

export interface HavocCoverageAssignment {
  assignment: Array<{ shooterInstanceId: string; defenderInstanceId: string }>;
  uncoveredInstanceIds: string[];
  helpInstanceIds: string[];
}

export function havocCoverageAssignment(
  offenseInstanceIds: readonly string[],
  defenseInstanceIds: readonly string[],
  matchWeight: (defenderInstanceId: string, shooterInstanceId: string) => number,
  rng: Rng,
): HavocCoverageAssignment {
  const assignment: HavocCoverageAssignment['assignment'] = [];
  const covered = new Set<string>();
  const used = new Set<string>();
  for (const defenderId of defenseInstanceIds) {
    const candidates = offenseInstanceIds.filter((instanceId) => !covered.has(instanceId));
    if (candidates.length === 0) break;
    const weights = candidates.map((candidate) =>
      Math.max(0.0001, matchWeight(defenderId, candidate)),
    );
    const chosen = rng.weightedPick(candidates, weights);
    assignment.push({ shooterInstanceId: chosen, defenderInstanceId: defenderId });
    covered.add(chosen);
    used.add(defenderId);
  }
  return {
    assignment,
    uncoveredInstanceIds: offenseInstanceIds.filter((instanceId) => !covered.has(instanceId)),
    helpInstanceIds: defenseInstanceIds.filter((instanceId) => !used.has(instanceId)),
  };
}

/**
 * Boundary entrypoint: external callers may pass unvalidated input, so this
 * keeps the `havocBattleInputSchema.parse` and then runs the validated path.
 */
export function simulateHavocBattleGame(
  rawInput: HavocBattleInput,
  context: EngineContext,
  options: HavocBattleOptions = {},
): { result: HavocBattleResult; tape: HavocBattleTape } {
  return simulateValidatedHavocBattleGame(havocBattleInputSchema.parse(rawInput), context, options);
}

/**
 * Validated-input fast path: no input re-parse, no result/tape Zod parse
 * (both are engine-constructed), and no semantic audit replay. Seeded
 * results, digests, and accounting are identical to the audited variant.
 */
export function simulateValidatedHavocBattleGame(
  input: HavocBattleInput,
  context: EngineContext,
  options: HavocBattleOptions = {},
): { result: HavocBattleResult; tape: HavocBattleTape } {
  const battle = buildRun(input, context, options);
  return { result: battle.result, tape: battle.tape };
}

/**
 * Production bulk path: same seeded result as `simulateAuditedHavocBattleSummary`
 * without the semantic audit replay. The audited variant stays available for
 * tests and parity tooling.
 */
export function simulateHavocBattleSummary(
  input: HavocBattleInput,
  context: EngineContext,
  options: HavocBattleOptions = {},
): { result: HavocBattleResult } {
  return { result: buildCompactRun(input, context, options).result };
}

export type { HavocBattleEvent };
