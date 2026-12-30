import type {
  CapRushCommandResult,
  CapRushDraftState,
  CapRushHistoryEntry,
  CapRushLeagueAggregate,
  CapRushLeagueGame,
  CapRushLeagueResult,
  CapRushReport,
  CapRushStoredGame,
  CapRushStoredPlayoffGame,
  EraSimulationProfile,
  HoopRushManifest,
  OpponentBracket,
  SeasonDraftCatalog,
  SeasonPlayoffProfiles,
} from '@hoop-rush/data-contracts';
import type { CapRushApplyOutcomeInput } from '@hoop-rush/data-contracts';

import type { ModeIdPort, ModeSeedPort } from '../runtime/index.ts';

export type { CapRushApplyOutcomeInput } from '@hoop-rush/data-contracts';

export interface CapRushCompletedRun {
  readonly entry: CapRushHistoryEntry;
  readonly report: CapRushReport | null;
}

export interface CapRushDraftRepositoryPort {
  loadActiveDraft(): Promise<CapRushDraftState | null>;
  loadCommandResult(commandId: string): Promise<CapRushCommandResult | null>;
  applyOutcome(input: CapRushApplyOutcomeInput): Promise<CapRushCommandResult>;
  listRunGames(runId: string): Promise<CapRushStoredGame[]>;
  listPlayoffGames(runId: string): Promise<CapRushStoredPlayoffGame[]>;
  listLeagueResults(runId: string): Promise<CapRushLeagueResult[]>;
  readLeagueGame(runId: string, gameId: string): Promise<CapRushLeagueGame | null>;
  readLeagueAggregate(runId: string): Promise<CapRushLeagueAggregate | null>;
  listHistory(): Promise<CapRushHistoryEntry[]>;
  readReport(runId: string): Promise<CapRushReport | null>;
  updatePlayback(
    runId: string,
    game: number | string,
    cursor: number,
    resolved: boolean,
  ): Promise<void>;
  clearActiveDraft(): Promise<void>;
}

export interface CapRushAssetPort {
  loadCatalog(): Promise<SeasonDraftCatalog>;
  loadPlayoffProfiles?(manifest: HoopRushManifest): Promise<SeasonPlayoffProfiles | null>;
  loadPreamble(): Promise<{
    manifest: HoopRushManifest;
    profile: EraSimulationProfile;
    bracket: OpponentBracket;
  }>;
}

export interface CapRushIdPort extends ModeIdPort, ModeSeedPort {}
