import {
  REBUILD_RUSH_SCENARIO_IDS,
  rebuildRushScenarioDefinitionSchema,
  type RebuildRushScenarioDefinition,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { START_WITH_NOTHING_SCENARIO } from './content/start-with-nothing.ts';
import { GENERATIONAL_DEBT_SCENARIO } from './content/generational-debt.ts';
import { FIVE_FOOT_FRANCHISE_SCENARIO } from './content/five-foot-franchise.ts';
import { DADDYS_MONEY_SCENARIO } from './content/daddys-money.ts';
import { THE_LEBRON_PARADOX_SCENARIO } from './content/the-lebron-paradox.ts';
import { PUBLIC_ENEMY_NUMBER_ONE_SCENARIO } from './content/public-enemy-number-one.ts';
import { THE_PAWN_SHOP_SCENARIO } from './content/the-pawn-shop.ts';
import { THE_BASKETBALL_ACADEMY_SCENARIO } from './content/the-basketball-academy.ts';

const RAW_DEFINITIONS = [
  START_WITH_NOTHING_SCENARIO,
  GENERATIONAL_DEBT_SCENARIO,
  FIVE_FOOT_FRANCHISE_SCENARIO,
  DADDYS_MONEY_SCENARIO,
  THE_LEBRON_PARADOX_SCENARIO,
  PUBLIC_ENEMY_NUMBER_ONE_SCENARIO,
  THE_PAWN_SHOP_SCENARIO,
  THE_BASKETBALL_ACADEMY_SCENARIO,
] as const;

/**
 * The single runtime-validated Rebuild Rush content catalog. Adding a
 * scenario means adding one validated definition object to this list and
 * its id to the data-contracts enum.
 */
export const REBUILD_RUSH_SCENARIOS: readonly RebuildRushScenarioDefinition[] = RAW_DEFINITIONS.map((definition) =>
  rebuildRushScenarioDefinitionSchema.parse(definition),
);

/**
 * Versioned definitions archived for active attempts. When changing an
 * existing scenario in a way that affects players, objectives, bonuses or
 * grading, bump `contentVersion`, move the previous definition into
 * `content/archive/<id>-vN.ts`, and append it to this list. Existing saves
 * then continue to resolve the exact definition they were created with.
 */
export const REBUILD_RUSH_ARCHIVED_DEFINITIONS: readonly RebuildRushScenarioDefinition[] = ([] as unknown[]).map((definition) =>
  rebuildRushScenarioDefinitionSchema.parse(definition),
);

const BY_ID = new Map(REBUILD_RUSH_SCENARIOS.map((definition) => [definition.id, definition] as const));

/** Pure attempt-definition resolver shared by runtime paths and tests. */
export function resolveRebuildRushAttemptDefinition(input: {
  readonly scenarioId: string;
  readonly contentVersion: number;
  readonly currentDefinitions?: readonly RebuildRushScenarioDefinition[];
  readonly archivedDefinitions?: readonly RebuildRushScenarioDefinition[];
}): RebuildRushScenarioDefinition | null {
  const definitions = [...(input.archivedDefinitions ?? []), ...(input.currentDefinitions ?? [])];
  return definitions.find((definition) => definition.id === input.scenarioId && definition.contentVersion === input.contentVersion) ?? null;
}

export function rebuildRushDefinitionForAttempt(scenarioId: string, contentVersion: number): RebuildRushScenarioDefinition | null {
  return resolveRebuildRushAttemptDefinition({
    scenarioId,
    contentVersion,
    currentDefinitions: REBUILD_RUSH_SCENARIOS,
    archivedDefinitions: REBUILD_RUSH_ARCHIVED_DEFINITIONS,
  });
}

/** Exact versioned definition for an active attempt; never silently falls back to latest content. */
export function rebuildRushDefinitionForState(
  state: Pick<UniverseState, 'challenge'> | null | undefined,
): RebuildRushScenarioDefinition | null {
  const challenge = state?.challenge;
  if (challenge === undefined) return null;
  return rebuildRushDefinitionForAttempt(challenge.scenarioId, challenge.contentVersion);
}

if (REBUILD_RUSH_SCENARIOS.length !== REBUILD_RUSH_SCENARIO_IDS.length) {
  throw new Error('Rebuild Rush catalog is missing a launch scenario');
}

export function isRebuildRushScenarioId(value: unknown): value is RebuildRushScenarioDefinition['id'] {
  return typeof value === 'string' && BY_ID.has(value as RebuildRushScenarioDefinition['id']);
}

export function rebuildRushScenarioDefinition(scenarioId: string): RebuildRushScenarioDefinition {
  const definition = BY_ID.get(scenarioId as RebuildRushScenarioDefinition['id']);
  if (definition === undefined) throw new Error(`Rebuild Rush: unknown scenario ${scenarioId}`);
  return definition;
}

export function rebuildRushScenarioDefinitionOrNull(scenarioId: string | null | undefined): RebuildRushScenarioDefinition | null {
  if (scenarioId == null) return null;
  return BY_ID.get(scenarioId as RebuildRushScenarioDefinition['id']) ?? null;
}
