import type {
  HavocBattleInput,
  HavocBattleResult,
  HavocBattleTape,
  HavocGameAudit,
} from '@hoop-rush/data-contracts';
import type { EngineContext } from '../../../sim/kernel.ts';
import { auditHavocBattleGame } from './battle-audit.ts';
import { buildRun, type HavocBattleOptions } from './battle-run.ts';

/**
 * Audited entrypoint: full semantic replay audit on every game. Kept in a
 * separate module from `battle-game.ts` so production solo simulation does
 * not statically pull in `battle-audit-semantic.ts`; multiplayer
 * verification, CLI validation, and tests import this explicitly.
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
