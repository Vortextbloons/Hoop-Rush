import {
  hotSeatCommandResultSchema,
  type HotSeatCommand,
  type HotSeatCommandRejection,
  type HotSeatCommandResult,
  type HotSeatGamePlayback,
  type HotSeatState,
} from '@hoop-rush/data-contracts';
import type { EraSimulationProfile } from '@hoop-rush/data-contracts';
import type { EngineContext } from '../sim/kernel.ts';
import type { HotSeatRuntimeHooks } from './runtime-hooks.ts';
import type { HotSeatHistoricalCatalog } from './variants/hot-seat/scenarios/types.ts';

export interface HotSeatCommandEnvironment {
  readonly nowIso: string;
  readonly profile: EraSimulationProfile;
  readonly context: EngineContext;
  readonly historicalCatalog?: HotSeatHistoricalCatalog;
  readonly experiment?: HotSeatRuntimeHooks;
}

export interface HotSeatCommandOutcome {
  readonly state: HotSeatState;
  readonly result: HotSeatCommandResult;
}

export function rejectionResult(
  state: HotSeatState,
  command: HotSeatCommand,
  rejection: HotSeatCommandRejection,
): HotSeatCommandResult {
  return hotSeatCommandResultSchema.parse({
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
  stateBefore: HotSeatState,
  next: HotSeatState,
  command: HotSeatCommand,
  summary: string,
  notes: string[],
  playback?: HotSeatGamePlayback | null,
): HotSeatCommandResult {
  return hotSeatCommandResultSchema.parse({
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
