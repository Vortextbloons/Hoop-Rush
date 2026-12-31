import {
  universeCommandResultSchema,
  type UniverseCommand,
  type UniverseCommandRejection,
  type UniverseCommandResult,
  type UniverseGamePlayback,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import type { EraSimulationProfile } from '@hoop-rush/data-contracts';
import type { EngineContext } from '../sim/kernel.ts';
import type { UniverseRuntimeHooks } from './runtime-hooks.ts';
import type { UniverseHistoricalCatalog } from './variants/hot-seat/scenarios/types.ts';

export interface UniverseCommandEnvironment {
  readonly nowIso: string;
  readonly profile: EraSimulationProfile;
  readonly context: EngineContext;
  readonly historicalCatalog?: UniverseHistoricalCatalog;
  readonly experiment?: UniverseRuntimeHooks;
}

export interface UniverseCommandOutcome {
  readonly state: UniverseState;
  readonly result: UniverseCommandResult;
}

export function rejectionResult(
  state: UniverseState,
  command: UniverseCommand,
  rejection: UniverseCommandRejection,
): UniverseCommandResult {
  return universeCommandResultSchema.parse({
    schemaVersion: 1,
    commandId: command.commandId,
    runId: command.runId,
    commandType: command.type,
    status: 'rejected',
    rejection,
    revisionBefore: state.revision,
    revisionAfter: state.revision,
    phaseAfter: state.phase,
    seasonYearAfter: state.seasonYear,
    statusAfter: state.status,
    summary: rejection.message,
    notes: [],
  });
}

export function acceptedResult(
  stateBefore: UniverseState,
  next: UniverseState,
  command: UniverseCommand,
  summary: string,
  notes: string[],
  playback?: UniverseGamePlayback | null,
): UniverseCommandResult {
  return universeCommandResultSchema.parse({
    schemaVersion: 1,
    commandId: command.commandId,
    runId: command.runId,
    commandType: command.type,
    status: 'accepted',
    rejection: null,
    revisionBefore: stateBefore.revision,
    revisionAfter: next.revision,
    phaseAfter: next.phase,
    seasonYearAfter: next.seasonYear,
    statusAfter: next.status,
    summary: summary.slice(0, 320),
    notes: notes.slice(0, 32).map((note) => note.slice(0, 320)),
    ...(playback === null || playback === undefined ? {} : { playback }),
  });
}
