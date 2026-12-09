import type {
  FullCourtHealthProfileSet,
  HoopLegacyAppliedApproach,
  HoopLegacyCapBreakerSpendCommitInput,
  HoopLegacyCapBreakerSpendReceipt,
  HoopLegacyCareerCommandReceipt,
  HoopLegacyDraftFacts,
  HoopLegacyEarnedCapBreakerCommand,
  HoopLegacyEarnedCapBreakerCommitInput,
  HoopLegacyEarnedCapBreakerReceipt,
  HoopLegacyFixtureCommitInput,
  HoopLegacyFixtureCommitReceipt,
  HoopLegacyFreeAgentSigningCommand,
  HoopLegacyFreeAgentSigningCommitInput,
  HoopLegacyFreeAgentSigningReceipt,
  HoopLegacyGameFacts,
  HoopLegacyOffseasonCommand,
  HoopLegacyOffseasonCommitInput,
  HoopLegacyOffseasonReceipt,
  HoopLegacyPlayoffBatchCommitInput,
  HoopLegacyPlayoffBatchReceipt,
  HoopLegacyPlayoffGameFacts,
  HoopLegacyPlayoffPregameChoiceCommitInput,
  HoopLegacyPlaystyleCommitInput,
  HoopLegacyPlaystyleReceipt,
  HoopLegacyPositionAssignmentCommitInput,
  HoopLegacyPositionAssignmentReceipt,
  HoopLegacyPregameChoiceCommitInput,
  HoopLegacyPregameChoiceReceipt,
  HoopLegacyRotationAuditionCommitInput,
  HoopLegacyRotationAuditionReceipt,
  HoopLegacySeasonBatchCommitInput,
  HoopLegacySeasonBatchReceipt,
  HoopLegacySeasonCheckpoint,
  HoopLegacySeasonEdition,
  HoopLegacySeasonSummary,
  HoopLegacyScheduledFixture,
  HoopLegacyTeamHealthMap,
  HoopLegacyStartCareerCommand,
  HoopLegacyStartCareerCommitInput,
  HoopLegacyStartCareerReceipt,
  HoopLegacyUndraftedDeclineCommand,
  HoopLegacyUndraftedDeclineCommitInput,
  HoopLegacyUndraftedDeclineReceipt,
  HoopLegacyUndraftedSigningCommand,
  HoopLegacyUndraftedSigningCommitInput,
  HoopLegacyUndraftedSigningReceipt,
  HoopLegacyUniverse,
  HoopLegacyUnsignedRecoveryCommand,
  HoopLegacyUnsignedRecoveryCommitInput,
  HoopLegacyUnsignedRecoveryReceipt,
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
  readonly kind:
    | 'start-career'
    | 'undrafted-signing'
    | 'undrafted-decline'
    | 'free-agent-signing'
    | 'rotation-audition'
    | 'position-assignment'
    | 'earned-cap-breaker'
    | 'cap-breaker-spend'
    | 'playstyle'
    | 'unsigned-recovery';
  readonly command:
    | HoopLegacyStartCareerCommand
    | HoopLegacyUndraftedSigningCommand
    | HoopLegacyUndraftedDeclineCommand
    | HoopLegacyFreeAgentSigningCommand
    | HoopLegacyRotationAuditionCommitInput['command']
    | HoopLegacyPositionAssignmentCommitInput['command']
    | HoopLegacyEarnedCapBreakerCommand
    | HoopLegacyCapBreakerSpendCommitInput['command']
    | HoopLegacyPlaystyleCommitInput['command']
    | HoopLegacyUnsignedRecoveryCommand;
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

export interface HoopLegacyFreeAgentSigningCommitResult {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacyFreeAgentSigningReceipt;
}

export interface HoopLegacyUndraftedDeclineCommitResult {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacyUndraftedDeclineReceipt;
}

export interface HoopLegacyUnsignedRecoveryCommitResult {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacyUnsignedRecoveryReceipt;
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

export interface HoopLegacyOffseasonCommitResult {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacyOffseasonReceipt;
}

export interface HoopLegacyOffseasonCommandLookup {
  readonly kind: 'offseason';
  readonly command: HoopLegacyOffseasonCommand;
  readonly receipt: HoopLegacyOffseasonReceipt;
}

export interface HoopLegacyPlayoffPregameChoiceCommitResult {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacyPregameChoiceReceipt;
}

export interface HoopLegacyRotationAuditionCommitResult {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacyRotationAuditionReceipt;
}

export interface HoopLegacyPositionAssignmentCommitResult {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacyPositionAssignmentReceipt;
}

export interface HoopLegacyEarnedCapBreakerCommitResult {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacyEarnedCapBreakerReceipt;
}

export interface HoopLegacyCapBreakerSpendCommitResult {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacyCapBreakerSpendReceipt;
}

export interface HoopLegacyPlaystyleCommitResult {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacyPlaystyleReceipt;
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
