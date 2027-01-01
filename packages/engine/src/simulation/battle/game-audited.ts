import type { HavocBattleInput, HavocBattleResult, HavocBattleTape, HavocGameAudit } from '@hoop-rush/data-contracts';
import type { EngineContext } from '../../sim/kernel.ts';
import { auditHavocBattleGame } from './audit.ts';
import { buildRun, type BattleOptions } from './run.ts';

export function simulateAuditedBattleGame(
  input: HavocBattleInput,
  context: EngineContext,
  options: BattleOptions = {},
): { result: HavocBattleResult; tape: HavocBattleTape; audit: HavocGameAudit } {
  const battle = buildRun(input, context, options);
  const audit = auditHavocBattleGame(input, battle.result, battle.tape, battle.auditFacts);
  return { result: battle.result, tape: battle.tape, audit };
}
