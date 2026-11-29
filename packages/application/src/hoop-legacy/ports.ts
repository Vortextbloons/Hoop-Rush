import type {
  HoopLegacyFixtureCommitInput,
  HoopLegacyFixtureCommitReceipt,
  HoopLegacyGameFacts,
  HoopLegacyScheduledFixture,
  HoopLegacyUniverse,
  SeasonKey,
} from '@hoop-rush/data-contracts';
import type { HoopLegacyFixtureInput } from '@hoop-rush/engine';

/**
 * Narrow persistence boundary for the Hoop Legacy universe. The Dexie
 * repository satisfies it structurally; this package never imports persistence.
 */
export interface HoopLegacyUniverseRepositoryPort {
  create(universe: HoopLegacyUniverse): Promise<HoopLegacyUniverse>;
  open(universeId: string): Promise<HoopLegacyUniverse | null>;
  commitFixture(input: HoopLegacyFixtureCommitInput): Promise<HoopLegacyFixtureCommitResult>;
  getGameFacts(universeId: string, fixtureId: string): Promise<HoopLegacyGameFacts | null>;
}

export interface HoopLegacyFixtureCommitResult {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacyFixtureCommitReceipt;
}

/**
 * Everything a fixture worker needs to run the shared game path and return
 * compact facts. The application converts the pinned modern roster into engine
 * inputs before handing this across the boundary.
 */
export interface HoopLegacyFixtureSimulationRequest {
  readonly seasonKey: SeasonKey;
  readonly fixture: HoopLegacyScheduledFixture;
  readonly input: HoopLegacyFixtureInput;
}

export type HoopLegacyFixtureSimulator = (
  request: HoopLegacyFixtureSimulationRequest,
) => Promise<HoopLegacyGameFacts>;

export interface HoopLegacyRepositoryDependencies {
  readonly repository: HoopLegacyUniverseRepositoryPort;
}

export interface HoopLegacyAdvanceDependencies extends HoopLegacyRepositoryDependencies {
  readonly simulateFixture: HoopLegacyFixtureSimulator;
}
