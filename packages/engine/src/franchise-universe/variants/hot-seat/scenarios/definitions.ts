import { BKN_2013_SCENARIO } from './bkn-2013.ts';
import { DET_2023_SCENARIO } from './det-2023.ts';
import { OKC_2012_SCENARIO } from './okc-2012.ts';
import { SAS_2023_SCENARIO } from './sas-2023.ts';
import type { HotSeatScenarioDefinition, HotSeatScenarioId } from '../../../scenarios/types.ts';

/**
 * Startable scenarios. `phi-2013` (The Process) is retired: its
 * draft-rebuild fantasy is superseded by `det-2023`, which starts from an
 * even emptier cupboard with no historical core to protect. The Philly
 * definition itself stays exported for legacy-save presentation.
 */
export const HOT_SEAT_SCENARIOS: readonly HotSeatScenarioDefinition[] = [
  OKC_2012_SCENARIO,
  BKN_2013_SCENARIO,
  SAS_2023_SCENARIO,
  DET_2023_SCENARIO,
];

export function hotSeatScenarioDefinition(scenarioId: HotSeatScenarioId): HotSeatScenarioDefinition {
  const definition = HOT_SEAT_SCENARIOS.find((scenario) => scenario.id === scenarioId);
  if (definition === undefined) {
    throw new Error(`hot seat scenario: unknown scenario ${scenarioId}`);
  }
  return definition;
}
