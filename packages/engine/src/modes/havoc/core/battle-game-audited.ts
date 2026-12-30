import type {
  HavocBattleInput,
  HavocBattleResult,
  HavocBattleTape,
  HavocGameAudit,
} from '@hoop-rush/data-contracts';
import type { EngineContext } from '../../../sim/kernel.ts';
import { auditHavocBattleGame, auditHavocBattleLedger } from './battle-audit.ts';
import { buildCompactRun, buildRun, type HavocBattleOptions } from './battle-run.ts';

/**
 * Audited entrypoints: full semantic replay audit on every game. Kept in a
 * separate module from `battle-game.ts` so production solo simulation does
 * not statically pull in `battle-audit-semantic.ts`; multiplayer
 * verification, CLI validation, and tests import these explicitly. The
 * public `@hoop-rush/engine` surface re-exports them via `game.ts`.
 */

export function simulateAuditedHavocBattleGame(
  input: HavocBattleInput,
  context: EngineContext,
  options: HavocBattleOptions = {},
): { result: HavocBattleResult; tape: HavocBattleTape; audit: HavocGameAudit } {
  const battle = buildRun(input, context, options);
  const audit = auditHavocBattleGame(input, battle.result, battle.tape, battle.auditFacts);
  return { result: battle.result, tape: battle.tape, audit };
}

/**
 * Audited battle without a playback tape. The simulation keeps the kernel's
 * compact event/scoring ledger and the audit checks it in place, so no typed
 * event objects or tape schema work are performed. Results, rollups,
 * highlights, digests, overtime, apron facts, and every accounting check are
 * identical to {@link simulateAuditedHavocBattleGame}.
 */
export function simulateAuditedHavocBattleSummary(
  input: HavocBattleInput,
  context: EngineContext,
  options: HavocBattleOptions = {},
): { result: HavocBattleResult; audit: HavocGameAudit } {
  const battle = buildCompactRun(input, context, options);
  return {
    result: battle.result,
    audit: auditHavocBattleLedger(input, battle.result, battle.ledger, battle.auditFacts),
  };
}
