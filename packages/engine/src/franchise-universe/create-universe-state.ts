import { universeStateSchema, universeSetupSchema, type UniverseState, type UniverseSetup, type Seed } from '@hoop-rush/data-contracts';
import { buildFantasyDraftState } from './variants/fantasy-draft/build.ts';
import { buildFranchiseState } from './variants/franchise/build.ts';
import { createHotSeatScenarioState } from './variants/hot-seat/scenarios/initialize.ts';
import type { UniverseHistoricalCatalog } from './variants/hot-seat/scenarios/types.ts';
import { resolveUniverseSettingsForSetup } from './universe-settings.ts';

export interface CreateUniverseStateInput {
  readonly setup: UniverseSetup;
  readonly catalog: UniverseHistoricalCatalog;
  readonly runId: string;
  readonly runSeed: Seed;
  readonly nowIso: string;
}

/**
 * Single MyNBA run-creation entry: validates the setup and delegates to the
 * variant builder, tagging the shared Hot Seat state with its explicit
 * top-level `variant`.
 */
export function createUniverseState(input: CreateUniverseStateInput): UniverseState {
  const setup = universeSetupSchema.parse(input.setup);
  switch (setup.kind) {
    case 'hot-seat': {
      const state = createHotSeatScenarioState({
        scenarioId: setup.scenarioId,
        runId: input.runId,
        catalog: input.catalog,
        runSeed: input.runSeed,
        nowIso: input.nowIso,
        settings: resolveUniverseSettingsForSetup(setup),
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
}
