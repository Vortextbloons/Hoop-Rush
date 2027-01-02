import type {
  FranchiseId,
  Seed,
  UniverseEditionArcadeCommand,
  UniverseEditionArcadeCommandResult,
  UniverseEditionArcadeRunState,
  UniverseGameResult,
  UniverseRuleSnapshot,
  UniverseState,
} from '@hoop-rush/data-contracts';
import type { ModeClockPort, ModeIdPort } from '../runtime/index.ts';
import type { UniverseArcadePresetId, UniverseEditionSaveSummary } from './contract.ts';

export type { UniverseRuleSnapshot };
export type UniverseEditionRulesSnapshot = UniverseRuleSnapshot;

export type UniverseEditionClockPort = ModeClockPort;

/** Run/command/request ids come from the host; the session never mints its own. */
export interface UniverseEditionIdPort extends ModeIdPort {
  newRequestId(prefix?: string): string;
}

/** Active-pointer scopes in the shared Universe edition database. */
export type UniverseEditionActiveScope = 'full-roster' | 'classic' | 'sandbox' | 'havoc';

export type UniverseEditionSaveKind = UniverseEditionSaveSummary['kind'];

/**
 * Structural mirror of the persistence loaded-run union. The full-roster
 * variant is carried so one repository port can back every Universe mode;
 * the arcade session only accepts the arcade variant.
 */
export type UniverseEditionLoadedRun =
  | {
      readonly mode: 'full-roster';
      readonly kind: 'franchise' | 'rebuild-rush';
      readonly summary: UniverseEditionSaveSummary;
      readonly state: UniverseState;
      readonly rules: UniverseRuleSnapshot;
    }
  | {
      readonly mode: 'arcade';
      readonly kind: UniverseArcadePresetId;
      readonly summary: UniverseEditionSaveSummary;
      readonly state: UniverseEditionArcadeRunState;
      readonly rules: UniverseRuleSnapshot;
    };

export interface UniverseEditionArcadeCreateRunInput {
  readonly name: string;
  readonly kind: UniverseArcadePresetId;
  readonly presetId?: UniverseArcadePresetId;
  readonly state: UniverseEditionArcadeRunState;
  readonly nowIso?: string;
  readonly activate?: boolean;
}

export interface UniverseEditionArcadeCommandLedgerInput {
  readonly commandId: string;
  readonly commandType: string;
  readonly payloadDigest?: string;
  readonly result?: unknown;
}

export interface UniverseEditionCommitArcadeInput {
  readonly state: UniverseEditionArcadeRunState;
  readonly expectedRevision: number;
  readonly command?: UniverseEditionArcadeCommandLedgerInput;
  readonly nowIso?: string;
}

export interface UniverseEditionCommitArcadeResult {
  readonly summary: UniverseEditionSaveSummary;
  readonly replayed: boolean;
  readonly result?: unknown;
}

/** Structural mirror of a completed-run history row. */
export interface UniverseEditionHistorySummary {
  readonly runId: string;
  readonly kind: UniverseEditionSaveKind;
  readonly presetId: UniverseEditionSaveKind;
  readonly name: string;
  readonly completedAtIso: string;
  readonly checkpoint: 'complete';
  readonly revision: number;
  readonly seasonKey?: UniverseEditionSaveSummary['seasonKey'];
  readonly userTeamId?: FranchiseId;
  readonly teamDisplayName?: string;
  readonly scenarioId?: string;
  readonly headline?: string;
  readonly userRecord?: { readonly wins: number; readonly losses: number };
  readonly havocComparisonStatus?: UniverseEditionSaveSummary['havocComparisonStatus'];
  readonly rulesDigest: string;
  readonly stateDigest: string;
}

/** One stored league-game row (revealed or hidden; visibility is the caller's filter). */
export interface UniverseEditionLeagueGameSummary {
  readonly runId: string;
  readonly gameId: string;
  readonly scope: 'cpu' | 'user' | 'playoff' | 'havoc-baseline';
  readonly phase: 'regular' | 'playoff';
  readonly round: number;
  readonly slot: number;
  readonly isUserGame: boolean;
  readonly resultDigest: string;
  readonly result: UniverseGameResult;
}

/**
 * Persistence boundary for arcade runs, satisfied structurally by
 * `DexieUniverseEditionRepository` in `@hoop-rush/persistence`. Commits are
 * compare-and-swap on revision with a command ledger: replaying a committed
 * command id with the same payload digest returns the stored outcome
 * without writing.
 */
export interface UniverseEditionArcadeRepositoryPort {
  createRun(input: UniverseEditionArcadeCreateRunInput): Promise<UniverseEditionSaveSummary>;
  loadRun(runId: string): Promise<UniverseEditionLoadedRun | null>;
  loadActiveRun(scope: UniverseEditionActiveScope): Promise<UniverseEditionLoadedRun | null>;
  selectActiveRun(scope: UniverseEditionActiveScope, runId: string, options?: { readonly nowIso?: string }): Promise<void>;
  commitArcadeRun(input: UniverseEditionCommitArcadeInput): Promise<UniverseEditionCommitArcadeResult>;
  listSummaries(filter?: {
    readonly kind?: UniverseEditionSaveKind;
    readonly scope?: UniverseEditionActiveScope;
  }): Promise<readonly UniverseEditionSaveSummary[]>;
  renameRun(runId: string, name: string): Promise<void>;
  deleteRun(runId: string): Promise<void>;
  listHistory(limit?: number): Promise<readonly UniverseEditionHistorySummary[]>;
  readHistory(runId: string): Promise<UniverseEditionHistorySummary | null>;
  listVisibleGames?(runId: string): Promise<readonly UniverseEditionLeagueGameSummary[]>;
}

export interface UniverseEditionWorkerCreateRunRequest {
  readonly requestId: string;
  readonly runId: string;
  readonly presetId: UniverseArcadePresetId;
  readonly seasonKey: string;
  readonly runSeed: Seed;
  readonly userTeamId?: FranchiseId;
  readonly classicVariant?: 'ratings' | 'ball-knowledge';
  readonly rules: UniverseRuleSnapshot;
}

export interface UniverseEditionWorkerApplyCommandRequest {
  readonly requestId: string;
  readonly state: UniverseEditionArcadeRunState;
  readonly command: UniverseEditionArcadeCommand;
}

export interface UniverseEditionWorkerPrecomputeRequest {
  readonly requestId: string;
  readonly state: UniverseEditionArcadeRunState;
}

export interface UniverseEditionPrecomputeProgress {
  readonly completed: number;
  readonly total: number;
}

export interface UniverseEditionPrecomputeHandlers {
  onProgress?(progress: UniverseEditionPrecomputeProgress): void;
}

/**
 * Simulation boundary. The web adapter implements this with a Web Worker
 * that owns the draft catalog and era profile: `createRun` builds the
 * revision-0 state, `applyCommand` runs one engine command, and
 * `precomputeCpu` runs the frozen CPU schedule (1148 games) during the
 * draft and returns the state with `cpuPrecompute` attached at
 * revision + 1. `cancel` aborts the pending request (the promise rejects);
 * an omitted `requestId` cancels everything in flight.
 */
export interface UniverseEditionArcadeWorkerPort {
  createRun(request: UniverseEditionWorkerCreateRunRequest): Promise<{ readonly state: UniverseEditionArcadeRunState }>;
  applyCommand(request: UniverseEditionWorkerApplyCommandRequest): Promise<UniverseEditionArcadeCommandResult>;
  precomputeCpu(
    request: UniverseEditionWorkerPrecomputeRequest,
    handlers: UniverseEditionPrecomputeHandlers,
  ): Promise<{ readonly state: UniverseEditionArcadeRunState }>;
  cancel(requestId?: string): void;
  dispose(): void;
}
