import type {
  HoopLegacyAppliedApproach,
  HoopLegacyCareerCommandReceipt,
  HoopLegacyDraftFacts,
  HoopLegacyFixtureCommitInput,
  HoopLegacyFixtureCommitReceipt,
  HoopLegacyGameFacts,
  HoopLegacyPlayoffBatchCommitInput,
  HoopLegacyPlayoffBatchReceipt,
  HoopLegacyPlayoffGameFacts,
  HoopLegacyPlayoffPregameChoiceCommitInput,
  HoopLegacyPregameChoiceCommitInput,
  HoopLegacyPregameChoiceReceipt,
  HoopLegacySeasonBatchCommitInput,
  HoopLegacySeasonBatchReceipt,
  HoopLegacySeasonCheckpoint,
  HoopLegacySeasonSummary,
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
import type { HoopLegacyFixtureInput, HoopLegacyPlayoffFixture } from '@hoop-rush/engine';

export interface HoopLegacyFixtureCommandLookup {
  readonly command: HoopLegacyFixtureCommitInput;
  readonly receipt: HoopLegacyFixtureCommitReceipt;
}

/**
 * Narrow persistence boundary for the Hoop Legacy universe. The Dexie
 * repository satisfies it structurally; this package never imports persistence.
 */
export interface HoopLegacyUniverseRepositoryPort {
  create(universe: HoopLegacyUniverse): Promise<HoopLegacyUniverse>;
  open(universeId: string): Promise<HoopLegacyUniverse | null>;
  commitFixture(input: HoopLegacyFixtureCommitInput): Promise<HoopLegacyFixtureCommitResult>;
  getGameFacts(universeId: string, fixtureId: string): Promise<HoopLegacyGameFacts | null>;
  /**
   * Optional replay lookup. Repositories that provide it can return a stored
   * fixture command even after later season or postseason revisions moved the
   * checkpoint; older in-memory ports fall back to cursor mapping.
   */
  getFixtureCommand?(commandId: string): Promise<HoopLegacyFixtureCommandLookup | null>;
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

export interface HoopLegacySeasonCommandLookup {
  readonly kind: 'season-batch' | 'pregame-choice' | 'playoff-batch';
  readonly command:
    | HoopLegacySeasonBatchCommitInput['command']
    | HoopLegacyPregameChoiceCommitInput['command']
    | HoopLegacyPlayoffBatchCommitInput['command'];
  readonly receipt:
    HoopLegacySeasonBatchReceipt | HoopLegacyPregameChoiceReceipt | HoopLegacyPlayoffBatchReceipt;
}

export interface HoopLegacySeasonBatchCommitResult {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacySeasonBatchReceipt;
}

export interface HoopLegacyPregameChoiceCommitResult {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacyPregameChoiceReceipt;
}

export interface HoopLegacyPlayoffBatchCommitResult {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacyPlayoffBatchReceipt;
}

export interface HoopLegacyPlayoffPregameChoiceCommitResult {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacyPregameChoiceReceipt;
}

/** Season persistence owned by the Dexie repository and faked in tests. */
export interface HoopLegacySeasonRepositoryPort extends HoopLegacyCareerRepositoryPort {
  openSeason(universeId: string): Promise<HoopLegacySeasonCheckpoint | null>;
  getSeasonCommand(commandId: string): Promise<HoopLegacySeasonCommandLookup | null>;
  commitSeasonBatch(
    input: HoopLegacySeasonBatchCommitInput,
  ): Promise<HoopLegacySeasonBatchCommitResult>;
  commitPregameChoice(
    input: HoopLegacyPregameChoiceCommitInput,
  ): Promise<HoopLegacyPregameChoiceCommitResult>;
  commitPlayoffPregameChoice(
    input: HoopLegacyPlayoffPregameChoiceCommitInput,
  ): Promise<HoopLegacyPlayoffPregameChoiceCommitResult>;
  commitPlayoffBatch(
    input: HoopLegacyPlayoffBatchCommitInput,
  ): Promise<HoopLegacyPlayoffBatchCommitResult>;
  listGameFacts(
    universeId: string,
    offset?: number,
    limit?: number,
  ): Promise<HoopLegacyGameFacts[]>;
  listPlayoffGames(universeId: string): Promise<HoopLegacyPlayoffGameFacts[]>;
  getSeasonSummary(universeId: string, seasonKey: string): Promise<HoopLegacySeasonSummary | null>;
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

export interface HoopLegacyPlayoffFixtureSimulationRequest {
  readonly universeId: string;
  readonly seasonDigest: string;
  readonly universe: HoopLegacyUniverse;
  readonly seasonKey: SeasonKey;
  readonly plan: HoopLegacyPlayoffFixture;
  readonly fixture: HoopLegacyScheduledFixture;
  readonly input: HoopLegacyFixtureInput;
  readonly approach?: 'scoring-load' | 'creation-load' | 'defensive-assignment' | null;
}

export type HoopLegacyPlayoffFixtureSimulator = (
  request: HoopLegacyPlayoffFixtureSimulationRequest,
) => Promise<HoopLegacyPlayoffGameFacts>;

/**
 * One bounded batch of independent regular-season fixtures. The worker may
 * hydrate the universe from the first request and reuse it while the season
 * digest is unchanged, so the pinned roster is not rewritten per game.
 */
export interface HoopLegacySeasonBatchSimulationRequest {
  readonly universeId: string;
  readonly seasonDigest: string;
  readonly universe: HoopLegacyUniverse;
  readonly fixtures: readonly HoopLegacySeasonBatchFixtureRequest[];
}

export interface HoopLegacySeasonBatchFixtureRequest {
  readonly fixture: HoopLegacyScheduledFixture;
  readonly approach?: 'scoring-load' | 'creation-load' | 'defensive-assignment' | null;
}

export interface HoopLegacySeasonBatchFixtureResult {
  readonly facts: HoopLegacyGameFacts;
  /** Present only when the batch entry supplied a pregame approach. */
  readonly approach: HoopLegacyAppliedApproach | null;
}

export type HoopLegacySeasonBatchSimulator = (
  request: HoopLegacySeasonBatchSimulationRequest,
) => Promise<readonly HoopLegacySeasonBatchFixtureResult[]>;

export interface HoopLegacyRepositoryDependencies {
  readonly repository: HoopLegacyUniverseRepositoryPort;
}

export interface HoopLegacyAdvanceDependencies extends HoopLegacyRepositoryDependencies {
  readonly simulateFixture: HoopLegacyFixtureSimulator;
}

export interface HoopLegacyCareerDependencies {
  readonly repository: HoopLegacyCareerRepositoryPort;
}

export interface HoopLegacySeasonDependencies {
  readonly repository: HoopLegacySeasonRepositoryPort;
  readonly simulateSeasonBatch: HoopLegacySeasonBatchSimulator;
  readonly simulatePlayoffFixture: HoopLegacyPlayoffFixtureSimulator;
  readonly nowIso?: () => string;
}
