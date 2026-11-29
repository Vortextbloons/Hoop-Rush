import type {
  HoopLegacyCareerCommandReceipt,
  HoopLegacyDraftFacts,
  HoopLegacyFixtureCommitInput,
  HoopLegacyFixtureCommitReceipt,
  HoopLegacyGameFacts,
  HoopLegacyScheduledFixture,
  HoopLegacyStartCareerCommand,
  HoopLegacyStartCareerCommitInput,
  HoopLegacyStartCareerReceipt,
  HoopLegacyUndraftedSigningCommand,
  HoopLegacyUndraftedSigningCommitInput,
  HoopLegacyUndraftedSigningReceipt,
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

/** A committed career command, used to replay the original request safely. */
export interface HoopLegacyCareerCommandLookup {
  readonly kind: 'start-career' | 'undrafted-signing';
  readonly command: HoopLegacyStartCareerCommand | HoopLegacyUndraftedSigningCommand;
  readonly receipt: HoopLegacyCareerCommandReceipt;
}

export interface HoopLegacyStartCareerCommitResult {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacyStartCareerReceipt;
}

export interface HoopLegacyUndraftedSigningCommitResult {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacyUndraftedSigningReceipt;
}

/**
 * Career entry and signing extend the foundation repository without widening
 * the existing fixture-only port used by the web controller.
 */
export interface HoopLegacyCareerRepositoryPort extends HoopLegacyUniverseRepositoryPort {
  getDraft(universeId: string, draftId: string): Promise<HoopLegacyDraftFacts | null>;
  getCareerCommand(commandId: string): Promise<HoopLegacyCareerCommandLookup | null>;
  commitStartCareer(
    input: HoopLegacyStartCareerCommitInput,
  ): Promise<HoopLegacyStartCareerCommitResult>;
  commitUndraftedSigning(
    input: HoopLegacyUndraftedSigningCommitInput,
  ): Promise<HoopLegacyUndraftedSigningCommitResult>;
}

/**
 * Everything a fixture worker needs to run the shared game path and return
 * compact facts. The application converts the pinned modern roster plus the
 * live career overlay into engine inputs before handing this across the
 * boundary.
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

export interface HoopLegacyCareerDependencies {
  readonly repository: HoopLegacyCareerRepositoryPort;
}
