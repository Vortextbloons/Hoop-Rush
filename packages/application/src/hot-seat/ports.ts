import type {
  HotSeatCommand,
  HotSeatCommandResult,
  HotSeatScenarioId,
  HotSeatState,
  Seed,
} from '@hoop-rush/data-contracts';
import type { HotSeatScenarioRecord } from './contract.ts';

export interface HotSeatClockPort {
  nowIso(): string;
}

export interface HotSeatIdPort {
  newRunId(): string;
  newCommandId(): string;
}

/** Injected entropy source for run seeds. `next()` returns a float in [0, 1). */
export interface HotSeatRngPort {
  next(): number;
}

export interface HotSeatCreateRunRequest {
  readonly scenarioId: HotSeatScenarioId;
  readonly runId: string;
  readonly runSeed: Seed;
  readonly nowIso: string;
}

export interface HotSeatDispatchRequest {
  readonly state: HotSeatState;
  readonly command: HotSeatCommand;
  readonly nowIso: string;
}

export interface HotSeatWorkerOutcome {
  readonly state: HotSeatState;
  readonly result: HotSeatCommandResult;
}

/**
 * Simulation boundary. The web adapter implements this with a Web Worker that
 * owns the historical catalog and the engine; the session never simulates on
 * the main thread and never sees catalog data. `createRun` builds a fresh
 * revision-0 state for one of the four scenarios; `dispatchCommand` applies
 * one already-stamped command to a state snapshot and returns the next state
 * plus its receipt (the engine's `applyHotSeatCommand` outcome). Adapters
 * must stamp accepted states with the request's `nowIso`/`revision + 1`;
 * the session verifies both before autosaving.
 */
export interface HotSeatWorkerPort {
  createRun(request: HotSeatCreateRunRequest): Promise<HotSeatState>;
  dispatchCommand(request: HotSeatDispatchRequest): Promise<HotSeatWorkerOutcome>;
}

/**
 * Persistence boundary, satisfied structurally by the Dexie repository in
 * `@hoop-rush/persistence`. Writes are compare-and-swap on revision and the
 * frozen-outcome capture commits in the same transaction as the state.
 */
export interface HotSeatRepositoryPort {
  loadActiveRun(): Promise<HotSeatState | null>;
  /** Fails when an active run already exists. */
  saveNewRun(state: HotSeatState): Promise<void>;
  /** Advances the active run; fails unless stored revision equals `expectedRevision`. */
  saveRun(state: HotSeatState, expectedRevision: number): Promise<void>;
  /** Explicitly replaces the active run (session opt-in only). */
  replaceActiveRun(state: HotSeatState): Promise<void>;
  /** Discards the active run; per-scenario records are retained. */
  clearActiveRun(): Promise<void>;
  loadScenarioRecord(scenarioId: HotSeatScenarioId): Promise<HotSeatScenarioRecord | null>;
  listScenarioRecords(): Promise<HotSeatScenarioRecord[]>;
}
