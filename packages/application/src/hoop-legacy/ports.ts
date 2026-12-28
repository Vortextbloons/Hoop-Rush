import type {
  FullCourtHealthProfileSet,
  HoopLegacyAppliedApproach,
  HoopLegacyCapBreakerSpendCommitInput,
  HoopLegacyCapBreakerSpendCommitResult,
  HoopLegacyCareerCommandLookup,
  HoopLegacyDraftFacts,
  HoopLegacyEarnedCapBreakerCommitInput,
  HoopLegacyEarnedCapBreakerCommitResult,
  HoopLegacyFixtureCommandLookup,
  HoopLegacyFixtureCommitInput,
  HoopLegacyFixtureCommitResult,
  HoopLegacyFreeAgentSigningCommitInput,
  HoopLegacyFreeAgentSigningCommitResult,
  HoopLegacyGameFacts,
  HoopLegacyOffseasonCommandLookup,
  HoopLegacyOffseasonCommitInput,
  HoopLegacyOffseasonCommitResult,
  HoopLegacyPlayoffBatchCommitInput,
  HoopLegacyPlayoffBatchCommitResult,
  HoopLegacyPlayoffGameFacts,
  HoopLegacyPlayoffPregameChoiceCommitInput,
  HoopLegacyPlayoffPregameChoiceCommitResult,
  HoopLegacyPlaystyleCommitInput,
  HoopLegacyPlaystyleCommitResult,
  HoopLegacyPositionAssignmentCommitInput,
  HoopLegacyPositionAssignmentCommitResult,
  HoopLegacyPregameChoiceCommitInput,
  HoopLegacyPregameChoiceCommitResult,
  HoopLegacyRotationAuditionCommitInput,
  HoopLegacyRotationAuditionCommitResult,
  HoopLegacySeasonBatchCommitInput,
  HoopLegacySeasonBatchCommitResult,
  HoopLegacySeasonCheckpoint,
  HoopLegacySeasonCommandLookup,
  HoopLegacySeasonEdition,
  HoopLegacySeasonSummary,
  HoopLegacyScheduledFixture,
  HoopLegacyStartCareerCommitInput,
  HoopLegacyStartCareerCommitResult,
  HoopLegacyTeamHealthMap,
  HoopLegacyUndraftedDeclineCommitInput,
  HoopLegacyUndraftedDeclineCommitResult,
  HoopLegacyUndraftedSigningCommitInput,
  HoopLegacyUndraftedSigningCommitResult,
  HoopLegacyUniverse,
  HoopLegacyUnsignedRecoveryCommitInput,
  HoopLegacyUnsignedRecoveryCommitResult,
  SeasonKey,
} from '@hoop-rush/data-contracts';
import type { HoopLegacyFixtureInput, HoopLegacyPlayoffFixture } from '@hoop-rush/engine';

export type {
  HoopLegacyCapBreakerSpendCommitResult,
  HoopLegacyCareerCommandLookup,
  HoopLegacyEarnedCapBreakerCommitResult,
  HoopLegacyFixtureCommandLookup,
  HoopLegacyFixtureCommitResult,
  HoopLegacyFreeAgentSigningCommitResult,
  HoopLegacyOffseasonCommandLookup,
  HoopLegacyOffseasonCommitResult,
  HoopLegacyPlayoffBatchCommitResult,
  HoopLegacyPlayoffPregameChoiceCommitResult,
  HoopLegacyPlaystyleCommitResult,
  HoopLegacyPregameChoiceCommitResult,
  HoopLegacyRotationAuditionCommitResult,
  HoopLegacyPositionAssignmentCommitResult,
  HoopLegacySeasonBatchCommitResult,
  HoopLegacySeasonCommandLookup,
  HoopLegacyStartCareerCommitResult,
  HoopLegacyUndraftedDeclineCommitResult,
  HoopLegacyUndraftedSigningCommitResult,
  HoopLegacyUnsignedRecoveryCommitResult,
} from '@hoop-rush/data-contracts';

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
  /** Declines the recorded offers and enters the canonical free-agent market atomically. */
  commitUndraftedDecline(
    input: HoopLegacyUndraftedDeclineCommitInput,
  ): Promise<HoopLegacyUndraftedDeclineCommitResult>;
  commitFreeAgentSigning(
    input: HoopLegacyFreeAgentSigningCommitInput,
  ): Promise<HoopLegacyFreeAgentSigningCommitResult>;
  /** Stores one unsigned-recovery tryout, its skill work, and its receipt atomically. */
  commitUnsignedRecovery(
    input: HoopLegacyUnsignedRecoveryCommitInput,
  ): Promise<HoopLegacyUnsignedRecoveryCommitResult>;
}

/** One universe snapshot with the committed player facts that snapshot scopes. */
export interface HoopLegacyPlayerSeasonFactsRead {
  readonly universe: HoopLegacyUniverse;
  readonly regularSeasonGames: HoopLegacyGameFacts[];
  readonly playoffGames: HoopLegacyPlayoffGameFacts[];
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
  /** Stores a rotation audition command and its career change atomically. */
  commitRotationAudition(
    input: HoopLegacyRotationAuditionCommitInput,
  ): Promise<HoopLegacyRotationAuditionCommitResult>;
  /** Stores a temporary position response and its career change atomically. */
  commitPositionAssignment(
    input: HoopLegacyPositionAssignmentCommitInput,
  ): Promise<HoopLegacyPositionAssignmentCommitResult>;
  /** Stores an earned cap-breaker grant and its command receipt atomically. */
  commitEarnedCapBreaker(
    input: HoopLegacyEarnedCapBreakerCommitInput,
  ): Promise<HoopLegacyEarnedCapBreakerCommitResult>;
  /** Stores one cap-breaker spend, its cap change, and its command receipt atomically. */
  commitCapBreakerSpend(
    input: HoopLegacyCapBreakerSpendCommitInput,
  ): Promise<HoopLegacyCapBreakerSpendCommitResult>;
  /** Stores one playstyle update, its live-roster tendency change, and its receipt atomically. */
  commitPlaystyle(input: HoopLegacyPlaystyleCommitInput): Promise<HoopLegacyPlaystyleCommitResult>;
  listGameFacts(
    universeId: string,
    offset?: number,
    limit?: number,
    seasonKey?: string,
  ): Promise<HoopLegacyGameFacts[]>;
  /**
   * The committed boxes of the saved season that credit one player. The career
   * home uses this bounded read so an update never scans the league or the
   * career, and a line that spans two franchises inside the season still reads
   * every game.
   */
  listGameFactsForPlayer(
    universeId: string,
    playerId: string,
    seasonKey?: string,
  ): Promise<HoopLegacyGameFacts[]>;
  listPlayoffGames(universeId: string, seasonKey?: string): Promise<HoopLegacyPlayoffGameFacts[]>;
  /**
   * The saved season's player facts and playoff games read against one universe
   * snapshot. The snapshot fixes the season and its committed cursor for both
   * reads, so a rollover committed by another tab between them cannot fault a
   * valid former season, mix two seasons, or report old totals as current.
   */
  readPlayerSeasonFacts(
    universeId: string,
    playerId: string,
  ): Promise<HoopLegacyPlayerSeasonFactsRead | null>;
  getSeasonSummary(universeId: string, seasonKey: string): Promise<HoopLegacySeasonSummary | null>;
  getOffseasonCommand(commandId: string): Promise<HoopLegacyOffseasonCommandLookup | null>;
  commitOffseason(input: HoopLegacyOffseasonCommitInput): Promise<HoopLegacyOffseasonCommitResult>;
  getSeasonEdition(universeId: string, seasonKey: string): Promise<HoopLegacySeasonEdition | null>;
  listSeasonEditions(
    universeId: string,
    offset?: number,
    limit?: number,
  ): Promise<HoopLegacySeasonEdition[]>;
}

/**
 * Everything a fixture worker needs to run the shared game path and return
 * compact facts. The application converts the pinned modern roster plus the
 * live career overlay into engine inputs before handing this across the
 * boundary.
 */
export interface HoopLegacyFixtureHealthOptions {
  /** Absolute league day for this fixture. */
  readonly dayOffset: number;
  /** Prior bounded team health, keyed by franchise. */
  readonly health?: HoopLegacyTeamHealthMap;
  /** Absolute future fixture days for each side, strictly after `dayOffset`. */
  readonly futureGameDays?: {
    readonly home?: readonly number[];
    readonly away?: readonly number[];
  };
  /** Packaged injury profiles. Absent disables new injury draws. */
  readonly injuryProfiles?: FullCourtHealthProfileSet;
}

export interface HoopLegacyFixtureSimulationRequest extends HoopLegacyFixtureHealthOptions {
  readonly seasonKey: SeasonKey;
  readonly fixture: HoopLegacyScheduledFixture;
  readonly input: HoopLegacyFixtureInput;
}

export type HoopLegacyFixtureSimulator = (
  request: HoopLegacyFixtureSimulationRequest,
) => Promise<HoopLegacyGameFacts>;

export interface HoopLegacyPlayoffFixtureSimulationRequest extends HoopLegacyFixtureHealthOptions {
  readonly universeId: string;
  readonly seasonDigest: string;
  readonly universe: HoopLegacyUniverse;
  readonly seasonKey: SeasonKey;
  readonly plan: HoopLegacyPlayoffFixture;
  readonly fixture: HoopLegacyScheduledFixture;
  readonly input: HoopLegacyFixtureInput;
  /** Zero-based index of this game through the whole postseason. */
  readonly playoffGameIndex: number;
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
  /** Health as of the committed cursor; the worker folds each fixture into it. */
  readonly health?: HoopLegacyTeamHealthMap;
  readonly injuryProfiles?: FullCourtHealthProfileSet;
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
  readonly injuryProfiles?: FullCourtHealthProfileSet;
  readonly nowIso?: () => string;
}
