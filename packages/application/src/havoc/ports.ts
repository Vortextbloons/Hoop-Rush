import type {
  EraSimulationProfile,
  HavocCommandResult,
  HavocComparison,
  HavocComparisonStatus,
  HavocCompletionState,
  HavocGameResult,
  HavocReport,
  HavocRunState,
  HavocVariant,
  HavocWorkerCompleteMessage,
  HavocWorkerErrorMessage,
  HavocWorkerGameBatchMessage,
  HavocWorkerGameMessage,
  HavocWorkerProgressMessage,
  HavocWorkerSimulateRequest,
  HavocWorkerTapeMessage,
  HavocWorkerTapeRequest,
  HoopRushManifest,
  OpponentBracket,
  SeasonDraftCatalog,
} from '@hoop-rush/data-contracts';
import type { HavocApplyOutcomeInput, HavocApplyGameBatchInput } from '@hoop-rush/data-contracts';
import type { ModeIdPort, ModeSeedPort } from '../runtime/index.ts';

export type {
  HavocApplyGameBatchInput,
  HavocApplyOutcomeInput,
  HavocCommandOutcome,
  HavocGameBatchCommit,
} from '@hoop-rush/data-contracts';

export type HavocHistoryCompletionState = Exclude<HavocCompletionState, 'draft'>;

export interface HavocRunRepositoryPort {
  loadActiveRun(): Promise<HavocRunState | null>;
  clearActiveRun(): Promise<void>;
  loadCommandResult(commandId: string): Promise<HavocCommandResult | null>;
  applyOutcome(input: HavocApplyOutcomeInput): Promise<HavocCommandResult>;
  applyGameBatch(input: HavocApplyGameBatchInput): Promise<HavocCommandResult>;
  listRunGames(runId: string, variant: HavocVariant): Promise<HavocGameResult[]>;
  readRunGame(
    runId: string,
    variant: HavocVariant,
    gameNumber: number,
  ): Promise<{ result: HavocGameResult; resultDigest: string } | null>;
  readComparison(runId: string): Promise<HavocComparison | null>;
  readReport(runId: string): Promise<HavocReport | null>;
  listHistory(): Promise<HavocHistoryEntry[]>;
  readCompletedRun(
    runId: string,
  ): Promise<{ state: HavocRunState; report: HavocReport | null } | null>;
}

export interface HavocHistoryEntry {
  runId: string;
  createdAtIso: string;
  updatedAtIso: string;
  havocWins: number;
  havocLosses: number;
  perfectSeason: boolean;
  comparisonStatus: HavocComparisonStatus;
  completionState: HavocHistoryCompletionState;
}

export interface HavocBatchHandlers {
  onGame?: (message: HavocWorkerGameMessage) => void | Promise<void>;
  onGameBatch?: (message: HavocWorkerGameBatchMessage) => void | Promise<void>;
  onProgress?: (message: HavocWorkerProgressMessage) => void;
  onError?: (message: HavocWorkerErrorMessage) => void;
}

export interface HavocAssetPort {
  loadCatalog(): Promise<SeasonDraftCatalog>;
  loadPreamble(): Promise<{ profile: EraSimulationProfile; bracket: OpponentBracket }>;
  loadManifest(): Promise<HoopRushManifest>;
}

export interface HavocIdPort extends ModeIdPort, ModeSeedPort {
  newRequestId(prefix: string): string;
}

export interface HavocRunnerPort {
  startBatch(
    request: HavocWorkerSimulateRequest,
    handlers: HavocBatchHandlers,
  ): Promise<HavocWorkerCompleteMessage>;
  runTape(request: HavocWorkerTapeRequest): Promise<HavocWorkerTapeMessage>;
  cancel(): void;
  dispose(): void;
}
