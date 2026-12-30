import {
  hotSeatStateSchema,
  myNbaSetupSchema,
  type HotSeatState,
  type MyNbaSetup,
  type RewriteCatalog,
  type Seed,
} from '@hoop-rush/data-contracts';
import { buildFantasyDraftState } from './fantasy-draft.ts';
import { buildFranchiseState } from './franchise.ts';
import { buildHistoricalState } from './historical.ts';
import { createHotSeatScenarioState } from './scenarios/initialize.ts';
import type { HotSeatHistoricalCatalog } from './scenarios/types.ts';

export interface CreateMyNbaStateInput {
  readonly setup: MyNbaSetup;
  readonly catalog: HotSeatHistoricalCatalog;
  /** Required by the historical variant's Rewrite-backed challenge starts. */
  readonly rewriteCatalog?: RewriteCatalog;
  readonly runId: string;
  readonly runSeed: Seed;
  readonly nowIso: string;
}

/**
 * Single MyNBA run-creation entry: validates the setup and delegates to the
 * variant builder, tagging the shared Hot Seat state with its explicit
 * top-level `variant`.
 */
export function createMyNbaState(input: CreateMyNbaStateInput): HotSeatState {
  const setup = myNbaSetupSchema.parse(input.setup);
  switch (setup.kind) {
    case 'hot-seat': {
      const state = createHotSeatScenarioState({
        scenarioId: setup.scenarioId,
        runId: input.runId,
        catalog: input.catalog,
        runSeed: input.runSeed,
        nowIso: input.nowIso,
        ...(setup.injuryFrequency === undefined
          ? {}
          : { injuryFrequency: setup.injuryFrequency }),
      });
      return hotSeatStateSchema.parse({ ...state, variant: 'hot-seat' });
    }
    case 'franchise': {
      const state = buildFranchiseState({
        setup,
        catalog: input.catalog,
        runId: input.runId,
        runSeed: input.runSeed,
        nowIso: input.nowIso,
      });
      return hotSeatStateSchema.parse({ ...state, variant: 'franchise' });
    }
    case 'historical': {
      const state = buildHistoricalState({
        setup,
        catalog: input.catalog,
        ...(input.rewriteCatalog === undefined ? {} : { rewriteCatalog: input.rewriteCatalog }),
        runId: input.runId,
        runSeed: input.runSeed,
        nowIso: input.nowIso,
      });
      return hotSeatStateSchema.parse({ ...state, variant: 'historical' });
    }
    case 'fantasy-draft': {
      const state = buildFantasyDraftState({
        setup,
        catalog: input.catalog,
        runId: input.runId,
        runSeed: input.runSeed,
        nowIso: input.nowIso,
      });
      return hotSeatStateSchema.parse({ ...state, variant: 'fantasy-draft' });
    }
  }
}
