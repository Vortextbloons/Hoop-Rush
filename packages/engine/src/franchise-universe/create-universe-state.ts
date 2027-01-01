import {
  universeStateSchema,
  universeSetupSchema,
  UNIVERSE_HISTORY_DRIFT_BY_DESTINY,
  type HotSeatScenarioId,
  type UniverseState,
  type UniverseSetup,
  type Seed,
} from '@hoop-rush/data-contracts';
import { buildFantasyDraftState } from './variants/fantasy-draft/build.ts';
import { buildFranchiseState } from './variants/franchise/build.ts';
import { stampHistoricalCareerBaselines } from './scenarios/historical-baseline.ts';
import { createHotSeatScenarioState } from './variants/hot-seat/scenarios/initialize.ts';
import type { UniverseHistoricalCatalog } from './scenarios/types.ts';
import { resolveUniverseSettingsForSetup } from './universe-settings.ts';
import { createRebuildRushScenarioState } from './variants/rebuild-rush/initialize.ts';
import { rebuildRushScenarioDefinitionOrNull } from './variants/rebuild-rush/catalog.ts';

interface CreateUniverseStateInput {
  readonly setup: UniverseSetup;
  readonly catalog: UniverseHistoricalCatalog;
  readonly runId: string;
  readonly runSeed: Seed;
  readonly nowIso: string;
}

function assertRebuildRushLockedSetup(
  setup: Extract<UniverseSetup, { kind: 'hot-seat' }>,
  locked: import('@hoop-rush/data-contracts').UniverseSettings,
): void {
  if (setup.settings !== undefined) {
    const mismatched = Object.keys(locked).filter((key) => {
      const k = key as keyof typeof locked;
      return setup.settings !== undefined && setup.settings[k] !== locked[k];
    });
    if (mismatched.length > 0) {
      throw new Error(`Rebuild Rush: gameplay modifiers are locked to this challenge (${mismatched.join(', ')} cannot be changed).`);
    }
  }
  if (setup.destiny !== undefined && UNIVERSE_HISTORY_DRIFT_BY_DESTINY[setup.destiny] !== locked.historyDrift) {
    throw new Error('Rebuild Rush: gameplay modifiers are locked to this challenge (history drift cannot be changed).');
  }
  if (setup.injuryFrequency !== undefined && setup.injuryFrequency !== locked.injuryFrequency) {
    throw new Error('Rebuild Rush: gameplay modifiers are locked to this challenge (injury frequency cannot be changed).');
  }
}

/**
 * Single MyNBA run-creation entry: validates the setup and delegates to the
 * variant builder. Rebuild Rush scenario ids build the new open-ended
 * challenge; legacy Hot Seat ids keep the original retired challenge builder
 * for save/replay compatibility.
 */
export function createUniverseState(input: CreateUniverseStateInput): UniverseState {
  const setup = universeSetupSchema.parse(input.setup);
  const created = ((): UniverseState => {
    switch (setup.kind) {
      case 'hot-seat': {
        const rebuildDefinition = rebuildRushScenarioDefinitionOrNull(setup.scenarioId);
        if (rebuildDefinition !== null) {
          assertRebuildRushLockedSetup(setup, rebuildDefinition.lockedSettings);
          const state = createRebuildRushScenarioState({
            scenarioId: rebuildDefinition.id,
            definition: rebuildDefinition,
            runId: input.runId,
            catalog: input.catalog,
            runSeed: input.runSeed,
            nowIso: input.nowIso,
            ...(setup.automation === undefined ? {} : { automation: setup.automation }),
          });
          return universeStateSchema.parse({ ...state, variant: 'hot-seat' });
        }
        const state = createHotSeatScenarioState({
          scenarioId: setup.scenarioId as HotSeatScenarioId,
          runId: input.runId,
          catalog: input.catalog,
          runSeed: input.runSeed,
          nowIso: input.nowIso,
          settings: resolveUniverseSettingsForSetup(setup),
          ...(setup.destiny === undefined ? {} : { destiny: setup.destiny }),
          ...(setup.injuryFrequency === undefined ? {} : { injuryFrequency: setup.injuryFrequency }),
          ...(setup.automation === undefined ? {} : { automation: setup.automation }),
        });
        return universeStateSchema.parse({ ...state, variant: 'hot-seat' });
      }
      case 'franchise': {
        return buildFranchiseState({ setup, catalog: input.catalog, runId: input.runId, runSeed: input.runSeed, nowIso: input.nowIso });
      }
      case 'fantasy-draft': {
        return buildFantasyDraftState({ setup, catalog: input.catalog, runId: input.runId, runSeed: input.runSeed, nowIso: input.nowIso });
      }
    }
  })();
  // Seed exact catalog baselines (pre-start seasons only) so historical
  // stars arrive with their real recorded scoring/rebounding/assist totals.
  stampHistoricalCareerBaselines(created, input.catalog);
  return universeStateSchema.parse(created);
}
