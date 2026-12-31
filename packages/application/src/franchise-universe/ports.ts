import type {
  UniverseCommand,
  UniverseCommandResult,
  HotSeatScenarioId,
  UniverseState,
  UniverseSetup,
  Seed,
} from '@hoop-rush/data-contracts';
import type {
  HotSeatScenarioRecord,
  UniverseDraftPlayer,
  UniverseSaveSummary,
  UniverseStartingSeason,
} from './contract.ts';
import type { ModeClockPort, ModeIdPort, ModeRngPort } from '../runtime/index.ts';

export interface UniverseClockPort extends ModeClockPort {
  /** Optional high-resolution timer for diagnostics; host clock owns the monotonic source. */
  readonly nowMs?: () => number;
}

export type UniverseIdPort = ModeIdPort;

/** Injected entropy source for run seeds. `next()` returns a float in [0, 1). */
export type UniverseRngPort = ModeRngPort;

export interface UniverseDispatchRequest {
  readonly state: UniverseState;
  readonly command: UniverseCommand;
  readonly nowIso: string;
}

export interface UniverseWorkerOutcome {
  readonly state: UniverseState;
  readonly result: UniverseCommandResult;
}

export interface UniverseCreateUniverseRunRequest {
  readonly setup: UniverseSetup;
  readonly runId: string;
  readonly runSeed: Seed;
  readonly nowIso: string;
}

/**
 * Simulation boundary. The web adapter implements this with a Web Worker that
 * owns the historical catalog and the engine; the session never simulates on
 * the main thread and never sees catalog data. `createUniverseRun` builds a
 * fresh revision-0 state for any `UniverseSetup` kind (the worker owns the
 * catalogs and the engine's `createUniverseState`); `dispatchCommand` applies
 * one already-stamped command to a state snapshot and returns the next state
 * plus its receipt (the engine's `applyUniverseCommand` outcome). Adapters
 * must stamp accepted states with the request's `nowIso`/`revision + 1`;
 * the session verifies both before autosaving.
 */
export interface UniverseWorkerPort {
  createUniverseRun(request: UniverseCreateUniverseRunRequest): Promise<UniverseState>;
  dispatchCommand(request: UniverseDispatchRequest): Promise<UniverseWorkerOutcome>;
  /** Season/team picker summaries from the worker's catalog. */
  listStartingSeasons(): Promise<UniverseStartingSeason[]>;
  /** Fantasy-draft pool rows for one catalog season. */
  listDraftPlayers(seasonKey: string): Promise<UniverseDraftPlayer[]>;
}

/**
 * Persistence boundary, satisfied structurally by the Dexie repository in
 * `@hoop-rush/persistence`. Writes are compare-and-swap on revision and the
 * frozen-outcome capture commits in the same transaction as the state.
 * `createSlot` also makes the new slot active; `selectSlot` only moves the
 * active pointer (the state is then read back through `loadRun`).
 */
export interface UniverseRepositoryPort {
  loadActiveRun(): Promise<UniverseState | null>;
  /** Advances the active run; fails unless stored revision equals `expectedRevision`. */
  saveRun(state: UniverseState, expectedRevision: number): Promise<void>;
  loadScenarioRecord(scenarioId: HotSeatScenarioId): Promise<HotSeatScenarioRecord | null>;
  listScenarioRecords(): Promise<HotSeatScenarioRecord[]>;
  createSlot(state: UniverseState, name: string): Promise<void>;
  listSlots(): Promise<UniverseSaveSummary[]>;
  selectSlot(runId: string): Promise<void>;
  loadRun(runId: string): Promise<UniverseState | null>;
  deleteSlot(runId: string): Promise<void>;
  renameSlot(runId: string, name: string): Promise<void>;
  /** Copies a slot under a new run id without moving the active pointer. */
  branchSlot(sourceRunId: string, branchRunId: string, name: string, nowIso: string): Promise<void>;
}
