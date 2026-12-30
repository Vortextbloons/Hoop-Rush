import { BKN_2013_SCENARIO } from './bkn-2013.ts';
import { OKC_2012_SCENARIO } from './okc-2012.ts';
import { PHI_2013_SCENARIO } from './phi-2013.ts';
import { SAS_2023_SCENARIO } from './sas-2023.ts';
import type { HotSeatScenarioDefinition, HotSeatScenarioId } from './types.ts';

export const HOT_SEAT_SCENARIOS: readonly HotSeatScenarioDefinition[] = [
  OKC_2012_SCENARIO,
  PHI_2013_SCENARIO,
  BKN_2013_SCENARIO,
  SAS_2023_SCENARIO,
];

export function hotSeatScenarioDefinition(
  scenarioId: HotSeatScenarioId,
): HotSeatScenarioDefinition {
  const definition = HOT_SEAT_SCENARIOS.find((scenario) => scenario.id === scenarioId);
  if (definition === undefined) {
    throw new Error(`hot seat scenario: unknown scenario ${scenarioId}`);
  }
  return definition;
}
